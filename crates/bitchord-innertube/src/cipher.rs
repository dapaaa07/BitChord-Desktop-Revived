use rquickjs::{Context, Runtime};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    sync::{mpsc, Mutex},
    thread,
};
use thiserror::Error;
use tracing::{debug, warn};
use url::{form_urlencoded, Url};

const EJS_LIB_JS: &str = include_str!("../assets/yt.solver.lib.min.js");
const EJS_CORE_JS: &str = include_str!("../assets/yt.solver.core.min.js");

const YOUTUBE_GLOBALS_JS: &str = r#"
if (typeof globalThis.structuredClone === "undefined") {
    globalThis.structuredClone = function structuredClone(val, seen) {
        if (val === null || typeof val !== "object") return val;
        if (val instanceof Date) return new Date(val.getTime());
        if (val instanceof RegExp) return new RegExp(val.source, val.flags);
        if (!seen) seen = new WeakMap();
        if (seen.has(val)) return seen.get(val);
        if (Array.isArray(val)) {
            var arr = new Array(val.length);
            seen.set(val, arr);
            for (var i = 0; i < val.length; i++) arr[i] = structuredClone(val[i], seen);
            return arr;
        }
        var obj = {};
        seen.set(val, obj);
        var keys = Object.keys(val);
        for (var j = 0; j < keys.length; j++) {
            var k = keys[j];
            obj[k] = structuredClone(val[k], seen);
        }
        return obj;
    };
}
if (typeof globalThis.XMLHttpRequest === "undefined") {
    globalThis.XMLHttpRequest = { prototype: {} };
}
if (typeof URL === "undefined") {
    globalThis.location = {
        hash: "",
        host: "www.youtube.com",
        hostname: "www.youtube.com",
        href: "https://www.youtube.com/watch?v=yt-dlp-wins",
        origin: "https://www.youtube.com",
        password: "",
        pathname: "/watch",
        port: "",
        protocol: "https:",
        search: "?v=yt-dlp-wins",
        username: "",
    };
} else {
    globalThis.location = new URL("https://www.youtube.com/watch?v=yt-dlp-wins");
}
if (typeof globalThis.document === "undefined") {
    globalThis.document = Object.create(null);
}
if (typeof globalThis.navigator === "undefined") {
    globalThis.navigator = Object.create(null);
}
if (typeof globalThis.self === "undefined") {
    globalThis.self = globalThis;
}
if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
}
if (typeof globalThis.Intl === "undefined") {
    const NumberFormat = function(locale, options) {
        this.options = options || {};
    };
    NumberFormat.supportedLocalesOf = function(locales) {
        return Array.isArray(locales) ? locales : [locales];
    };
    NumberFormat.prototype.format = function(value) {
        let formatted = String(value);
        const minimumDigits = this.options.minimumIntegerDigits || 0;
        while (formatted.length < minimumDigits) formatted = "0" + formatted;
        return formatted;
    };
    const DateTimeFormat = function() {};
    DateTimeFormat.prototype.resolvedOptions = function() {
        return { timeZone: "UTC" };
    };
    DateTimeFormat.prototype.format = function(value) {
        return String(value);
    };
    globalThis.Intl = { NumberFormat, DateTimeFormat };
}
"#;

#[derive(Debug, Error)]
pub enum CipherError {
    #[error("QuickJS runtime initialization failed: {0}")]
    Init(String),
    #[error("QuickJS evaluation error: {0}")]
    Eval(String),
    #[error("EJS solver returned error: {0}")]
    Solver(String),
    #[error("JSON parse error: {0}")]
    Json(#[from] serde_json::Error),
}

#[derive(Debug, Clone)]
pub struct SolveResult {
    pub sig_map: HashMap<String, String>,
    pub n_map: HashMap<String, String>,
}

struct SolveTask {
    player_url: String,
    player_js: String,
    sigs: Vec<String>,
    ns: Vec<String>,
    reply: mpsc::SyncSender<Result<SolveResult, CipherError>>,
}

/// Dedicated QuickJS worker thread (with 8 MiB stack headroom) that runs `yt-dlp/ejs`
/// to solve YouTube `sig` and `n` challenges and caches the preprocessed player script.
pub struct EjsCipherSolver {
    tx: Mutex<mpsc::Sender<SolveTask>>,
}

impl EjsCipherSolver {
    pub fn new() -> Result<Self, CipherError> {
        let (tx, rx) = mpsc::channel::<SolveTask>();
        let (init_tx, init_rx) = mpsc::sync_channel::<Result<(), String>>(1);

        thread::Builder::new()
            .name("bitchord-ejs-quickjs".to_string())
            .stack_size(16 * 1024 * 1024)
            .spawn(move || {
                let rt = match Runtime::new() {
                    Ok(r) => r,
                    Err(e) => {
                        let _ = init_tx.send(Err(e.to_string()));
                        return;
                    }
                };
                rt.set_memory_limit(256 * 1024 * 1024);
                rt.set_max_stack_size(12 * 1024 * 1024);

                let ctx = match Context::full(&rt) {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = init_tx.send(Err(e.to_string()));
                        return;
                    }
                };

                let boot_res = ctx.with(|ctx| -> Result<(), String> {
                    eval_checked(&ctx, YOUTUBE_GLOBALS_JS).map_err(|e| format!("globals: {e}"))?;
                    eval_checked(&ctx, EJS_LIB_JS).map_err(|e| format!("ejs lib: {e}"))?;
                    eval_checked(
                        &ctx,
                        r#"
                        Object.assign(globalThis, lib);
                        globalThis.require = function(name) {
                            if (lib && Object.prototype.hasOwnProperty.call(lib, name)) return lib[name];
                            throw new Error("Dynamic require not found: " + name);
                        };
                        "#,
                    )
                    .map_err(|e| format!("assign lib: {e}"))?;
                    eval_checked(&ctx, EJS_CORE_JS).map_err(|e| format!("ejs core: {e}"))?;
                    eval_checked(
                        &ctx,
                        "globalThis.jsc = (typeof jsc === 'function') ? jsc : (jsc && jsc.default);",
                    )
                    .map_err(|e| format!("export jsc: {e}"))?;
                    Ok(())
                });

                if let Err(err) = boot_res {
                    let _ = init_tx.send(Err(err));
                    return;
                }
                let _ = init_tx.send(Ok(()));

                let mut preprocessed_cache: HashMap<String, String> = HashMap::new();

                while let Ok(task) = rx.recv() {
                    let res = solve_on_thread(
                        &rt,
                        &ctx,
                        &mut preprocessed_cache,
                        &task.player_url,
                        &task.player_js,
                        &task.sigs,
                        &task.ns,
                    );
                    let _ = task.reply.send(res);
                }
            })
            .map_err(|e| CipherError::Init(e.to_string()))?;

        match init_rx.recv() {
            Ok(Ok(())) => Ok(Self { tx: Mutex::new(tx) }),
            Ok(Err(e)) => Err(CipherError::Init(e)),
            Err(_) => Err(CipherError::Init("QuickJS thread exited unexpectedly".into())),
        }
    }

    pub fn solve(
        &self,
        player_url: &str,
        player_js: &str,
        sigs: Vec<String>,
        ns: Vec<String>,
    ) -> Result<SolveResult, CipherError> {
        if sigs.is_empty() && ns.is_empty() {
            return Ok(SolveResult {
                sig_map: HashMap::new(),
                n_map: HashMap::new(),
            });
        }
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        let task = SolveTask {
            player_url: player_url.to_string(),
            player_js: player_js.to_string(),
            sigs,
            ns,
            reply: reply_tx,
        };
        self.tx
            .lock()
            .unwrap()
            .send(task)
            .map_err(|_| CipherError::Eval("QuickJS worker channel closed".into()))?;
        reply_rx
            .recv()
            .map_err(|_| CipherError::Eval("QuickJS worker dropped reply".into()))?
    }
}

fn solve_on_thread(
    rt: &Runtime,
    ctx: &Context,
    preprocessed_cache: &mut HashMap<String, String>,
    player_url: &str,
    player_js: &str,
    sigs: &[String],
    ns: &[String],
) -> Result<SolveResult, CipherError> {
    let mut requests = Vec::new();
    let mut request_kinds = Vec::new();
    if !sigs.is_empty() {
        requests.push(json!({ "type": "sig", "challenges": sigs }));
        request_kinds.push("sig");
    }
    if !ns.is_empty() {
        requests.push(json!({ "type": "n", "challenges": ns }));
        request_kinds.push("n");
    }

    let cache_path = preprocessed_cache_path(player_url);
    if !preprocessed_cache.contains_key(player_url) {
        if let Some(ref p) = cache_path {
            if let Ok(disk_pp) = std::fs::read_to_string(p) {
                if !disk_pp.is_empty() {
                    preprocessed_cache.insert(player_url.to_string(), disk_pp);
                }
            }
        }
    }

    if let Some(preprocessed) = preprocessed_cache.get(player_url).cloned() {
        let payload = json!({
            "type": "preprocessed",
            "preprocessed_player": preprocessed,
            "requests": requests,
        });
        if let Ok(res) = evaluate_jsc(ctx, &payload, &request_kinds) {
            if res.sig_map.len() == sigs.len() && res.n_map.len() == ns.len() {
                return Ok(res);
            }
        }
        preprocessed_cache.remove(player_url);
    }

    let payload = json!({
        "type": "player",
        "player": player_js,
        "output_preprocessed": true,
        "requests": requests,
    });

    let start = std::time::Instant::now();
    let out_str = evaluate_jsc_raw(ctx, &payload)?;
    rt.run_gc();
    debug!(
        "EJS solved player={} in {}ms",
        player_url,
        start.elapsed().as_millis()
    );

    let out: Value = serde_json::from_str(&out_str)?;
    if out.get("type").and_then(|v| v.as_str()) == Some("error") {
        let msg = out
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown jsc error");
        return Err(CipherError::Solver(msg.to_string()));
    }

    if let Some(pp) = out
        .get("preprocessed_player")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    {
        if preprocessed_cache.len() >= 4 {
            preprocessed_cache.clear();
        }
        preprocessed_cache.insert(player_url.to_string(), pp.to_string());
        if let Some(ref p) = cache_path {
            if let Some(parent) = p.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let _ = std::fs::write(p, pp);
        }
    }

    parse_solve_responses(&out, &request_kinds)
}

fn preprocessed_cache_path(player_url: &str) -> Option<std::path::PathBuf> {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("XDG_CACHE_HOME").map(std::path::PathBuf::from))?;
    let hash = player_url
        .split("/s/player/")
        .nth(1)
        .and_then(|s| s.split('/').next())
        .unwrap_or("default");
    let sanitized: String = hash
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if sanitized.is_empty() {
        return None;
    }
    Some(
        base.join("bitchord")
            .join("ejs-cache")
            .join(format!("{sanitized}.js")),
    )
}

fn evaluate_jsc(
    ctx: &Context,
    payload: &Value,
    request_kinds: &[&str],
) -> Result<SolveResult, CipherError> {
    let out_str = evaluate_jsc_raw(ctx, payload)?;
    let out: Value = serde_json::from_str(&out_str)?;
    if out.get("type").and_then(|v| v.as_str()) == Some("error") {
        let msg = out
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown jsc error");
        return Err(CipherError::Solver(msg.to_string()));
    }
    parse_solve_responses(&out, request_kinds)
}

fn eval_checked<'js>(ctx: &rquickjs::Ctx<'js>, src: &str) -> Result<(), String> {
    match ctx.eval::<(), _>(src) {
        Ok(()) => Ok(()),
        Err(rquickjs::Error::Exception) => {
            let exc = ctx.catch();
            if let Some(ex) = exc.as_exception() {
                Err(format!(
                    "{} | stack: {}",
                    ex.message().unwrap_or_default(),
                    ex.stack().unwrap_or_default()
                ))
            } else {
                Err(format!("JS exception: {:?}", exc))
            }
        }
        Err(e) => Err(e.to_string()),
    }
}

fn evaluate_jsc_raw(ctx: &Context, payload: &Value) -> Result<String, CipherError> {
    let payload_json = serde_json::to_string(payload)?;
    let script = format!(
        r#"(function() {{
            var payload = {payload_json};
            var r = jsc(payload);
            if (!r) return JSON.stringify({{"type":"error","error":"jsc returned null"}});
            if (r.type === "error") return JSON.stringify({{"type":"error","error":String(r.error || "")}});
            var out = {{"type":"result","responses":[]}};
            if (typeof r.preprocessed_player === "string" && r.preprocessed_player.length > 0) {{
                out.preprocessed_player = r.preprocessed_player;
            }}
            var resps = r.responses || [];
            for (var i = 0; i < resps.length; i++) {{
                var resp = resps[i];
                if (!resp) {{
                    out.responses.push({{"type":"error","error":"null response"}});
                }} else if (resp.type === "error") {{
                    out.responses.push({{"type":"error","error":String(resp.error || "")}});
                }} else if (resp.type === "result") {{
                    var plain = {{}};
                    var d = resp.data || {{}};
                    var keys = Object.keys(d);
                    for (var j = 0; j < keys.length; j++) {{
                        plain[keys[j]] = String(d[keys[j]] == null ? "" : d[keys[j]]);
                    }}
                    out.responses.push({{"type":"result","data":plain}});
                }}
            }}
            return JSON.stringify(out);
        }})()"#
    );

    ctx.with(|ctx| match ctx.eval::<String, _>(script) {
        Ok(s) => Ok(s),
        Err(rquickjs::Error::Exception) => {
            let exc = ctx.catch();
            if let Some(ex) = exc.as_exception() {
                Err(CipherError::Eval(format!(
                    "{} | stack: {}",
                    ex.message().unwrap_or_default(),
                    ex.stack().unwrap_or_default()
                )))
            } else {
                Err(CipherError::Eval(format!("JS exception: {:?}", exc)))
            }
        }
        Err(e) => Err(CipherError::Eval(e.to_string())),
    })
}

fn parse_solve_responses(
    out: &Value,
    request_kinds: &[&str],
) -> Result<SolveResult, CipherError> {
    let mut sig_map = HashMap::new();
    let mut n_map = HashMap::new();

    let responses = out
        .get("responses")
        .and_then(|v| v.as_array())
        .ok_or_else(|| CipherError::Solver("missing responses array".into()))?;

    for (idx, kind) in request_kinds.iter().enumerate() {
        let Some(resp) = responses.get(idx) else {
            continue;
        };
        if resp.get("type").and_then(|v| v.as_str()) != Some("result") {
            warn!(
                "EJS sub-response {kind} error: {:?}",
                resp.get("error").and_then(|v| v.as_str())
            );
            continue;
        }
        if let Some(obj) = resp.get("data").and_then(|v| v.as_object()) {
            for (k, v) in obj {
                if let Some(val_str) = v.as_str() {
                    if *kind == "sig" {
                        sig_map.insert(k.clone(), val_str.to_string());
                    } else if *kind == "n" {
                        n_map.insert(k.clone(), val_str.to_string());
                    }
                }
            }
        }
    }

    Ok(SolveResult { sig_map, n_map })
}

#[derive(Debug, Clone)]
pub struct ParsedSignatureCipher {
    pub s: String,
    pub sp: String,
    pub url: String,
}

pub fn parse_signature_cipher(raw: &str) -> Option<ParsedSignatureCipher> {
    let mut s = None;
    let mut sp = None;
    let mut base_url = None;
    for (k, v) in form_urlencoded::parse(raw.as_bytes()) {
        match k.as_ref() {
            "s" => s = Some(v.into_owned()),
            "sp" => sp = Some(v.into_owned()),
            "url" => base_url = Some(v.into_owned()),
            _ => {}
        }
    }
    Some(ParsedSignatureCipher {
        s: s?,
        sp: sp.unwrap_or_else(|| "signature".to_string()),
        url: base_url?,
    })
}

pub fn extract_n_param(raw_url: &str) -> Option<String> {
    let parsed = Url::parse(raw_url).ok()?;
    parsed
        .query_pairs()
        .find(|(k, _)| k == "n")
        .map(|(_, v)| v.into_owned())
}

pub fn apply_solved_params(
    raw_url: &str,
    sig_pair: Option<(&str, &str)>,
    solved_n: Option<&str>,
) -> Option<String> {
    let mut parsed = Url::parse(raw_url).ok()?;
    let mut pairs: Vec<(String, String)> = parsed
        .query_pairs()
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();

    if let Some((sp, sig_val)) = sig_pair {
        pairs.retain(|(k, _)| k != sp);
        pairs.push((sp.to_string(), sig_val.to_string()));
    }

    if let Some(new_n) = solved_n {
        for (k, v) in &mut pairs {
            if k == "n" {
                *v = new_n.to_string();
            }
        }
    }

    {
        let mut q = parsed.query_pairs_mut();
        q.clear();
        for (k, v) in pairs {
            q.append_pair(&k, &v);
        }
    }
    Some(parsed.to_string())
}

pub fn collect_unique_challenges(
    ciphers: &[Option<ParsedSignatureCipher>],
    urls: &[Option<&str>],
) -> (Vec<String>, Vec<String>) {
    let mut sig_set = HashSet::new();
    let mut sigs = Vec::new();
    for c in ciphers.iter().flatten() {
        if sig_set.insert(c.s.clone()) {
            sigs.push(c.s.clone());
        }
    }

    let mut n_set = HashSet::new();
    let mut ns = Vec::new();
    for c in ciphers.iter().flatten() {
        if let Some(n) = extract_n_param(&c.url) {
            if n_set.insert(n.clone()) {
                ns.push(n);
            }
        }
    }
    for u in urls.iter().flatten() {
        if let Some(n) = extract_n_param(u) {
            if n_set.insert(n.clone()) {
                ns.push(n);
            }
        }
    }
    (sigs, ns)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_signature_cipher_and_applies_solved_params() {
        let raw = "s=ABC123&sp=sig&url=https%3A%2F%2Fexample.googlevideo.com%2Fvideoplayback%3Fitag%3D140%26n%3DOLDN";
        let parsed = parse_signature_cipher(raw).expect("cipher");
        assert_eq!(parsed.s, "ABC123");
        assert_eq!(parsed.sp, "sig");
        assert_eq!(extract_n_param(&parsed.url).as_deref(), Some("OLDN"));

        let final_url =
            apply_solved_params(&parsed.url, Some((&parsed.sp, "DECODEDSIG")), Some("NEWN"))
                .expect("url");
        assert!(final_url.contains("sig=DECODEDSIG"));
        assert!(final_url.contains("n=NEWN"));
        assert!(!final_url.contains("OLDN"));
    }
}
