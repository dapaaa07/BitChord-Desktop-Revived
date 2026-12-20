use crate::cipher::{
    apply_solved_params, collect_unique_challenges, extract_n_param, parse_signature_cipher,
    EjsCipherSolver, ParsedSignatureCipher,
};
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT_LANGUAGE, CONTENT_TYPE, ORIGIN, REFERER, USER_AGENT};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Arc};
use thiserror::Error;
use tokio::sync::{Mutex, RwLock};
use tracing::{debug, warn};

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
    Auto,
    VisionOs,
    WebRemix,
    AndroidVr,
    Ios,
}

impl PlayerClientProfile {
    pub fn client_name(&self) -> &'static str {
        match self {
            Self::Auto | Self::VisionOs => "VISIONOS",
            Self::Ios => "IOS",
            Self::AndroidVr => "ANDROID_VR",
            Self::WebRemix => "WEB_REMIX",
        }
    }

    pub fn client_version(&self) -> &'static str {
        match self {
            Self::Auto | Self::VisionOs => "1.02",
            Self::Ios => "21.29.1",
            Self::AndroidVr => "1.65.10",
            Self::WebRemix => "1.20261215.06.00",
        }
    }

    pub fn client_id(&self) -> &'static str {
        match self {
            Self::Auto | Self::VisionOs => "101",
            Self::Ios => "5",
            Self::AndroidVr => "28",
            Self::WebRemix => "67",
        }
    }

    pub fn user_agent(&self) -> &'static str {
        match self {
            Self::Auto | Self::VisionOs => "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
            Self::Ios => "com.google.ios.youtube/21.29.1 (iPhone16,2; U; CPU iOS 18_5 like Mac OS X;)",
            Self::AndroidVr => "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
            Self::WebRemix => WEB_USER_AGENT,
        }
    }

    pub fn origin(&self) -> Option<&'static str> {
        match self {
            Self::Auto | Self::VisionOs => Some(YOUTUBE_ORIGIN),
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

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SearchFilter {
    All,
    Songs,
    Videos,
    Albums,
    Artists,
    Playlists,
}

impl SearchFilter {
    pub fn yt_music_params(&self) -> Option<&'static str> {
        match self {
            Self::All => None,
            Self::Songs => Some("EgWKAQIIAWoMEAMQBBAJEAoQBRAV"),
            Self::Videos => Some("EgWKAQIQAWoMEAMQBBAJEAoQBRAV"),
            Self::Albums => Some("EgWKAQIYAWoMEAMQBBAJEAoQBRAV"),
            Self::Artists => Some("EgWKAQIgAWoMEAMQBBAJEAoQBRAV"),
            Self::Playlists => Some("EgWKAQIoAWoMEAMQBBAJEAoQBRAV"),
        }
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
    #[serde(default)]
    pub subtitle: Option<String>,
    #[serde(default)]
    pub browse_id: Option<String>,
    #[serde(default)]
    pub playlist_id: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeShelf {
    pub title: String,
    pub items: Vec<SearchTrackResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoodGenreTile {
    pub title: String,
    pub color_hex: String,
    pub browse_id: String,
    pub params: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoodGenreSection {
    pub title: String,
    pub items: Vec<MoodGenreTile>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchSuggestionsResult {
    pub queries: Vec<String>,
    pub items: Vec<SearchTrackResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistPageResult {
    pub browse_id: String,
    pub name: String,
    pub avatar_url: Option<String>,
    pub banner_url: Option<String>,
    pub subscribers: Option<String>,
    pub monthly_listeners: Option<String>,
    pub description: Option<String>,
    pub top_songs: Vec<SearchTrackResult>,
    pub shelves: Vec<HomeShelf>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountProfile {
    pub name: String,
    pub handle: Option<String>,
    pub avatar_url: Option<String>,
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

#[derive(Clone)]
struct WebPlayerConfig {
    web_remix_version: String,
    player_url: String,
    player_js: String,
    signature_timestamp: u64,
    fetched_at: std::time::Instant,
}

pub struct InnerTubeClient {
    http: reqwest::Client,
    web_player_config: RwLock<Option<WebPlayerConfig>>,
    web_config_lock: Mutex<()>,
    cipher_solver: Mutex<Option<Arc<EjsCipherSolver>>>,
}

impl InnerTubeClient {
    pub fn new() -> Result<Self, InnerTubeError> {
        let http = reqwest::Client::builder().tcp_nodelay(true).build()?;
        Ok(Self {
            http,
            web_player_config: RwLock::new(None),
            web_config_lock: Mutex::new(()),
            cipher_solver: Mutex::new(None),
        })
    }

    pub fn http_client(&self) -> &reqwest::Client {
        &self.http
    }

    pub async fn fetch_image_data_url(&self, url: &str) -> Result<String, String> {
        if !url.starts_with("https://") {
            return Err("only https artwork urls are supported".to_string());
        }
        let resp = self.http.get(url).send().await.map_err(|e| e.to_string())?;
        if !resp.status().is_success() {
            return Err(format!("HTTP {}", resp.status()));
        }
        let ct = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("image/jpeg")
            .split(';')
            .next()
            .unwrap_or("image/jpeg")
            .to_string();
        let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
        if bytes.len() > 1_024_000 {
            return Err("artwork too large".to_string());
        }
        use base64::{engine::general_purpose, Engine as _};
        let b64 = general_purpose::STANDARD.encode(&bytes);
        Ok(format!("data:{ct};base64,{b64}"))
    }

    async fn get_cipher_solver(&self) -> Result<Arc<EjsCipherSolver>, String> {
        let mut guard = self.cipher_solver.lock().await;
        if let Some(existing) = guard.as_ref() {
            return Ok(Arc::clone(existing));
        }
        let solver = tokio::task::spawn_blocking(EjsCipherSolver::new)
            .await
            .map_err(|e| format!("cipher thread panic: {e}"))?
            .map_err(|e| e.to_string())?;
        let arc = Arc::new(solver);
        *guard = Some(Arc::clone(&arc));
        Ok(arc)
    }

    async fn ensure_web_player_config(&self) -> Option<WebPlayerConfig> {
        if let Some(cfg) = self.web_player_config.read().await.clone() {
            if cfg.fetched_at.elapsed().as_secs() < 3600 {
                return Some(cfg);
            }
        }

        let _lock = self.web_config_lock.lock().await;
        if let Some(cfg) = self.web_player_config.read().await.clone() {
            if cfg.fetched_at.elapsed().as_secs() < 3600 {
                return Some(cfg);
            }
        }

        let html = self
            .http
            .get("https://music.youtube.com/")
            .header(USER_AGENT, WEB_USER_AGENT)
            .send()
            .await
            .ok()?
            .text()
            .await
            .ok()?;

        let web_remix_version = extract_json_string_field(&html, "PLAYER_CLIENT_VERSION")
            .or_else(|| extract_json_string_field(&html, "INNERTUBE_CLIENT_VERSION"))
            .unwrap_or_else(|| PlayerClientProfile::WebRemix.client_version().to_string());

        let js_path = extract_json_string_field(&html, "jsUrl")?;
        // Prefer standard `player_ias.vflset/en_US/base.js` if `js_path` points to es6/localized variant,
        // or fetch the exact `jsUrl` from youtube.com.
        let player_url = if let Some(hash) = extract_player_hash(&js_path) {
            format!("https://www.youtube.com/s/player/{hash}/player_ias.vflset/en_US/base.js")
        } else if js_path.starts_with("http") {
            js_path
        } else {
            format!("https://www.youtube.com{js_path}")
        };

        let player_js = self
            .http
            .get(&player_url)
            .header(USER_AGENT, WEB_USER_AGENT)
            .send()
            .await
            .ok()?
            .text()
            .await
            .ok()?;

        let signature_timestamp = extract_signature_timestamp(&player_js).unwrap_or(20802);
        debug!(
            "Fetched YouTube web player config: ver={web_remix_version} sts={signature_timestamp} len={}",
            player_js.len()
        );

        let cfg = WebPlayerConfig {
            web_remix_version,
            player_url,
            player_js,
            signature_timestamp,
            fetched_at: std::time::Instant::now(),
        };
        *self.web_player_config.write().await = Some(cfg.clone());
        Some(cfg)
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

    fn build_web_remix_context(visitor_data: Option<&str>) -> Value {
        let profile = PlayerClientProfile::WebRemix;
        json!({
            "client": {
                "clientName": profile.client_name(),
                "clientVersion": profile.client_version(),
                "hl": "en",
                "gl": "US",
                "visitorData": visitor_data
            }
        })
    }

    fn build_web_remix_headers(visitor_data: Option<&str>, cookie: Option<&str>) -> HeaderMap {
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
            HeaderValue::from_static("1.20261215.06.00"),
        );
        if let Some(vd) = visitor_data {
            if let Ok(hv) = HeaderValue::from_str(vd) {
                headers.insert("X-Goog-Visitor-Id", hv);
            }
        }
        apply_auth_headers(&mut headers, cookie, MUSIC_ORIGIN);
        headers
    }

    /// Searches YouTube Music songs via `WEB_REMIX` (`/youtubei/v1/search`).
    pub async fn search_songs(
        &self,
        query: &str,
        visitor_data: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<Vec<SearchTrackResult>, InnerTubeError> {
        self.search_filtered(query, SearchFilter::Songs, visitor_data, cookie)
            .await
    }

    /// Searches YouTube Music across All / Songs / Videos / Albums / Artists / Playlists.
    /// For `Videos` (and `All` fallback), also queries standard YouTube `videoRenderer`
    /// so non-YTM-indexed tracks (live/covers/unlisted music uploads) appear seamlessly.
    pub async fn search_filtered(
        &self,
        query: &str,
        filter: SearchFilter,
        visitor_data: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<Vec<SearchTrackResult>, InnerTubeError> {
        let mut payload = json!({
            "context": Self::build_web_remix_context(visitor_data),
            "query": query
        });
        if let Some(params) = filter.yt_music_params() {
            payload["params"] = Value::String(params.to_string());
        }
        let headers = Self::build_web_remix_headers(visitor_data, cookie);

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
        collect_music_items(&val, filter, &mut tracks);

        if filter == SearchFilter::Videos || (filter == SearchFilter::All && tracks.len() < 12) {
            if let Ok(yt_videos) = self
                .search_youtube_videos(query, visitor_data, cookie)
                .await
            {
                for v in yt_videos {
                    if !tracks
                        .iter()
                        .any(|t| !t.video_id.is_empty() && t.video_id == v.video_id)
                    {
                        tracks.push(v);
                    }
                }
            }
        }

        let limit = if filter == SearchFilter::All { 45 } else { 30 };
        tracks.truncate(limit);
        Ok(tracks)
    }

    async fn search_youtube_videos(
        &self,
        query: &str,
        visitor_data: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<Vec<SearchTrackResult>, InnerTubeError> {
        let payload = json!({
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": "2.20261215.00.00",
                    "hl": "en",
                    "gl": "US",
                    "visitorData": visitor_data
                }
            },
            "query": query,
            "params": "EgIQAQ%3D%3D"
        });
        let mut headers = HeaderMap::new();
        headers.insert(USER_AGENT, HeaderValue::from_static(WEB_USER_AGENT));
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(ORIGIN, HeaderValue::from_static(YOUTUBE_ORIGIN));
        headers.insert(REFERER, HeaderValue::from_static("https://www.youtube.com/"));
        headers.insert(ACCEPT_LANGUAGE, HeaderValue::from_static("en-US,en;q=0.9"));
        headers.insert("X-YouTube-Client-Name", HeaderValue::from_static("1"));
        if let Some(vd) = visitor_data {
            if let Ok(hv) = HeaderValue::from_str(vd) {
                headers.insert("X-Goog-Visitor-Id", hv);
            }
        }
        apply_auth_headers(&mut headers, cookie, YOUTUBE_ORIGIN);

        let resp = self
            .http
            .post("https://www.youtube.com/youtubei/v1/search?prettyPrint=false")
            .headers(headers)
            .json(&payload)
            .send()
            .await?;
        if !resp.status().is_success() {
            return Ok(Vec::new());
        }
        let val: Value = serde_json::from_str(&resp.text().await?)?;
        let mut out = Vec::new();
        collect_youtube_video_items(&val, &mut out);
        out.truncate(15);
        Ok(out)
    }

    /// Fetches live YouTube Music autocomplete text suggestions & direct entity shortcuts
    /// (`music/get_search_suggestions`).
    pub async fn get_search_suggestions(
        &self,
        input: &str,
        visitor_data: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<SearchSuggestionsResult, InnerTubeError> {
        let payload = json!({
            "context": Self::build_web_remix_context(visitor_data),
            "input": input
        });
        let headers = Self::build_web_remix_headers(visitor_data, cookie);

        let resp = self
            .http
            .post(format!("{MUSIC_BASE}/music/get_search_suggestions?prettyPrint=false"))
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
        let mut res = SearchSuggestionsResult::default();
        collect_search_suggestions(&val, &mut res);
        res.queries.truncate(7);
        res.items.truncate(6);
        Ok(res)
    }

    /// Fetches Home or Explore shelves (`FEmusic_home` / `FEmusic_explore`) from YouTube Music.
    pub async fn browse_shelves(
        &self,
        browse_id: &str,
        visitor_data: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<Vec<HomeShelf>, InnerTubeError> {
        let payload = json!({
            "context": Self::build_web_remix_context(visitor_data),
            "browseId": browse_id
        });
        let headers = Self::build_web_remix_headers(visitor_data, cookie);

        let resp = self
            .http
            .post(format!("{MUSIC_BASE}/browse?prettyPrint=false"))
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
        let mut shelves = Vec::new();
        collect_shelves(&val, &mut shelves);
        Ok(shelves)
    }

    /// Fetches a full YouTube Music Artist page (`UC...` channel browseId):
    /// header metadata (avatar, subscribers, monthly listeners), top songs, albums, singles,
    /// music videos, live performances, playlists, and similar artists.
    pub async fn fetch_artist_page(
        &self,
        browse_id: &str,
        visitor_data: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<ArtistPageResult, InnerTubeError> {
        let payload = json!({
            "context": Self::build_web_remix_context(visitor_data),
            "browseId": browse_id
        });
        let headers = Self::build_web_remix_headers(visitor_data, cookie);

        let resp = self
            .http
            .post(format!("{MUSIC_BASE}/browse?prettyPrint=false"))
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
        Ok(parse_artist_page_response(browse_id, &val))
    }

    /// Fetches signed-in YouTube Music account name and avatar (`account/account_menu`).
    pub async fn fetch_account_profile(
        &self,
        visitor_data: Option<&str>,
        cookie: &str,
    ) -> Result<Option<AccountProfile>, InnerTubeError> {
        let payload = json!({
            "context": Self::build_web_remix_context(visitor_data)
        });
        let headers = Self::build_web_remix_headers(visitor_data, Some(cookie));

        let resp = self
            .http
            .post(format!("{MUSIC_BASE}/account/account_menu?prettyPrint=false"))
            .headers(headers)
            .json(&payload)
            .send()
            .await?;

        if !resp.status().is_success() {
            return Ok(None);
        }

        let val: Value = serde_json::from_str(&resp.text().await?)?;
        Ok(parse_account_profile(&val))
    }

    /// Fetches Up Next / Radio queue (`RDAMVM<video_id>`) from YouTube Music `next`.
    pub async fn fetch_up_next(
        &self,
        video_id: &str,
        visitor_data: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<Vec<SearchTrackResult>, InnerTubeError> {
        let playlist_id = format!("RDAMVM{video_id}");
        let payload = json!({
            "context": Self::build_web_remix_context(visitor_data),
            "videoId": video_id,
            "playlistId": playlist_id,
            "isAudioOnly": true
        });
        let headers = Self::build_web_remix_headers(visitor_data, cookie);

        let resp = self
            .http
            .post(format!("{MUSIC_BASE}/next?prettyPrint=false"))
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
        collect_playlist_panel_items(&val, &mut tracks);
        tracks.truncate(30);
        Ok(tracks)
    }

    /// Fetches official YouTube Music "Moods & moments" and "Genres" sections (`FEmusic_moods_and_genres`).
    pub async fn fetch_moods_and_genres(
        &self,
        visitor_data: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<Vec<MoodGenreSection>, InnerTubeError> {
        let payload = json!({
            "context": Self::build_web_remix_context(visitor_data),
            "browseId": "FEmusic_moods_and_genres"
        });
        let headers = Self::build_web_remix_headers(visitor_data, cookie);

        let resp = self
            .http
            .post(format!("{MUSIC_BASE}/browse?prettyPrint=false"))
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
        let mut sections = Vec::new();
        collect_mood_genre_sections(&val, &mut sections);
        Ok(sections)
    }

    /// Fetches playable tracks from a YouTube Music mood/genre category (`browseId` + `params`),
    /// falling back to `search_songs` by category title if only playlists are returned.
    pub async fn browse_category_tracks(
        &self,
        browse_id: &str,
        params: Option<&str>,
        fallback_query: Option<&str>,
        visitor_data: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<Vec<SearchTrackResult>, InnerTubeError> {
        let mut payload = json!({
            "context": Self::build_web_remix_context(visitor_data),
            "browseId": browse_id
        });
        if let Some(p) = params {
            payload["params"] = Value::String(p.to_string());
        }
        let headers = Self::build_web_remix_headers(visitor_data, cookie);

        let resp = self
            .http
            .post(format!("{MUSIC_BASE}/browse?prettyPrint=false"))
            .headers(headers)
            .json(&payload)
            .send()
            .await?;

        let status = resp.status();
        let text = resp.text().await?;
        if status.is_success() {
            let val: Value = serde_json::from_str(&text)?;
            let mut shelves = Vec::new();
            collect_shelves(&val, &mut shelves);
            let mut tracks: Vec<SearchTrackResult> = shelves
                .into_iter()
                .flat_map(|s| s.items.into_iter())
                .collect();
            if !tracks.is_empty() {
                tracks.truncate(24);
                return Ok(tracks);
            }
        }

        if let Some(q) = fallback_query {
            return self.search_songs(q, visitor_data, cookie).await;
        }
        Ok(Vec::new())
    }

    /// Calls `/youtubei/v1/player` for a specific `PlayerClientProfile`, automatically
    /// injecting `signatureTimestamp` and solving `signatureCipher` / `n` via `yt-dlp/ejs`
    /// when `WEB_REMIX` (or any ciphered format) is returned.
    pub async fn fetch_player(
        &self,
        video_id: &str,
        profile: PlayerClientProfile,
        visitor_data: Option<&str>,
        po_token: Option<&str>,
        cookie: Option<&str>,
    ) -> Result<PlayerResolveResult, InnerTubeError> {
        let start = std::time::Instant::now();
        let effective_profile = if profile == PlayerClientProfile::Auto {
            PlayerClientProfile::VisionOs
        } else {
            profile
        };

        let web_cfg = if effective_profile == PlayerClientProfile::WebRemix {
            self.ensure_web_player_config().await
        } else {
            None
        };

        let client_version = if effective_profile == PlayerClientProfile::WebRemix {
            web_cfg
                .as_ref()
                .map(|c| c.web_remix_version.as_str())
                .unwrap_or_else(|| effective_profile.client_version())
        } else {
            effective_profile.client_version()
        };

        let mut client_obj = json!({
            "clientName": effective_profile.client_name(),
            "clientVersion": client_version,
            "hl": "en",
            "gl": "US",
        });

        if let Some(vd) = visitor_data {
            client_obj["visitorData"] = Value::String(vd.to_string());
        }
        if effective_profile == PlayerClientProfile::VisionOs {
            client_obj["deviceMake"] = json!("Apple");
            client_obj["deviceModel"] = json!("RealityDevice17,1");
            client_obj["osName"] = json!("visionOS");
            client_obj["osVersion"] = json!("26.5.23O471");
        } else if effective_profile == PlayerClientProfile::Ios {
            client_obj["deviceMake"] = json!("Apple");
            client_obj["deviceModel"] = json!("iPhone16,2");
            client_obj["osName"] = json!("iOS");
            client_obj["osVersion"] = json!("18.5.0.22F76");
        } else if effective_profile == PlayerClientProfile::AndroidVr {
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

        if let Some(cfg) = &web_cfg {
            body["playbackContext"] = json!({
                "contentPlaybackContext": {
                    "signatureTimestamp": cfg.signature_timestamp
                }
            });
        }

        if let Some(pot) = po_token {
            body["serviceIntegrityDimensions"] = json!({ "poToken": pot });
        }

        let mut headers = HeaderMap::new();
        headers.insert(
            USER_AGENT,
            HeaderValue::from_str(effective_profile.user_agent())
                .unwrap_or_else(|_| HeaderValue::from_static(WEB_USER_AGENT)),
        );
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(
            "X-YouTube-Client-Name",
            HeaderValue::from_static(effective_profile.client_id()),
        );
        if let Ok(hv) = HeaderValue::from_str(client_version) {
            headers.insert("X-YouTube-Client-Version", hv);
        }
        if let Some(origin) = effective_profile.origin() {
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
        // Only attach Google session cookies to web clients; guest fast-path clients (VISIONOS)
        // reject mixed web auth headers.
        if effective_profile == PlayerClientProfile::WebRemix {
            apply_auth_headers(&mut headers, cookie, MUSIC_ORIGIN);
        }

        let endpoint = match effective_profile {
            PlayerClientProfile::WebRemix => format!("{MUSIC_BASE}/player?prettyPrint=false"),
            PlayerClientProfile::Auto
            | PlayerClientProfile::VisionOs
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

        struct RawFormat {
            info: StreamFormatInfo,
            parsed_cipher: Option<ParsedSignatureCipher>,
            raw_direct: Option<String>,
        }

        let mut raw_formats = Vec::new();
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
                let raw_direct = item
                    .get("url")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let raw_cipher = item.get("signatureCipher").and_then(|v| v.as_str());
                let parsed_cipher = raw_cipher.and_then(parse_signature_cipher);
                let has_signature_cipher = raw_cipher.is_some();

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
                    direct_url: raw_direct.clone(),
                    has_signature_cipher,
                    is_audio,
                };

                raw_formats.push(RawFormat {
                    info,
                    parsed_cipher,
                    raw_direct,
                });
            }
        }

        // Solve `signatureCipher` and `n` challenges using QuickJS + yt-dlp/ejs if needed.
        let cipher_list: Vec<Option<ParsedSignatureCipher>> =
            raw_formats.iter().map(|r| r.parsed_cipher.clone()).collect();
        let url_list: Vec<Option<&str>> =
            raw_formats.iter().map(|r| r.raw_direct.as_deref()).collect();
        let (sigs, ns) = collect_unique_challenges(&cipher_list, &url_list);

        if !sigs.is_empty() || !ns.is_empty() {
            let cfg = match web_cfg {
                Some(c) => Some(c),
                None => self.ensure_web_player_config().await,
            };
            if let Some(cfg) = cfg {
                match self.get_cipher_solver().await {
                    Ok(solver) => {
                        let p_url = cfg.player_url.clone();
                        let p_js = cfg.player_js.clone();
                        let solved = tokio::task::spawn_blocking(move || {
                            solver.solve(&p_url, &p_js, sigs, ns)
                        })
                        .await;
                        match solved {
                            Ok(Ok(solve_res)) => {
                                for rf in &mut raw_formats {
                                    if let Some(c) = &rf.parsed_cipher {
                                        let sig_val = solve_res.sig_map.get(&c.s).map(|s| s.as_str());
                                        let n_val = extract_n_param(&c.url)
                                            .and_then(|n| solve_res.n_map.get(&n).map(|s| s.as_str()));
                                        if let Some(sig) = sig_val {
                                            rf.info.direct_url = apply_solved_params(
                                                &c.url,
                                                Some((&c.sp, sig)),
                                                n_val,
                                            );
                                        }
                                    } else if let Some(u) = &rf.raw_direct {
                                        if let Some(n_key) = extract_n_param(u) {
                                            if let Some(n_val) = solve_res.n_map.get(&n_key) {
                                                rf.info.direct_url =
                                                    apply_solved_params(u, None, Some(n_val));
                                            }
                                        }
                                    }
                                }
                            }
                            Ok(Err(err)) => warn!("EJS cipher solve error: {err}"),
                            Err(err) => warn!("EJS cipher task join error: {err}"),
                        }
                    }
                    Err(err) => warn!("EJS solver init failed: {err}"),
                }
            }
        }

        let mut audio_formats = Vec::new();
        let mut video_formats = Vec::new();
        for rf in raw_formats {
            if rf.info.is_audio {
                audio_formats.push(rf.info);
            } else {
                video_formats.push(rf.info);
            }
        }

        audio_formats.sort_by(|a, b| b.bitrate.cmp(&a.bitrate));
        video_formats.sort_by(|a, b| b.height.cmp(&a.height).then(b.bitrate.cmp(&a.bitrate)));

        Ok(PlayerResolveResult {
            video_id: video_id.to_string(),
            client_used: effective_profile.client_name().to_string(),
            playability_status,
            playability_reason,
            title,
            author,
            length_seconds,
            audio_formats,
            video_formats,
            media_headers: effective_profile.media_headers(),
            resolve_ms: start.elapsed().as_millis() as u64,
        })
    }
}

fn extract_json_string_field(html: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\":\"");
    let start = html.find(&needle)? + needle.len();
    let rest = &html[start..];
    let end = rest.find('"')?;
    Some(rest[..end].replace("\\/", "/"))
}

fn extract_player_hash(js_url: &str) -> Option<String> {
    let marker = "/s/player/";
    let idx = js_url.find(marker)? + marker.len();
    let rest = &js_url[idx..];
    let end = rest.find('/')?;
    let hash = &rest[..end];
    if hash.len() >= 6 {
        Some(hash.to_string())
    } else {
        None
    }
}

fn extract_signature_timestamp(player_js: &str) -> Option<u64> {
    let marker = "signatureTimestamp:";
    let idx = player_js.find(marker)? + marker.len();
    let digits: String = player_js[idx..]
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    digits.parse().ok()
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

fn infer_kind_from_text_or_id(
    filter: SearchFilter,
    runs_text: &str,
    video_id: &str,
    browse_id: Option<&str>,
) -> String {
    match filter {
        SearchFilter::Songs => return "song".to_string(),
        SearchFilter::Videos => return "video".to_string(),
        SearchFilter::Albums => return "album".to_string(),
        SearchFilter::Artists => return "artist".to_string(),
        SearchFilter::Playlists => return "playlist".to_string(),
        SearchFilter::All => {}
    }
    let lower = runs_text.to_ascii_lowercase();
    if lower.contains("artist") || browse_id.is_some_and(|b| b.starts_with("UC")) {
        "artist".to_string()
    } else if lower.contains("album") || browse_id.is_some_and(|b| b.starts_with("MPRE")) {
        "album".to_string()
    } else if lower.contains("playlist") || browse_id.is_some_and(|b| b.starts_with("VL")) {
        "playlist".to_string()
    } else if lower.contains("video") {
        "video".to_string()
    } else if !video_id.is_empty() {
        "song".to_string()
    } else {
        "item".to_string()
    }
}

fn push_unique_search_item(out: &mut Vec<SearchTrackResult>, item: SearchTrackResult) {
    let dup = out.iter().any(|existing| {
        if !item.video_id.is_empty() && !existing.video_id.is_empty() {
            existing.video_id == item.video_id
        } else if item.browse_id.is_some() && existing.browse_id == item.browse_id {
            true
        } else {
            existing.title == item.title && existing.artist == item.artist
        }
    });
    if !dup {
        out.push(item);
    }
}

fn collect_music_items(val: &Value, filter: SearchFilter, out: &mut Vec<SearchTrackResult>) {
    match val {
        Value::Object(map) => {
            if let Some(card) = map.get("musicCardShelfRenderer") {
                if let Some(top) = parse_music_card_shelf(card, filter) {
                    push_unique_search_item(out, top);
                }
            }
            if let Some(renderer) = map.get("musicResponsiveListItemRenderer") {
                if let Some(track) = parse_music_list_item_with_filter(renderer, filter) {
                    push_unique_search_item(out, track);
                }
            }
            for v in map.values() {
                collect_music_items(v, filter, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_music_items(v, filter, out);
            }
        }
        _ => {}
    }
}

fn parse_music_card_shelf(card: &Value, filter: SearchFilter) -> Option<SearchTrackResult> {
    let title = card
        .pointer("/title/runs/0/text")
        .and_then(|v| v.as_str())?
        .to_string();
    let video_id = card
        .pointer("/title/runs/0/navigationEndpoint/watchEndpoint/videoId")
        .or_else(|| card.pointer("/onTap/watchEndpoint/videoId"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let browse_id = card
        .pointer("/title/runs/0/navigationEndpoint/browseEndpoint/browseId")
        .or_else(|| card.pointer("/onTap/browseEndpoint/browseId"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let playlist_id = card
        .pointer("/onTap/watchPlaylistEndpoint/playlistId")
        .or_else(|| card.pointer("/title/runs/0/navigationEndpoint/watchEndpoint/playlistId"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    if video_id.is_empty() && browse_id.is_none() && playlist_id.is_none() {
        return None;
    }

    let sub_runs: Vec<&str> = card
        .pointer("/subtitle/runs")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
                .collect()
        })
        .unwrap_or_default();
    let subtitle_str = sub_runs.join("");
    let kind = infer_kind_from_text_or_id(filter, &subtitle_str, &video_id, browse_id.as_deref());
    let artist = sub_runs
        .into_iter()
        .find(|s| {
            let t = s.trim();
            !t.is_empty()
                && t != "•"
                && t != "·"
                && !matches!(
                    t.to_ascii_lowercase().as_str(),
                    "song" | "video" | "artist" | "album" | "playlist" | "single" | "ep"
                )
        })
        .unwrap_or(if kind == "artist" { "Artist" } else { "Top result" })
        .trim()
        .to_string();

    let thumbnail_url = extract_last_thumbnail_url(
        card.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
    );

    Some(SearchTrackResult {
        video_id,
        title,
        artist,
        duration: None,
        thumbnail_url,
        subtitle: if subtitle_str.is_empty() {
            None
        } else {
            Some(subtitle_str)
        },
        browse_id,
        playlist_id,
        kind: Some(kind),
    })
}

fn parse_music_list_item(renderer: &Value) -> Option<SearchTrackResult> {
    parse_music_list_item_with_filter(renderer, SearchFilter::All)
}

fn parse_music_list_item_with_filter(
    renderer: &Value,
    filter: SearchFilter,
) -> Option<SearchTrackResult> {
    let video_id = renderer
        .pointer("/playlistItemData/videoId")
        .or_else(|| {
            renderer.pointer(
                "/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId",
            )
        })
        .or_else(|| renderer.pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs/0/navigationEndpoint/watchEndpoint/videoId"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let browse_id = renderer
        .pointer("/navigationEndpoint/browseEndpoint/browseId")
        .or_else(|| {
            renderer.pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs/0/navigationEndpoint/browseEndpoint/browseId")
        })
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let playlist_id = renderer
        .pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchPlaylistEndpoint/playlistId")
        .or_else(|| renderer.pointer("/navigationEndpoint/watchPlaylistEndpoint/playlistId"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    if video_id.is_empty() && browse_id.is_none() && playlist_id.is_none() {
        return None;
    }

    let title = renderer
        .pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs/0/text")
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown Title")
        .to_string();

    let runs = renderer
        .pointer("/flexColumns/1/musicResponsiveListItemFlexColumnRenderer/text/runs")
        .and_then(|v| v.as_array());

    let mut run_texts: Vec<&str> = Vec::new();
    let mut duration = None;
    if let Some(runs) = runs {
        for r in runs {
            if let Some(txt) = r.get("text").and_then(|t| t.as_str()) {
                run_texts.push(txt);
            }
        }
        if let Some(last) = run_texts.last() {
            if last.contains(':') {
                duration = Some((*last).to_string());
            }
        }
    }

    let subtitle_joined = if run_texts.is_empty() {
        None
    } else {
        Some(run_texts.join(""))
    };
    let kind = infer_kind_from_text_or_id(
        filter,
        subtitle_joined.as_deref().unwrap_or(""),
        &video_id,
        browse_id.as_deref(),
    );

    let artist = run_texts
        .iter()
        .copied()
        .find(|s| {
            let t = s.trim();
            !t.is_empty()
                && t != "•"
                && t != "·"
                && !t.contains(':')
                && !matches!(
                    t.to_ascii_lowercase().as_str(),
                    "song" | "video" | "artist" | "album" | "playlist" | "single" | "ep"
                )
        })
        .unwrap_or(if kind == "artist" { "Artist" } else { "YouTube Music" })
        .trim()
        .to_string();

    let thumbnail_url = extract_last_thumbnail_url(
        renderer.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
    );

    Some(SearchTrackResult {
        video_id,
        title,
        artist,
        duration,
        thumbnail_url,
        subtitle: subtitle_joined,
        browse_id,
        playlist_id,
        kind: Some(kind),
    })
}

fn collect_youtube_video_items(val: &Value, out: &mut Vec<SearchTrackResult>) {
    match val {
        Value::Object(map) => {
            if let Some(vid) = map.get("videoRenderer") {
                if let Some(item) = parse_youtube_video_renderer(vid) {
                    push_unique_search_item(out, item);
                }
            }
            for v in map.values() {
                collect_youtube_video_items(v, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_youtube_video_items(v, out);
            }
        }
        _ => {}
    }
}

fn parse_youtube_video_renderer(renderer: &Value) -> Option<SearchTrackResult> {
    let video_id = renderer.get("videoId").and_then(|v| v.as_str())?.to_string();
    let title = renderer
        .pointer("/title/runs/0/text")
        .or_else(|| renderer.pointer("/title/simpleText"))
        .and_then(|v| v.as_str())?
        .to_string();
    let channel = renderer
        .pointer("/ownerText/runs/0/text")
        .or_else(|| renderer.pointer("/longBylineText/runs/0/text"))
        .and_then(|v| v.as_str())
        .unwrap_or("YouTube")
        .to_string();
    let duration = renderer
        .pointer("/lengthText/simpleText")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let thumbnail_url = extract_last_thumbnail_url(renderer.pointer("/thumbnail/thumbnails"));

    Some(SearchTrackResult {
        video_id,
        title,
        artist: channel.clone(),
        duration,
        thumbnail_url,
        subtitle: Some(format!("YouTube Video · {channel}")),
        browse_id: None,
        playlist_id: None,
        kind: Some("video".to_string()),
    })
}

fn collect_shelves(val: &Value, out: &mut Vec<HomeShelf>) {
    match val {
        Value::Object(map) => {
            if let Some(carousel) = map.get("musicCarouselShelfRenderer") {
                if let Some(shelf) = parse_carousel_shelf(carousel) {
                    if !shelf.items.is_empty() {
                        out.push(shelf);
                    }
                }
            }
            if let Some(music_shelf) = map.get("musicShelfRenderer") {
                if let Some(shelf) = parse_music_shelf(music_shelf) {
                    if !shelf.items.is_empty() {
                        out.push(shelf);
                    }
                }
            }
            for v in map.values() {
                collect_shelves(v, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_shelves(v, out);
            }
        }
        _ => {}
    }
}

fn parse_carousel_shelf(carousel: &Value) -> Option<HomeShelf> {
    let title = carousel
        .pointer("/header/musicCarouselShelfBasicHeaderRenderer/title/runs/0/text")
        .and_then(|v| v.as_str())
        .unwrap_or("Recommended")
        .to_string();

    let contents = carousel.get("contents")?.as_array()?;
    let mut items = Vec::new();
    for entry in contents {
        let track = entry
            .get("musicTwoRowItemRenderer")
            .and_then(parse_music_two_row_item)
            .or_else(|| {
                entry
                    .get("musicResponsiveListItemRenderer")
                    .and_then(parse_music_list_item)
            });
        if let Some(t) = track {
            let dup = items.iter().any(|existing: &SearchTrackResult| {
                if !t.video_id.is_empty() && !existing.video_id.is_empty() {
                    existing.video_id == t.video_id
                } else if t.browse_id.is_some() && existing.browse_id == t.browse_id {
                    true
                } else {
                    existing.title == t.title && existing.artist == t.artist
                }
            });
            if !dup {
                items.push(t);
            }
        }
    }
    Some(HomeShelf { title, items })
}

fn parse_music_shelf(shelf: &Value) -> Option<HomeShelf> {
    let title = shelf
        .pointer("/title/runs/0/text")
        .and_then(|v| v.as_str())
        .unwrap_or("Picks")
        .to_string();

    let contents = shelf.get("contents")?.as_array()?;
    let mut items = Vec::new();
    for entry in contents {
        let track = entry
            .get("musicResponsiveListItemRenderer")
            .and_then(parse_music_list_item)
            .or_else(|| {
                entry
                    .get("musicTwoRowItemRenderer")
                    .and_then(parse_music_two_row_item)
            });
        if let Some(t) = track {
            let dup = items.iter().any(|existing: &SearchTrackResult| {
                if !t.video_id.is_empty() && !existing.video_id.is_empty() {
                    existing.video_id == t.video_id
                } else if t.browse_id.is_some() && existing.browse_id == t.browse_id {
                    true
                } else {
                    existing.title == t.title && existing.artist == t.artist
                }
            });
            if !dup {
                items.push(t);
            }
        }
    }
    Some(HomeShelf { title, items })
}

fn parse_music_two_row_item(renderer: &Value) -> Option<SearchTrackResult> {
    let video_id = renderer
        .pointer("/navigationEndpoint/watchEndpoint/videoId")
        .or_else(|| {
            renderer.pointer(
                "/thumbnailOverlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId",
            )
        })
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let browse_id = renderer
        .pointer("/navigationEndpoint/browseEndpoint/browseId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let playlist_id = renderer
        .pointer("/navigationEndpoint/watchEndpoint/playlistId")
        .or_else(|| {
            renderer.pointer(
                "/thumbnailOverlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchPlaylistEndpoint/playlistId",
            )
        })
        .or_else(|| {
            renderer.pointer(
                "/thumbnailOverlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/playlistId",
            )
        })
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    if video_id.is_empty() && browse_id.is_none() && playlist_id.is_none() {
        return None;
    }

    let title = renderer
        .pointer("/title/runs/0/text")
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown Title")
        .to_string();

    let full_subtitle: Vec<&str> = renderer
        .pointer("/subtitle/runs")
        .and_then(|v| v.as_array())
        .map(|runs| {
            runs.iter()
                .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let subtitle_joined = if full_subtitle.is_empty() {
        None
    } else {
        Some(full_subtitle.join(" "))
    };

    let artist_parts: Vec<&str> = full_subtitle
        .iter()
        .copied()
        .filter(|s| {
            *s != "•"
                && *s != "·"
                && !matches!(
                    s.to_ascii_lowercase().as_str(),
                    "song" | "video" | "single" | "ep" | "album" | "mix" | "playlist"
                )
        })
        .collect();

    let artist = if artist_parts.is_empty() {
        subtitle_joined
            .clone()
            .unwrap_or_else(|| "YouTube Music".to_string())
    } else {
        artist_parts[0].to_string()
    };

    let thumbnail_url = extract_last_thumbnail_url(
        renderer
            .pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails")
            .or_else(|| {
                renderer.pointer(
                    "/thumbnailRenderer/croppedSquareThumbnailRenderer/thumbnail/thumbnails",
                )
            }),
    );

    let inferred_kind = infer_kind_from_text_or_id(
        SearchFilter::All,
        subtitle_joined.as_deref().unwrap_or(""),
        &video_id,
        browse_id.as_deref(),
    );

    Some(SearchTrackResult {
        video_id,
        title,
        artist,
        duration: None,
        thumbnail_url,
        subtitle: subtitle_joined,
        browse_id,
        playlist_id,
        kind: Some(inferred_kind),
    })
}

fn parse_artist_page_response(browse_id: &str, val: &Value) -> ArtistPageResult {
    let header = val
        .pointer("/header/musicImmersiveHeaderRenderer")
        .or_else(|| val.pointer("/header/musicVisualHeaderRenderer"))
        .or_else(|| val.pointer("/header/musicDetailHeaderRenderer"));

    let name = header
        .and_then(|h| h.pointer("/title/runs/0/text"))
        .and_then(|v| v.as_str())
        .unwrap_or("Artist")
        .to_string();

    let foreground_thumb = header.and_then(|h| {
        extract_last_thumbnail_url(
            h.pointer("/foregroundThumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                .or_else(|| h.pointer("/thumbnail/croppedSquareThumbnailRenderer/thumbnail/thumbnails")),
        )
    });

    let banner_url = header.and_then(|h| {
        extract_last_thumbnail_url(h.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"))
    });

    let avatar_url = foreground_thumb.or_else(|| banner_url.clone());

    let subscribers = header.and_then(|h| {
        h.pointer("/subscriptionButton/subscribeButtonRenderer/subscriberCountText/runs/0/text")
            .or_else(|| {
                h.pointer("/subscriptionButton/subscribeButtonRenderer/longSubscriberCountText/runs/0/text")
            })
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
    });

    let monthly_listeners = header.and_then(|h| {
        h.pointer("/monthlyListenerCount/runs/0/text")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
    });

    let description = header.and_then(|h| {
        h.pointer("/description/runs/0/text")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
    });

    let mut all_shelves = Vec::new();
    collect_shelves(val, &mut all_shelves);

    let mut top_songs = Vec::new();
    let mut shelves = Vec::new();
    for shelf in all_shelves {
        let lower = shelf.title.to_ascii_lowercase();
        if (lower == "songs" || lower == "top songs") && top_songs.is_empty() {
            top_songs = shelf.items;
        } else {
            shelves.push(shelf);
        }
    }

    ArtistPageResult {
        browse_id: browse_id.to_string(),
        name,
        avatar_url,
        banner_url,
        subscribers,
        monthly_listeners,
        description,
        top_songs,
        shelves,
    }
}

fn find_active_account_header(val: &Value) -> Option<&Value> {
    match val {
        Value::Object(map) => {
            if let Some(h) = map.get("activeAccountHeaderRenderer") {
                return Some(h);
            }
            for v in map.values() {
                if let Some(found) = find_active_account_header(v) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => arr.iter().find_map(find_active_account_header),
        _ => None,
    }
}

fn parse_account_profile(val: &Value) -> Option<AccountProfile> {
    let header = find_active_account_header(val)?;
    let name = header
        .pointer("/accountName/runs/0/text")
        .and_then(|v| v.as_str())?
        .trim()
        .to_string();
    let handle = header
        .pointer("/channelHandle/runs/0/text")
        .or_else(|| header.pointer("/email/runs/0/text"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string());
    let avatar_url = extract_last_thumbnail_url(header.pointer("/accountPhoto/thumbnails"));

    Some(AccountProfile {
        name,
        handle,
        avatar_url,
    })
}

fn extract_last_thumbnail_url(thumbnails: Option<&Value>) -> Option<String> {
    let url = thumbnails?
        .as_array()?
        .last()?
        .get("url")?
        .as_str()?
        .trim();
    if url.is_empty() {
        return None;
    }
    if url.starts_with("//") {
        Some(format!("https:{url}"))
    } else {
        Some(url.to_string())
    }
}

fn collect_search_suggestions(val: &Value, out: &mut SearchSuggestionsResult) {
    match val {
        Value::Object(map) => {
            if let Some(sug) = map.get("searchSuggestionRenderer") {
                if let Some(runs) = sug.pointer("/suggestion/runs").and_then(|v| v.as_array()) {
                    let q: String = runs
                        .iter()
                        .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
                        .collect();
                    let trimmed = q.trim().to_string();
                    if !trimmed.is_empty() && !out.queries.iter().any(|x| x.eq_ignore_ascii_case(&trimmed)) {
                        out.queries.push(trimmed);
                    }
                }
            }
            if let Some(item_renderer) = map.get("musicResponsiveListItemRenderer") {
                if let Some(item) = parse_music_list_item_with_filter(item_renderer, SearchFilter::All) {
                    push_unique_search_item(&mut out.items, item);
                }
            }
            for v in map.values() {
                collect_search_suggestions(v, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_search_suggestions(v, out);
            }
        }
        _ => {}
    }
}

fn collect_mood_genre_sections(val: &Value, out: &mut Vec<MoodGenreSection>) {
    match val {
        Value::Object(map) => {
            if let Some(grid) = map.get("gridRenderer") {
                if let Some(sec) = parse_mood_genre_grid(grid) {
                    if !sec.items.is_empty() {
                        out.push(sec);
                    }
                }
            }
            for v in map.values() {
                collect_mood_genre_sections(v, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_mood_genre_sections(v, out);
            }
        }
        _ => {}
    }
}

fn parse_mood_genre_grid(grid: &Value) -> Option<MoodGenreSection> {
    let title = grid
        .pointer("/header/gridHeaderRenderer/title/runs/0/text")
        .and_then(|v| v.as_str())
        .unwrap_or("Moods & genres")
        .to_string();

    let items_arr = grid.get("items")?.as_array()?;
    let mut items = Vec::new();
    for entry in items_arr {
        if let Some(btn) = entry.get("musicNavigationButtonRenderer") {
            if let Some(tile) = parse_mood_nav_button(btn) {
                items.push(tile);
            }
        }
    }
    Some(MoodGenreSection { title, items })
}

fn parse_mood_nav_button(btn: &Value) -> Option<MoodGenreTile> {
    let title = btn
        .pointer("/buttonText/runs/0/text")
        .and_then(|v| v.as_str())?
        .trim()
        .to_string();

    let browse_id = btn
        .pointer("/clickCommand/browseEndpoint/browseId")
        .and_then(|v| v.as_str())
        .unwrap_or("FEmusic_moods_and_genres_category")
        .to_string();

    let params = btn
        .pointer("/clickCommand/browseEndpoint/params")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let color_int = btn
        .pointer("/solid/leftStripeColor")
        .and_then(|v| v.as_i64().or_else(|| v.as_u64().map(|u| u as i64)))
        .unwrap_or(0xFF4F5D75);
    let rgb = (color_int as u32) & 0x00FF_FFFF;
    let color_hex = format!("#{rgb:06x}");

    Some(MoodGenreTile {
        title,
        color_hex,
        browse_id,
        params,
    })
}

fn collect_playlist_panel_items(val: &Value, out: &mut Vec<SearchTrackResult>) {
    match val {
        Value::Object(map) => {
            if let Some(renderer) = map.get("playlistPanelVideoRenderer") {
                if let Some(track) = parse_playlist_panel_item(renderer) {
                    if !out.iter().any(|t| t.video_id == track.video_id) {
                        out.push(track);
                    }
                }
            }
            for v in map.values() {
                collect_playlist_panel_items(v, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_playlist_panel_items(v, out);
            }
        }
        _ => {}
    }
}

fn parse_playlist_panel_item(renderer: &Value) -> Option<SearchTrackResult> {
    let video_id = renderer
        .get("videoId")
        .or_else(|| renderer.pointer("/navigationEndpoint/watchEndpoint/videoId"))
        .and_then(|v| v.as_str())?
        .to_string();

    let title = renderer
        .pointer("/title/runs/0/text")
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown Title")
        .to_string();

    let artist = renderer
        .pointer("/longBylineText/runs/0/text")
        .or_else(|| renderer.pointer("/shortBylineText/runs/0/text"))
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown Artist")
        .to_string();

    let duration = renderer
        .pointer("/lengthText/runs/0/text")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let thumbnail_url = extract_last_thumbnail_url(renderer.pointer("/thumbnail/thumbnails"));

    Some(SearchTrackResult {
        video_id,
        title,
        artist,
        duration,
        thumbnail_url,
        subtitle: None,
        browse_id: None,
        playlist_id: None,
        kind: Some("song".to_string()),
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

    #[test]
    fn parses_home_carousel_and_playlist_panel_items() {
        let home_sample = json!({
            "musicCarouselShelfRenderer": {
                "header": {
                    "musicCarouselShelfBasicHeaderRenderer": {
                        "title": { "runs": [{ "text": "Quick picks" }] }
                    }
                },
                "contents": [{
                    "musicTwoRowItemRenderer": {
                        "title": { "runs": [{ "text": "Midnight City" }] },
                        "subtitle": { "runs": [{ "text": "Song" }, { "text": " • " }, { "text": "M83" }] },
                        "navigationEndpoint": { "watchEndpoint": { "videoId": "dX3k_QDnzHE" } },
                        "thumbnailRenderer": {
                            "musicThumbnailRenderer": {
                                "thumbnail": { "thumbnails": [{ "url": "https://example.com/art.jpg" }] }
                            }
                        }
                    }
                }]
            }
        });
        let mut shelves = Vec::new();
        collect_shelves(&home_sample, &mut shelves);
        assert_eq!(shelves.len(), 1);
        assert_eq!(shelves[0].title, "Quick picks");
        assert_eq!(shelves[0].items[0].video_id, "dX3k_QDnzHE");
        assert_eq!(shelves[0].items[0].artist, "M83");

        let next_sample = json!({
            "playlistPanelVideoRenderer": {
                "videoId": "abc123",
                "title": { "runs": [{ "text": "Next Track" }] },
                "longBylineText": { "runs": [{ "text": "Artist X" }] },
                "lengthText": { "runs": [{ "text": "3:45" }] },
                "thumbnail": { "thumbnails": [{ "url": "https://example.com/next.jpg" }] }
            }
        });
        let mut queue = Vec::new();
        collect_playlist_panel_items(&next_sample, &mut queue);
        assert_eq!(queue.len(), 1);
        assert_eq!(queue[0].title, "Next Track");
        assert_eq!(queue[0].duration.as_deref(), Some("3:45"));

        let moods_sample = json!({
            "gridRenderer": {
                "header": {
                    "gridHeaderRenderer": {
                        "title": { "runs": [{ "text": "Moods & moments" }] }
                    }
                },
                "items": [{
                    "musicNavigationButtonRenderer": {
                        "buttonText": { "runs": [{ "text": "Chill" }] },
                        "solid": { "leftStripeColor": 4283400081_u64 },
                        "clickCommand": {
                            "browseEndpoint": {
                                "browseId": "FEmusic_moods_and_genres_category",
                                "params": "ggMPOg1uX1JOQWZFeDByc2Jm"
                            }
                        }
                    }
                }]
            }
        });
        let mut mood_sections = Vec::new();
        collect_mood_genre_sections(&moods_sample, &mut mood_sections);
        assert_eq!(mood_sections.len(), 1);
        assert_eq!(mood_sections[0].title, "Moods & moments");
        assert_eq!(mood_sections[0].items[0].title, "Chill");
        assert!(mood_sections[0].items[0].color_hex.starts_with('#'));

        let sug_sample = json!({
            "contents": [{
                "searchSuggestionsSectionRenderer": {
                    "contents": [
                        {
                            "searchSuggestionRenderer": {
                                "suggestion": { "runs": [{ "text": "the jeb", "bold": true }, { "text": "logs" }] }
                            }
                        },
                        {
                            "musicResponsiveListItemRenderer": {
                                "navigationEndpoint": { "browseEndpoint": { "browseId": "UC123456" } },
                                "flexColumns": [
                                    { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "The Jeblogs" }] } } },
                                    { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Artist" }] } } }
                                ]
                            }
                        }
                    ]
                }
            }]
        });
        let mut sug_res = SearchSuggestionsResult::default();
        collect_search_suggestions(&sug_sample, &mut sug_res);
        assert_eq!(sug_res.queries, vec!["the jeblogs"]);
        assert_eq!(sug_res.items.len(), 1);
        assert_eq!(sug_res.items[0].kind.as_deref(), Some("artist"));
    }

    #[tokio::test]
    #[ignore = "hits live YouTube Music InnerTube + EJS QuickJS"]
    async fn live_web_remix_ejs_cipher_resolves_playable_urls() {
        let client = InnerTubeClient::new().expect("client");
        let cfg = client.ensure_web_player_config().await.expect("web_cfg");
        println!("player_url={} sts={} js_len={}", cfg.player_url, cfg.signature_timestamp, cfg.player_js.len());

        let vd = client.fetch_visitor_data().await.expect("vd");
        let res = client
            .fetch_player(
                "7_lZzb13nGw",
                PlayerClientProfile::WebRemix,
                Some(&vd),
                None,
                None,
            )
            .await
            .expect("fetch_player");

        println!(
            "WEB_REMIX status={} resolve_ms={} audio={} direct_audio={}",
            res.playability_status,
            res.resolve_ms,
            res.audio_formats.len(),
            res.audio_formats.iter().filter(|f| f.direct_url.is_some()).count()
        );
        assert_eq!(res.playability_status, "OK");
        assert!(
            res.audio_formats.iter().any(|f| f.direct_url.is_some()),
            "expected EJS to deobfuscate at least one direct URL"
        );
    }
}
