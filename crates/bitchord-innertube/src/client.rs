use reqwest::header::{HeaderMap, HeaderValue, ACCEPT_LANGUAGE, CONTENT_TYPE, ORIGIN, REFERER, USER_AGENT};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use thiserror::Error;

const MUSIC_BASE: &str = "https://music.youtube.com/youtubei/v1";
const MUSIC_ORIGIN: &str = "https://music.youtube.com";
const YOUTUBE_ORIGIN: &str = "https://www.youtube.com";

const WEB_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

#[derive(Debug, Error)]
pub enum InnerTubeError {
    #[error("network request failed: {0}")]
    Http(#[from] reqwest::Error),
    #[error("JSON parse error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("InnerTube HTTP {status}: {body}")]
    Status { status: u16, body: String },
    #[error("visitorData not found in sw.js_data")]
    MissingVisitorData,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PlayerClientProfile {
    VisionOs,
    Ios,
    AndroidVr,
    WebRemix,
}

impl PlayerClientProfile {
    pub fn client_name(&self) -> &'static str {
        match self {
            Self::VisionOs => "VISIONOS",
            Self::Ios => "IOS",
            Self::AndroidVr => "ANDROID_VR",
            Self::WebRemix => "WEB_REMIX",
        }
    }

    pub fn client_version(&self) -> &'static str {
        match self {
            Self::VisionOs => "1.02",
            Self::Ios => "21.29.1",
            Self::AndroidVr => "1.65.10",
            Self::WebRemix => "1.20260707.12.00",
        }
    }

    pub fn client_id(&self) -> &'static str {
        match self {
            Self::VisionOs => "101",
            Self::Ios => "5",
            Self::AndroidVr => "28",
            Self::WebRemix => "67",
        }
    }

    pub fn user_agent(&self) -> &'static str {
        match self {
            Self::VisionOs => "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
            Self::Ios => "com.google.ios.youtube/21.29.1 (iPhone16,2; U; CPU iOS 18_5 like Mac OS X;)",
            Self::AndroidVr => "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
            Self::WebRemix => WEB_USER_AGENT,
        }
    }

    pub fn origin(&self) -> Option<&'static str> {
        match self {
            Self::VisionOs => Some(YOUTUBE_ORIGIN),
            Self::WebRemix => Some(MUSIC_ORIGIN),
            Self::Ios | Self::AndroidVr => None,
        }
    }

    pub fn media_headers(&self) -> HashMap<String, String> {
        let mut map = HashMap::new();
        map.insert("User-Agent".to_string(), self.user_agent().to_string());
        if let Some(origin) = self.origin() {
            map.insert("Origin".to_string(), origin.to_string());
            map.insert("Referer".to_string(), format!("{origin}/"));
        }
        map
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchTrackResult {
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub duration: Option<String>,
    pub thumbnail_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamFormatInfo {
    pub itag: u64,
    pub mime_type: String,
    pub bitrate: Option<u64>,
    pub audio_sample_rate: Option<String>,
    pub audio_channels: Option<u64>,
    pub width: Option<u64>,
    pub height: Option<u64>,
    pub content_length: Option<String>,
    pub loudness_db: Option<f64>,
    pub direct_url: Option<String>,
    pub has_signature_cipher: bool,
    pub is_audio: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerResolveResult {
    pub video_id: String,
    pub client_used: String,
    pub playability_status: String,
    pub playability_reason: Option<String>,
    pub title: Option<String>,
    pub author: Option<String>,
    pub length_seconds: Option<String>,
    pub audio_formats: Vec<StreamFormatInfo>,
    pub video_formats: Vec<StreamFormatInfo>,
    pub media_headers: HashMap<String, String>,
    pub resolve_ms: u64,
}

pub struct InnerTubeClient {
    http: reqwest::Client,
}

impl InnerTubeClient {
    pub fn new() -> Result<Self, InnerTubeError> {
        let http = reqwest::Client::builder().tcp_nodelay(true).build()?;
        Ok(Self { http })
    }

    /// Fetches a fresh Google `visitorData` token from YouTube's service worker bootstrap.
    pub async fn fetch_visitor_data(&self) -> Result<String, InnerTubeError> {
        let body = self
            .http
            .get("https://www.youtube.com/sw.js_data")
            .header(USER_AGENT, WEB_USER_AGENT)
            .send()
            .await?
            .text()
            .await?;

        let stripped = body
            .split_once('\n')
            .map(|(_, rest)| rest)
            .unwrap_or_else(|| body.get(5..).unwrap_or(&body));

        let json: Value = serde_json::from_str(stripped)?;
        find_visitor_data(&json).ok_or(InnerTubeError::MissingVisitorData)
    }

    /// Searches YouTube Music songs via `WEB_REMIX` (`/youtubei/v1/search`).
    pub async fn search_songs(
        &self,
        query: &str,
        visitor_data: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<Vec<SearchTrackResult>, InnerTubeError> {
        let profile = PlayerClientProfile::WebRemix;
        let payload = json!({
            "context": {
                "client": {
                    "clientName": profile.client_name(),
                    "clientVersion": profile.client_version(),
                    "hl": "en",
                    "gl": "US",
                    "visitorData": visitor_data
                }
            },
            "query": query,
            "params": "EgWKAQIIAWoMEAMQBBAJEAoQBRAV"
        });

        let mut headers = HeaderMap::new();
        headers.insert(USER_AGENT, HeaderValue::from_static(WEB_USER_AGENT));
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(ORIGIN, HeaderValue::from_static(MUSIC_ORIGIN));
        headers.insert(
            REFERER,
            HeaderValue::from_static("https://music.youtube.com/"),
        );
        headers.insert(ACCEPT_LANGUAGE, HeaderValue::from_static("en-US,en;q=0.9"));
        headers.insert("X-YouTube-Client-Name", HeaderValue::from_static("67"));
        headers.insert(
            "X-YouTube-Client-Version",
            HeaderValue::from_static("1.20260707.12.00"),
        );
        if let Some(vd) = visitor_data {
            if let Ok(hv) = HeaderValue::from_str(vd) {
                headers.insert("X-Goog-Visitor-Id", hv);
            }
        }
        apply_auth_headers(&mut headers, cookie, profile.origin().unwrap_or(YOUTUBE_ORIGIN));
        apply_auth_headers(&mut headers, cookie, MUSIC_ORIGIN);

        let resp = self
            .http
            .post(format!("{MUSIC_BASE}/search?prettyPrint=false"))
            .headers(headers)
            .json(&payload)
            .send()
            .await?;

        let status = resp.status();
        let text = resp.text().await?;
        if !status.is_success() {
            return Err(InnerTubeError::Status {
                status: status.as_u16(),
                body: text,
            });
        }

        let val: Value = serde_json::from_str(&text)?;
        let mut tracks = Vec::new();
        collect_music_items(&val, &mut tracks);
        tracks.truncate(20);
        Ok(tracks)
    }

    /// Calls `/youtubei/v1/player` for a specific `PlayerClientProfile` (optionally with a BotGuard PoToken and cookie session).
    pub async fn fetch_player(
        &self,
        video_id: &str,
        profile: PlayerClientProfile,
        visitor_data: Option<&str>,
        po_token: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<PlayerResolveResult, InnerTubeError> {
        let start = std::time::Instant::now();

        let mut client_obj = json!({
            "clientName": profile.client_name(),
            "clientVersion": profile.client_version(),
            "hl": "en",
            "gl": "US",
        });

        if let Some(vd) = visitor_data {
            client_obj["visitorData"] = Value::String(vd.to_string());
        }
        if profile == PlayerClientProfile::VisionOs {
            client_obj["deviceMake"] = json!("Apple");
            client_obj["deviceModel"] = json!("RealityDevice17,1");
            client_obj["osName"] = json!("visionOS");
            client_obj["osVersion"] = json!("26.5.23O471");
        } else if profile == PlayerClientProfile::Ios {
            client_obj["deviceMake"] = json!("Apple");
            client_obj["deviceModel"] = json!("iPhone16,2");
            client_obj["osName"] = json!("iOS");
            client_obj["osVersion"] = json!("18.5.0.22F76");
        } else if profile == PlayerClientProfile::AndroidVr {
            client_obj["deviceMake"] = json!("Oculus");
            client_obj["deviceModel"] = json!("Quest 3");
            client_obj["androidSdkVersion"] = json!(32);
            client_obj["osName"] = json!("Android");
            client_obj["osVersion"] = json!("12L");
        }

        let mut body = json!({
            "context": {
                "client": client_obj
            },
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true
        });

        if let Some(pot) = po_token {
            body["serviceIntegrityDimensions"] = json!({ "poToken": pot });
        }

        let mut headers = HeaderMap::new();
        headers.insert(
            USER_AGENT,
            HeaderValue::from_str(profile.user_agent()).unwrap_or_else(|_| {
                HeaderValue::from_static(WEB_USER_AGENT)
            }),
        );
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(
            "X-YouTube-Client-Name",
            HeaderValue::from_static(profile.client_id()),
        );
        headers.insert(
            "X-YouTube-Client-Version",
            HeaderValue::from_static(profile.client_version()),
        );
        if let Some(origin) = profile.origin() {
            if let Ok(hv) = HeaderValue::from_str(origin) {
                headers.insert(ORIGIN, hv);
            }
            if let Ok(hv) = HeaderValue::from_str(&format!("{origin}/")) {
                headers.insert(REFERER, hv);
            }
        }
        if let Some(vd) = visitor_data {
            if let Ok(hv) = HeaderValue::from_str(vd) {
                headers.insert("X-Goog-Visitor-Id", hv);
            }
        }
        apply_auth_headers(&mut headers, cookie, profile.origin().unwrap_or(YOUTUBE_ORIGIN));

        let endpoint = match profile {
            PlayerClientProfile::WebRemix => format!("{MUSIC_BASE}/player?prettyPrint=false"),
            PlayerClientProfile::VisionOs
            | PlayerClientProfile::Ios
            | PlayerClientProfile::AndroidVr => {
                format!("{YOUTUBE_ORIGIN}/youtubei/v1/player?prettyPrint=false")
            }
        };

        let resp = self
            .http
            .post(endpoint)
            .headers(headers)
            .json(&body)
            .send()
            .await?;

        let status = resp.status();
        let text = resp.text().await?;
        if !status.is_success() {
            return Err(InnerTubeError::Status {
                status: status.as_u16(),
                body: text,
            });
        }

        let val: Value = serde_json::from_str(&text)?;
        let playability_status = val
            .pointer("/playabilityStatus/status")
            .and_then(|v| v.as_str())
            .unwrap_or("UNKNOWN")
            .to_string();
        let playability_reason = val
            .pointer("/playabilityStatus/reason")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        let title = val
            .pointer("/videoDetails/title")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let author = val
            .pointer("/videoDetails/author")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let length_seconds = val
            .pointer("/videoDetails/lengthSeconds")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        let loudness_db = val
            .pointer("/playerConfig/audioConfig/loudnessDb")
            .and_then(|v| v.as_f64());

        let mut audio_formats = Vec::new();
        let mut video_formats = Vec::new();

        if let Some(adaptive) = val
            .pointer("/streamingData/adaptiveFormats")
            .and_then(|v| v.as_array())
        {
            for item in adaptive {
                let mime = item
                    .get("mimeType")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let is_audio = mime.starts_with("audio/");
                let direct_url = item
                    .get("url")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let has_signature_cipher = item.get("signatureCipher").is_some();

                let info = StreamFormatInfo {
                    itag: item.get("itag").and_then(|v| v.as_u64()).unwrap_or(0),
                    mime_type: mime,
                    bitrate: item.get("bitrate").and_then(|v| v.as_u64()),
                    audio_sample_rate: item
                        .get("audioSampleRate")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string()),
                    audio_channels: item.get("audioChannels").and_then(|v| v.as_u64()),
                    width: item.get("width").and_then(|v| v.as_u64()),
                    height: item.get("height").and_then(|v| v.as_u64()),
                    content_length: item
                        .get("contentLength")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string()),
                    loudness_db,
                    direct_url,
                    has_signature_cipher,
                    is_audio,
                };

                if is_audio {
                    audio_formats.push(info);
                } else {
                    video_formats.push(info);
                }
            }
        }

        audio_formats.sort_by(|a, b| b.bitrate.cmp(&a.bitrate));
        video_formats.sort_by(|a, b| b.height.cmp(&a.height).then(b.bitrate.cmp(&a.bitrate)));

        Ok(PlayerResolveResult {
            video_id: video_id.to_string(),
            client_used: profile.client_name().to_string(),
            playability_status,
            playability_reason,
            title,
            author,
            length_seconds,
            audio_formats,
            video_formats,
            media_headers: profile.media_headers(),
            resolve_ms: start.elapsed().as_millis() as u64,
        })
    }
}

fn apply_auth_headers(headers: &mut HeaderMap, cookie: Option<&str>, origin: &str) {
    let Some(raw_cookie) = cookie.map(str::trim).filter(|c| !c.is_empty()) else {
        return;
    };
    if let Ok(hv) = HeaderValue::from_str(raw_cookie) {
        headers.insert(reqwest::header::COOKIE, hv);
    }
    headers.insert("X-Goog-AuthUser", HeaderValue::from_static("0"));
    if let Some(sapisid) = extract_sapisid(raw_cookie) {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let digest = sha1_hex(format!("{ts} {sapisid} {origin}").as_bytes());
        if let Ok(hv) = HeaderValue::from_str(&format!("SAPISIDHASH {ts}_{digest}")) {
            headers.insert(reqwest::header::AUTHORIZATION, hv);
        }
    }
}

pub fn extract_sapisid(cookie: &str) -> Option<&str> {
    const KEYS: [&str; 3] = ["SAPISID", "__Secure-3PAPISID", "__Secure-1PAPISID"];
    for key in KEYS {
        for part in cookie.split(';') {
            let trimmed = part.trim();
            if let Some((k, v)) = trimmed.split_once('=') {
                if k.trim() == key && !v.trim().is_empty() {
                    return Some(v.trim());
                }
            }
        }
    }
    None
}

fn sha1_hex(data: &[u8]) -> String {
    let mut h0: u32 = 0x67452301;
    let mut h1: u32 = 0xEFCDAB89;
    let mut h2: u32 = 0x98BADCFE;
    let mut h3: u32 = 0x10325476;
    let mut h4: u32 = 0xC3D2E1F0;

    let bit_len = (data.len() as u64) * 8;
    let mut msg = data.to_vec();
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDC),
                _ => (b ^ c ^ d, 0xCA62C1D6),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    format!("{h0:08x}{h1:08x}{h2:08x}{h3:08x}{h4:08x}")
}

fn find_visitor_data(val: &Value) -> Option<String> {
    match val {
        Value::Array(arr) => arr.iter().find_map(find_visitor_data),
        Value::String(s) => {
            if s.starts_with("Cg")
                && s.len() >= 42
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'%' || b == b'-')
            {
                Some(s.clone())
            } else {
                None
            }
        }
        _ => None,
    }
}

fn collect_music_items(val: &Value, out: &mut Vec<SearchTrackResult>) {
    match val {
        Value::Object(map) => {
            if let Some(renderer) = map.get("musicResponsiveListItemRenderer") {
                if let Some(track) = parse_music_list_item(renderer) {
                    if !out.iter().any(|t| t.video_id == track.video_id) {
                        out.push(track);
                    }
                }
            }
            for v in map.values() {
                collect_music_items(v, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_music_items(v, out);
            }
        }
        _ => {}
    }
}

fn parse_music_list_item(renderer: &Value) -> Option<SearchTrackResult> {
    let video_id = renderer
        .pointer("/playlistItemData/videoId")
        .or_else(|| {
            renderer.pointer(
                "/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId",
            )
        })
        .and_then(|v| v.as_str())?
        .to_string();

    let title = renderer
        .pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs/0/text")
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown Title")
        .to_string();

    let runs = renderer
        .pointer("/flexColumns/1/musicResponsiveListItemFlexColumnRenderer/text/runs")
        .and_then(|v| v.as_array());

    let mut artist = String::new();
    let mut duration = None;
    if let Some(runs) = runs {
        if let Some(first) = runs.first().and_then(|r| r.get("text")).and_then(|t| t.as_str()) {
            artist = first.to_string();
        }
        if let Some(last) = runs.last().and_then(|r| r.get("text")).and_then(|t| t.as_str()) {
            if last.contains(':') {
                duration = Some(last.to_string());
            }
        }
    }
    if artist.is_empty() {
        artist = "Unknown Artist".to_string();
    }

    let thumbnail_url = renderer
        .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.last())
        .and_then(|t| t.get("url"))
        .and_then(|u| u.as_str())
        .map(|s| s.to_string());

    Some(SearchTrackResult {
        video_id,
        title,
        artist,
        duration,
        thumbnail_url,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_valid_visitor_data_shape() {
        let sample = json!([null, ["Cg1234567890abcdefghijklmnopqrstuvwxyzABCDEF"]]);
        assert_eq!(
            find_visitor_data(&sample).as_deref(),
            Some("Cg1234567890abcdefghijklmnopqrstuvwxyzABCDEF")
        );
    }

    #[test]
    fn computes_rfc3174_sha1_and_extracts_sapisid() {
        assert_eq!(
            sha1_hex(b"abc"),
            "a9993e364706816aba3e25717850c26c9cd0d89d"
        );
        assert_eq!(
            extract_sapisid("PREF=tz=Asia.Jakarta; __Secure-3PAPISID=xyz123; SID=abc"),
            Some("xyz123")
        );
    }

    #[tokio::test]
    #[ignore = "hits live YouTube Music InnerTube endpoints"]
    async fn live_innertube_search_and_player_resolve() {
        let client = InnerTubeClient::new().expect("client init");
        let vd = client.fetch_visitor_data().await.expect("visitorData");
        assert!(vd.starts_with("Cg"));

        let songs = client
            .search_songs("Daft Punk Get Lucky", Some(&vd), None)
            .await
            .expect("search_songs");
        assert!(!songs.is_empty(), "expected search results from YouTube Music");

        let first = &songs[0];
        println!(
            "Top search hit: {} - {} ({})",
            first.title, first.artist, first.video_id
        );

        let player = client
            .fetch_player(
                &first.video_id,
                PlayerClientProfile::VisionOs,
                Some(&vd),
                None,
                None,
            )
            .await
            .expect("fetch_player");
        println!(
            "Player status={} resolve_ms={} audio_formats={} video_formats={}",
            player.playability_status,
            player.resolve_ms,
            player.audio_formats.len(),
            player.video_formats.len()
        );
        assert_eq!(player.playability_status, "OK");
        let audio = player
            .audio_formats
            .iter()
            .find(|f| f.direct_url.is_some())
            .expect("expected at least one direct audio stream URL");

        let http = reqwest::Client::new();
        let mut req = http
            .get(audio.direct_url.as_ref().unwrap())
            .header("Range", "bytes=0-");
        for (k, v) in &player.media_headers {
            req = req.header(k, v);
        }
        let media_resp = req.send().await.expect("media fetch");
        assert!(media_resp.status().is_success());
        let downloaded = media_resp.bytes().await.expect("media bytes");
        println!("Downloaded full track bytes={}", downloaded.len());
        assert!(
            downloaded.len() > 1_500_000,
            "expected >1.5MB full track without 1MB cutoff, got {}",
            downloaded.len()
        );
    }
}
