use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AudioOutputMode {
    Shared,
    WasapiExclusive,
    Asio,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyStreamSpec {
    pub url: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    pub content_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackProbeResult {
    pub codec: String,
    pub sample_rate_hz: Option<u32>,
    pub channels: Option<usize>,
    pub bits_per_sample: Option<u32>,
    pub duration_secs: Option<f64>,
    pub is_lossless: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    pub version: String,
    pub platform: String,
    pub ui_stack: String,
    pub video_backend: String,
    pub stream_proxy_url: String,
}
