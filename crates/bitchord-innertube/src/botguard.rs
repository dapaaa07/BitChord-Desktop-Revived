use axum::{
    extract::State,
    http::StatusCode,
    response::{Html, IntoResponse},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};
use thiserror::Error;
use tokio::{
    net::TcpListener,
    sync::{oneshot, Mutex, RwLock},
};
use tracing::{debug, warn};

const GOOGLE_API_KEY: &str = "AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw";
const REQUEST_KEY: &str = "O43z0dpjhgX20SCx4KAo";
const BOTGUARD_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

#[derive(Debug, Error)]
pub enum BotGuardError {
    #[error("HTTP request failed: {0}")]
    Http(#[from] reqwest::Error),
    #[error("failed to bind BotGuard local bridge: {0}")]
    Bind(#[from] std::io::Error),
    #[error("invalid JSON payload: {0}")]
    Json(#[from] serde_json::Error),
    #[error("invalid BotGuard response shape: {0}")]
    Shape(String),
    #[error("BotGuard endpoint returned HTTP {status}: {body}")]
    RemoteStatus { status: u16, body: String },
    #[error("BotGuard JS error: {0}")]
    Js(String),
    #[error("BotGuard operation timed out")]
    Timeout,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PoTokenPair {
    pub visitor_data: String,
    pub video_id: String,
    pub player_request_po_token: String,
    pub streaming_data_po_token: String,
    pub mint_duration_ms: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BgResultPayload {
    botguard_response: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct IntegrityTokenResponse {
    integrity_token_bytes: Vec<u8>,
    expiration_secs: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReadyPayload {
    ok: bool,
    error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TokenCallbackPayload {
    request_id: u64,
    token_bytes: Option<Vec<u8>>,
    error: Option<String>,
}

struct BridgeShared {
    http: reqwest::Client,
    ready_tx: Mutex<Option<oneshot::Sender<Result<(), String>>>>,
    is_ready: RwLock<bool>,
    expires_at: RwLock<Option<Instant>>,
    pending_tokens: Mutex<HashMap<u64, oneshot::Sender<Result<String, String>>>>,
    next_req_id: AtomicU64,
}

/// Localhost HTTP bridge driven by a hidden Tauri WebView2 window to execute YouTube's
/// BotGuard challenge and mint PoTokens without JavaFX.
pub struct BotGuardBridge {
    addr: SocketAddr,
    shared: Arc<BridgeShared>,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

impl BotGuardBridge {
    pub async fn start() -> Result<Self, BotGuardError> {
        let http = reqwest::Client::builder().tcp_nodelay(true).build()?;
        let shared = Arc::new(BridgeShared {
            http,
            ready_tx: Mutex::new(None),
            is_ready: RwLock::new(false),
            expires_at: RwLock::new(None),
            pending_tokens: Mutex::new(HashMap::new()),
            next_req_id: AtomicU64::new(1),
        });

        let app = Router::new()
            .route("/botguard", get(serve_html))
            .route("/botguard/challenge", get(fetch_challenge))
            .route("/botguard/bg-result", post(exchange_integrity_token))
            .route("/botguard/ready", post(handle_ready))
            .route("/botguard/token", post(handle_token_callback))
            .with_state(Arc::clone(&shared));

        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let (shutdown_tx, shutdown_rx) = oneshot::channel();

        tokio::spawn(async move {
            let server = axum::serve(listener, app).with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            });
            if let Err(err) = server.await {
                warn!("BotGuard bridge exited with error: {err}");
            }
        });

        debug!("BotGuard local bridge listening on http://{addr}");
        Ok(Self {
            addr,
            shared,
            shutdown_tx: Some(shutdown_tx),
        })
    }

    pub fn page_url(&self) -> String {
        format!("http://{}/botguard", self.addr)
    }

    pub async fn is_ready_and_valid(&self) -> bool {
        let ready = *self.shared.is_ready.read().await;
        if !ready {
            return false;
        }
        let exp = *self.shared.expires_at.read().await;
        match exp {
            Some(t) => Instant::now() < t,
            None => false,
        }
    }

    pub async fn prepare_wait_ready(&self) -> oneshot::Receiver<Result<(), String>> {
        *self.shared.is_ready.write().await = false;
        let (tx, rx) = oneshot::channel();
        *self.shared.ready_tx.lock().await = Some(tx);
        rx
    }

    pub async fn begin_mint(&self) -> (u64, oneshot::Receiver<Result<String, String>>) {
        let req_id = self.shared.next_req_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        self.shared.pending_tokens.lock().await.insert(req_id, tx);
        (req_id, rx)
    }

    pub async fn cancel_mint(&self, req_id: u64) {
        self.shared.pending_tokens.lock().await.remove(&req_id);
    }

    pub async fn reset(&self) {
        *self.shared.is_ready.write().await = false;
        *self.shared.expires_at.write().await = None;
        self.shared.pending_tokens.lock().await.clear();
    }
}

impl Drop for BotGuardBridge {
    fn drop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
    }
}

async fn serve_html() -> Html<&'static str> {
    Html(BOTGUARD_HTML)
}

async fn fetch_challenge(State(shared): State<Arc<BridgeShared>>) -> impl IntoResponse {
    let body = serde_json::to_string(&vec![REQUEST_KEY]).unwrap_or_default();
    let resp = shared
        .http
        .post("https://www.youtube.com/api/jnn/v1/Create")
        .header("User-Agent", BOTGUARD_USER_AGENT)
        .header("Accept", "application/json")
        .header("Content-Type", "application/json+protobuf")
        .header("x-goog-api-key", GOOGLE_API_KEY)
        .header("x-user-agent", "grpc-web-javascript/0.1")
        .body(body)
        .send()
        .await;

    let resp = match resp {
        Ok(r) => r,
        Err(err) => {
            return (StatusCode::BAD_GATEWAY, format!("Create failed: {err}")).into_response()
        }
    };

    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return (
            StatusCode::BAD_GATEWAY,
            format!("Create returned {}: {text}", status.as_u16()),
        )
            .into_response();
    }

    match parse_challenge_data(&text) {
        Ok(parsed) => Json(parsed).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, err.to_string()).into_response(),
    }
}

async fn exchange_integrity_token(
    State(shared): State<Arc<BridgeShared>>,
    Json(payload): Json<BgResultPayload>,
) -> impl IntoResponse {
    let body = serde_json::to_string(&vec![REQUEST_KEY, &payload.botguard_response])
        .unwrap_or_default();

    let resp = shared
        .http
        .post("https://www.youtube.com/api/jnn/v1/GenerateIT")
        .header("User-Agent", BOTGUARD_USER_AGENT)
        .header("Accept", "application/json")
        .header("Content-Type", "application/json+protobuf")
        .header("x-goog-api-key", GOOGLE_API_KEY)
        .header("x-user-agent", "grpc-web-javascript/0.1")
        .body(body)
        .send()
        .await;

    let resp = match resp {
        Ok(r) => r,
        Err(err) => {
            return (StatusCode::BAD_GATEWAY, format!("GenerateIT failed: {err}")).into_response()
        }
    };

    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return (
            StatusCode::BAD_GATEWAY,
            format!("GenerateIT returned {}: {text}", status.as_u16()),
        )
            .into_response();
    }

    match parse_integrity_token_data(&text) {
        Ok((bytes, expiration_secs)) => {
            let safe_margin = expiration_secs.saturating_sub(600);
            *shared.expires_at.write().await =
                Some(Instant::now() + Duration::from_secs(safe_margin));
            Json(IntegrityTokenResponse {
                integrity_token_bytes: bytes,
                expiration_secs,
            })
            .into_response()
        }
        Err(err) => (StatusCode::BAD_GATEWAY, err.to_string()).into_response(),
    }
}

async fn handle_ready(
    State(shared): State<Arc<BridgeShared>>,
    Json(payload): Json<ReadyPayload>,
) -> impl IntoResponse {
    if payload.ok {
        *shared.is_ready.write().await = true;
    }
    if let Some(tx) = shared.ready_tx.lock().await.take() {
        if payload.ok {
            let _ = tx.send(Ok(()));
        } else {
            let _ = tx.send(Err(payload
                .error
                .unwrap_or_else(|| "unknown BotGuard init error".to_string())));
        }
    }
    StatusCode::OK
}

async fn handle_token_callback(
    State(shared): State<Arc<BridgeShared>>,
    Json(payload): Json<TokenCallbackPayload>,
) -> impl IntoResponse {
    if let Some(tx) = shared.pending_tokens.lock().await.remove(&payload.request_id) {
        match (payload.token_bytes, payload.error) {
            (Some(bytes), _) => {
                let _ = tx.send(Ok(u8_list_to_base64url(&bytes)));
            }
            (None, Some(err)) => {
                let _ = tx.send(Err(err));
            }
            (None, None) => {
                let _ = tx.send(Err("empty BotGuard token callback".to_string()));
            }
        }
    }
    StatusCode::OK
}

/// Parses YouTube's `/api/jnn/v1/Create` payload, descrambling `scrambled[1]` when present.
pub fn parse_challenge_data(raw: &str) -> Result<Value, BotGuardError> {
    let scrambled: Value = serde_json::from_str(raw)?;
    let arr = scrambled
        .as_array()
        .ok_or_else(|| BotGuardError::Shape("Create response is not an array".into()))?;

    let challenge_arr = if arr.len() > 1 {
        if let Some(scrambled_str) = arr[1].as_str() {
            let descrambled = descramble(scrambled_str)?;
            let parsed: Value = serde_json::from_str(&descrambled)?;
            parsed
                .as_array()
                .cloned()
                .ok_or_else(|| BotGuardError::Shape("descrambled challenge not array".into()))?
        } else {
            arr[0]
                .as_array()
                .cloned()
                .ok_or_else(|| BotGuardError::Shape("challenge[0] not array".into()))?
        }
    } else {
        arr[0]
            .as_array()
            .cloned()
            .ok_or_else(|| BotGuardError::Shape("challenge[0] not array".into()))?
    };

    let get_str = |idx: usize| -> Result<String, BotGuardError> {
        challenge_arr
            .get(idx)
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .ok_or_else(|| BotGuardError::Shape(format!("missing string at index {idx}")))
    };

    let message_id = get_str(0)?;
    let interpreter_hash = get_str(3)?;
    let program = get_str(4)?;
    let global_name = get_str(5)?;
    let client_experiments_state_blob = get_str(7)?;

    let safe_script = challenge_arr
        .get(1)
        .and_then(|v| v.as_array())
        .and_then(|a| a.iter().find_map(|x| x.as_str()))
        .map(|s| Value::String(s.to_string()))
        .unwrap_or(Value::Null);

    let trusted_url = challenge_arr
        .get(2)
        .and_then(|v| v.as_array())
        .and_then(|a| a.iter().find_map(|x| x.as_str()))
        .map(|s| Value::String(s.to_string()))
        .unwrap_or(Value::Null);

    Ok(json!({
        "messageId": message_id,
        "interpreterJavascript": {
            "privateDoNotAccessOrElseSafeScriptWrappedValue": safe_script,
            "privateDoNotAccessOrElseTrustedResourceUrlWrappedValue": trusted_url
        },
        "interpreterHash": interpreter_hash,
        "program": program,
        "globalName": global_name,
        "clientExperimentsStateBlob": client_experiments_state_blob
    }))
}

pub fn parse_integrity_token_data(raw: &str) -> Result<(Vec<u8>, u64), BotGuardError> {
    let val: Value = serde_json::from_str(raw)?;
    let arr = val
        .as_array()
        .ok_or_else(|| BotGuardError::Shape("GenerateIT response is not an array".into()))?;
    let token_b64 = arr
        .first()
        .and_then(|v| v.as_str())
        .ok_or_else(|| BotGuardError::Shape("missing integrity token string".into()))?;
    let expiration = arr
        .get(1)
        .and_then(|v| v.as_u64())
        .ok_or_else(|| BotGuardError::Shape("missing expiration seconds".into()))?;

    let bytes = decode_yt_base64(token_b64)?;
    Ok((bytes, expiration))
}

pub fn u8_list_to_base64url(bytes: &[u8]) -> String {
    general_purpose::STANDARD
        .encode(bytes)
        .replace('+', "-")
        .replace('/', "_")
}

fn descramble(scrambled: &str) -> Result<String, BotGuardError> {
    let decoded = decode_yt_base64(scrambled)?;
    let shifted: Vec<u8> = decoded.into_iter().map(|b| b.wrapping_add(97)).collect();
    String::from_utf8(shifted).map_err(|e| BotGuardError::Shape(format!("utf8 descramble: {e}")))
}

fn decode_yt_base64(input: &str) -> Result<Vec<u8>, BotGuardError> {
    let mut normalized = input.replace('-', "+").replace('_', "/");
    while normalized.len() % 4 != 0 {
        normalized.push('=');
    }
    general_purpose::STANDARD
        .decode(normalized.as_bytes())
        .map_err(|e| BotGuardError::Shape(format!("base64 decode failed: {e}")))
}

const BOTGUARD_HTML: &str = r#"<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>BitChord BotGuard</title></head>
<body>
<script>
  var bgVmFunctions = null;
  var bgVm = null;
  var bgProgram = null;
  var poTokenMinter = null;

  function loadBotGuard(challengeData) {
    bgVm = window[challengeData.globalName];
    bgProgram = challengeData.program;
    bgVmFunctions = null;
    if (!bgVm || !bgVm.a) {
      throw new Error('[BotGuardClient]: VM or program loader missing');
    }
    var vmFunctionsCallback = function(asyncSnapshotFunction, shutdownFunction, passEventFunction, checkCameraFunction) {
      bgVmFunctions = { asyncSnapshotFunction, shutdownFunction, passEventFunction, checkCameraFunction };
    };
    bgVm.a(bgProgram, vmFunctionsCallback, true, undefined, function() {}, [[], []]);
    return new Promise(function(resolve, reject) {
      var attempts = 0;
      var timer = setInterval(function() {
        if (bgVmFunctions && bgVmFunctions.asyncSnapshotFunction) {
          clearInterval(timer);
          resolve({ vmFunctions: bgVmFunctions, vm: bgVm, program: bgProgram });
        } else if (++attempts >= 10000) {
          clearInterval(timer);
          reject(new Error('[BotGuardClient]: Timeout waiting for asyncSnapshotFunction'));
        }
      }, 1);
    });
  }

  function snapshot(botguard, args) {
    return new Promise(function(resolve, reject) {
      botguard.vmFunctions.asyncSnapshotFunction(
        function(response) { resolve(response); },
        [args.contentBinding, args.signedTimestamp, args.webPoSignalOutput, args.skipPrivacyBuffer]
      );
    });
  }

  function runBotGuard(challengeData) {
    var interpreterJs = challengeData.interpreterJavascript &&
      challengeData.interpreterJavascript.privateDoNotAccessOrElseSafeScriptWrappedValue;
    if (!interpreterJs) {
      throw new Error('[BotGuardClient]: Missing interpreterJavascript');
    }
    new Function(interpreterJs)();
    var webPoSignalOutput = [];
    return loadBotGuard(challengeData)
      .then(function(bg) { return snapshot(bg, { webPoSignalOutput: webPoSignalOutput }); })
      .then(function(botguardResponse) {
        return { webPoSignalOutput: webPoSignalOutput, botguardResponse: botguardResponse };
      });
  }

  async function createPoTokenMinter(webPoSignalOutput, integrityToken) {
    var getMinter = webPoSignalOutput[0];
    if (typeof getMinter !== 'function') {
      throw new Error('PMD:NotFunction - webPoSignalOutput[0] is not a function');
    }
    var minterResult = getMinter(integrityToken);
    var mintCallback = (minterResult && typeof minterResult.then === 'function')
      ? await minterResult
      : minterResult;
    if (typeof mintCallback !== 'function') {
      throw new Error('APF:NotFunction - mintCallback is not a function');
    }
    poTokenMinter = mintCallback;
  }

  async function obtainPoToken(identifierU8) {
    if (!poTokenMinter) {
      throw new Error('MNT:NotInit - poTokenMinter not initialized');
    }
    var res = poTokenMinter(identifierU8);
    return (res && typeof res.then === 'function') ? await res : res;
  }

  window.mintForRust = async function(requestId, identifierStr) {
    try {
      var encoder = new TextEncoder();
      var u8 = encoder.encode(identifierStr);
      var tokenU8 = await obtainPoToken(u8);
      await fetch('/botguard/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: requestId, tokenBytes: Array.from(tokenU8) })
      });
    } catch (err) {
      await fetch('/botguard/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: requestId, error: String(err) })
      });
    }
  };

  (async function initBotGuard() {
    try {
      var challengeResp = await fetch('/botguard/challenge');
      if (!challengeResp.ok) throw new Error(await challengeResp.text());
      var challengeData = await challengeResp.json();
      var bg = await runBotGuard(challengeData);
      var itResp = await fetch('/botguard/bg-result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botguardResponse: bg.botguardResponse })
      });
      if (!itResp.ok) throw new Error(await itResp.text());
      var itData = await itResp.json();
      await createPoTokenMinter(bg.webPoSignalOutput, new Uint8Array(itData.integrityTokenBytes));
      await fetch('/botguard/ready', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: true })
      });
    } catch (err) {
      await fetch('/botguard/ready', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: false, error: String(err) })
      });
    }
  })();
</script>
</body>
</html>
"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_po_token_base64url() {
        assert_eq!(u8_list_to_base64url(&[0xfb, 0xff]), "-_8=");
    }

    #[test]
    fn parses_unscrambled_challenge_array() {
        let raw = json!([[
            "msg-1",
            ["safe-js-body"],
            null,
            "hash-abc",
            "prog-xyz",
            "bgGlobal",
            null,
            "exp-blob"
        ]])
        .to_string();

        let parsed = parse_challenge_data(&raw).expect("challenge should parse");
        assert_eq!(parsed["messageId"], "msg-1");
        assert_eq!(parsed["globalName"], "bgGlobal");
        assert_eq!(
            parsed["interpreterJavascript"]["privateDoNotAccessOrElseSafeScriptWrappedValue"],
            "safe-js-body"
        );
    }
}
