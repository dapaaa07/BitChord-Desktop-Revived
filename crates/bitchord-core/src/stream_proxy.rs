use crate::models::ProxyStreamSpec;
use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
};
use thiserror::Error;
use tokio::{net::TcpListener, sync::RwLock};
use tracing::{debug, warn};

#[derive(Debug, Error)]
pub enum ProxyError {
    #[error("failed to bind local stream proxy: {0}")]
    Bind(#[from] std::io::Error),
    #[error("failed to build HTTP client: {0}")]
    HttpClient(#[from] reqwest::Error),
}

#[derive(Clone)]
struct ProxyState {
    client: reqwest::Client,
    streams: Arc<RwLock<HashMap<String, ProxyStreamSpec>>>,
}

/// Lightweight local HTTP proxy that attaches the originating InnerTube client's headers
/// and guarantees a `Range` header on upstream `googlevideo.com` requests so WebView2's
/// native `<audio>` / `<video>` elements can stream and seek smoothly.
pub struct StreamProxy {
    addr: SocketAddr,
    streams: Arc<RwLock<HashMap<String, ProxyStreamSpec>>>,
    next_id: AtomicU64,
    shutdown_tx: Option<tokio::sync::oneshot::Sender<()>>,
}

impl StreamProxy {
    pub async fn start() -> Result<Self, ProxyError> {
        let client = reqwest::Client::builder()
            .tcp_nodelay(true)
            .build()?;

        let streams = Arc::new(RwLock::new(HashMap::new()));
        let state = ProxyState {
            client,
            streams: Arc::clone(&streams),
        };

        let app = Router::new()
            .route("/health", get(|| async { "ok" }))
            .route("/stream/{id}", get(handle_stream))
            .with_state(state);

        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel();

        tokio::spawn(async move {
            let server = axum::serve(listener, app).with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            });
            if let Err(err) = server.await {
                warn!("stream proxy server exited with error: {err}");
            }
        });

        debug!("BitChord local stream proxy listening on http://{addr}");
        Ok(Self {
            addr,
            streams,
            next_id: AtomicU64::new(1),
            shutdown_tx: Some(shutdown_tx),
        })
    }

    pub fn base_url(&self) -> String {
        format!("http://{}", self.addr)
    }

    pub async fn register(&self, spec: ProxyStreamSpec) -> String {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed).to_string();
        self.streams.write().await.insert(id.clone(), spec);
        format!("{}/stream/{id}", self.base_url())
    }

    pub async fn unregister(&self, id: &str) {
        self.streams.write().await.remove(id);
    }
}

impl Drop for StreamProxy {
    fn drop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
    }
}

fn parse_total_from_content_range(val: &str) -> Option<u64> {
    let (_, total_s) = val.trim().rsplit_once('/')?;
    if total_s == "*" {
        return None;
    }
    total_s.parse().ok()
}

async fn handle_stream(
    Path(id): Path<String>,
    State(state): State<ProxyState>,
    req_headers: HeaderMap,
) -> Response {
    let spec = {
        let guard = state.streams.read().await;
        guard.get(&id).cloned()
    };

    let Some(spec) = spec else {
        return (StatusCode::NOT_FOUND, "stream ticket not found").into_response();
    };

    let client_range_str = req_headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let upstream_range = client_range_str
        .clone()
        .unwrap_or_else(|| "bytes=0-".to_string());

    let mut upstream = state.client.get(&spec.url);
    for (key, value) in &spec.headers {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(key.as_bytes()),
            HeaderValue::from_str(value),
        ) {
            upstream = upstream.header(name, val);
        }
    }
    upstream = upstream.header(header::RANGE, upstream_range);

    let resp = match upstream.send().await {
        Ok(r) => r,
        Err(err) => {
            warn!("upstream media fetch failed for {id}: {err}");
            return (StatusCode::BAD_GATEWAY, "upstream fetch failed").into_response();
        }
    };

    let upstream_status = resp.status();
    if !upstream_status.is_success() {
        warn!(
            "upstream returned HTTP {} for stream {id}",
            upstream_status.as_u16()
        );
        return (
            StatusCode::from_u16(upstream_status.as_u16()).unwrap_or(StatusCode::BAD_GATEWAY),
            "upstream rejected media request",
        )
            .into_response();
    }

    // If the browser didn't send a Range header, answer with 200 OK + full Content-Length.
    let response_status = if client_range_str.is_none() {
        StatusCode::OK
    } else {
        StatusCode::from_u16(upstream_status.as_u16()).unwrap_or(StatusCode::PARTIAL_CONTENT)
    };

    let mut builder = Response::builder()
        .status(response_status)
        .header(header::ACCEPT_RANGES, "bytes");

    let content_type = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
        .or_else(|| spec.content_type.clone());
    if let Some(ct) = content_type {
        builder = builder.header(header::CONTENT_TYPE, ct);
    }

    if client_range_str.is_none() {
        let total_len = resp
            .headers()
            .get(header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(parse_total_from_content_range)
            .or_else(|| {
                resp.headers()
                    .get(header::CONTENT_LENGTH)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.parse::<u64>().ok())
            });
        if let Some(len) = total_len {
            builder = builder.header(header::CONTENT_LENGTH, len.to_string());
        }
    } else {
        for hdr in [header::CONTENT_LENGTH, header::CONTENT_RANGE] {
            if let Some(val) = resp.headers().get(&hdr) {
                builder = builder.header(hdr, val.clone());
            }
        }
    }

    let body = Body::from_stream(resp.bytes_stream());
    builder
        .body(body)
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    struct ParsedRange {
        start: u64,
        end: Option<u64>,
    }

    fn parse_range_header(val: &str) -> Option<ParsedRange> {
        let rest = val.trim().strip_prefix("bytes=")?;
        let first = rest.split(',').next()?.trim();
        let (start_s, end_s) = first.split_once('-')?;
        if start_s.is_empty() {
            return None;
        }
        let start: u64 = start_s.parse().ok()?;
        let end: Option<u64> = if end_s.is_empty() {
            None
        } else {
            Some(end_s.parse().ok()?)
        };
        if let Some(e) = end {
            if e < start {
                return None;
            }
        }
        Some(ParsedRange { start, end })
    }

    #[test]
    fn parses_range_and_content_range_headers() {
        assert_eq!(
            parse_range_header("bytes=0-"),
            Some(ParsedRange { start: 0, end: None })
        );
        assert_eq!(
            parse_range_header("bytes=1024-2047"),
            Some(ParsedRange {
                start: 1024,
                end: Some(2047)
            })
        );
        assert_eq!(parse_total_from_content_range("bytes 0-65535/3521544"), Some(3521544));
    }

    #[tokio::test]
    async fn registers_and_unregisters_stream_ticket() {
        let proxy = StreamProxy::start().await.expect("proxy should bind");
        let url = proxy
            .register(ProxyStreamSpec {
                url: "https://example.com/video.mp4".to_string(),
                headers: HashMap::new(),
                content_type: Some("video/mp4".to_string()),
            })
            .await;

        assert!(url.starts_with(&proxy.base_url()));
        assert!(url.ends_with("/stream/1"));
        proxy.unregister("1").await;
    }

    #[tokio::test]
    async fn streams_from_upstream_requiring_range() {
        let payload: Vec<u8> = (0..(600 * 1024)).map(|i| (i % 251) as u8).collect();
        let shared_payload = Arc::new(payload.clone());

        let upstream_app = Router::new().route(
            "/media",
            get({
                let data = Arc::clone(&shared_payload);
                move |headers: HeaderMap| {
                    let data = Arc::clone(&data);
                    async move {
                        let Some(range_hdr) =
                            headers.get(header::RANGE).and_then(|v| v.to_str().ok())
                        else {
                            return (StatusCode::FORBIDDEN, "Range header required").into_response();
                        };
                        let parsed = parse_range_header(range_hdr).expect("valid range");
                        let start = parsed.start as usize;
                        let end = parsed
                            .end
                            .map(|e| e as usize)
                            .unwrap_or(data.len() - 1)
                            .min(data.len() - 1);
                        let slice = data[start..=end].to_vec();
                        Response::builder()
                            .status(StatusCode::PARTIAL_CONTENT)
                            .header(header::CONTENT_TYPE, "audio/mp4")
                            .header(header::CONTENT_LENGTH, slice.len().to_string())
                            .header(
                                header::CONTENT_RANGE,
                                format!("bytes {start}-{end}/{}", data.len()),
                            )
                            .body(Body::from(slice))
                            .unwrap()
                    }
                }
            }),
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let upstream_addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(listener, upstream_app).await;
        });

        let proxy = StreamProxy::start().await.unwrap();
        let ticket_url = proxy
            .register(ProxyStreamSpec {
                url: format!("http://{upstream_addr}/media"),
                headers: HashMap::new(),
                content_type: Some("audio/mp4".to_string()),
            })
            .await;

        let client = reqwest::Client::new();
        let full_resp = client.get(&ticket_url).send().await.unwrap();
        assert_eq!(full_resp.status(), StatusCode::OK);
        let got_full = full_resp.bytes().await.unwrap();
        assert_eq!(got_full.as_ref(), payload.as_slice());

        let range_resp = client
            .get(&ticket_url)
            .header(header::RANGE, "bytes=1000-")
            .send()
            .await
            .unwrap();
        assert_eq!(range_resp.status(), StatusCode::PARTIAL_CONTENT);
        let got_tail = range_resp.bytes().await.unwrap();
        assert_eq!(got_tail.as_ref(), &payload[1000..]);
    }
}
