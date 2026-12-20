use bitchord_audio::{
    list_output_devices, probe_audio_file, AudioDeviceInfo, AudioEngine, AudioPipelineState,
    DspSettings, PlayRequest, PlayTarget,
};
use bitchord_core::{
    AudioOutputMode, EngineStatus, ProxyStreamSpec, StreamProxy, TrackProbeResult,
};
use bitchord_innertube::{
    client::extract_sapisid, fetch_lrclib_lyrics, AccountProfile, ArtistPageResult,
    BotGuardBridge, HomeShelf, InnerTubeClient, LyricsResult, MoodGenreSection,
    PlayerClientProfile, PlayerResolveResult, PoTokenPair, SearchFilter, SearchSuggestionsResult,
    SearchTrackResult,
};
use serde::Serialize;
use std::{path::PathBuf, sync::Arc, time::Duration};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::{Mutex, RwLock};
use tracing::info;

const YT_SIGNIN_URL: &str = "https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&passive=true&continue=https%3A%2F%2Fmusic.youtube.com%2F";

struct AppState {
    stream_proxy: Arc<StreamProxy>,
    audio_engine: Arc<AudioEngine>,
    innertube: Arc<InnerTubeClient>,
    botguard: Arc<BotGuardBridge>,
    visitor_data: Arc<RwLock<Option<String>>>,
    youtube_cookie: Arc<RwLock<Option<String>>>,
    account_profile: Arc<RwLock<Option<AccountProfile>>>,
    botguard_lock: Arc<Mutex<()>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct YtResolvedPlayback {
    player: PlayerResolveResult,
    po_token: Option<PoTokenPair>,
    proxied_audio_url: Option<String>,
    proxied_video_url: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct YtSessionStatus {
    signed_in: bool,
    has_sapisid: bool,
    account_name: Option<String>,
    avatar_url: Option<String>,
}

#[tauri::command]
fn get_engine_status(state: State<'_, AppState>) -> EngineStatus {
    EngineStatus {
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
        ui_stack: "Tauri v2 + SolidJS (WebView2)".to_string(),
        video_backend: "WebView2 HW <video> + Rust StreamProxy".to_string(),
        stream_proxy_url: state.stream_proxy.base_url(),
    }
}

#[tauri::command]
fn list_audio_devices() -> Result<Vec<AudioDeviceInfo>, String> {
    list_output_devices().map_err(|e| e.to_string())
}

#[tauri::command]
async fn register_video_stream(
    state: State<'_, AppState>,
    url: String,
    content_type: Option<String>,
) -> Result<String, String> {
    let ticket_url = state
        .stream_proxy
        .register(ProxyStreamSpec {
            url,
            headers: Default::default(),
            content_type,
        })
        .await;
    Ok(ticket_url)
}

#[tauri::command]
fn probe_local_audio(path: String) -> Result<TrackProbeResult, String> {
    probe_audio_file(&PathBuf::from(path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn audio_play_url(
    state: State<'_, AppState>,
    url: String,
    title: Option<String>,
    artist: Option<String>,
    loudness_db: Option<f32>,
    duration_hint_ms: Option<u64>,
) {
    state.audio_engine.play(PlayRequest {
        target: PlayTarget::Url { url },
        title,
        artist,
        loudness_db,
        duration_hint_ms,
    });
}

#[tauri::command]
fn audio_play_file(
    state: State<'_, AppState>,
    path: String,
    title: Option<String>,
    artist: Option<String>,
) {
    state.audio_engine.play(PlayRequest {
        target: PlayTarget::File { path },
        title,
        artist,
        loudness_db: None,
        duration_hint_ms: None,
    });
}

#[tauri::command]
fn audio_pause(state: State<'_, AppState>) {
    state.audio_engine.pause();
}

#[tauri::command]
fn audio_resume(state: State<'_, AppState>) {
    state.audio_engine.resume();
}

#[tauri::command]
fn audio_stop(state: State<'_, AppState>) {
    state.audio_engine.stop();
}

#[tauri::command]
fn audio_seek_ms(state: State<'_, AppState>, ms: u64) {
    state.audio_engine.seek_ms(ms);
}

#[tauri::command]
fn audio_set_output_config(
    state: State<'_, AppState>,
    device_name: Option<String>,
    mode: AudioOutputMode,
) {
    state.audio_engine.set_output_config(device_name, mode);
}

#[tauri::command]
fn audio_get_dsp(state: State<'_, AppState>) -> DspSettings {
    state.audio_engine.get_dsp()
}

#[tauri::command]
fn audio_update_dsp(state: State<'_, AppState>, settings: DspSettings) {
    state.audio_engine.update_dsp(settings);
}

#[tauri::command]
fn audio_get_state(state: State<'_, AppState>) -> AudioPipelineState {
    state.audio_engine.get_pipeline_state()
}

async fn ensure_visitor_data(state: &AppState, refresh: bool) -> Result<String, String> {
    if !refresh {
        if let Some(existing) = state.visitor_data.read().await.clone() {
            return Ok(existing);
        }
    }
    let vd = state
        .innertube
        .fetch_visitor_data()
        .await
        .map_err(|e| e.to_string())?;
    *state.visitor_data.write().await = Some(vd.clone());
    Ok(vd)
}

async fn ensure_botguard_ready(app: &AppHandle, state: &AppState) -> Result<(), String> {
    if state.botguard.is_ready_and_valid().await && app.get_webview_window("botguard").is_some() {
        return Ok(());
    }

    if let Some(old) = app.get_webview_window("botguard") {
        let _ = old.close();
    }

    let ready_rx = state.botguard.prepare_wait_ready().await;
    let url = state
        .botguard
        .page_url()
        .parse()
        .map_err(|e| format!("invalid BotGuard bridge URL: {e}"))?;

    WebviewWindowBuilder::new(app, "botguard", WebviewUrl::External(url))
        .title("BitChord BotGuard")
        .visible(false)
        .skip_taskbar(true)
        .inner_size(320.0, 240.0)
        .build()
        .map_err(|e| format!("failed to create hidden BotGuard WebView2 window: {e}"))?;

    let ready_res = tokio::time::timeout(Duration::from_secs(20), ready_rx)
        .await
        .map_err(|_| "BotGuard WebView2 initialization timed out (20s)".to_string())?
        .map_err(|_| "BotGuard readiness channel closed unexpectedly".to_string())?;

    ready_res.map_err(|err| format!("BotGuard JS initialization failed: {err}"))
}

async fn mint_token_in_webview(
    app: &AppHandle,
    state: &AppState,
    identifier: &str,
) -> Result<String, String> {
    let window = app
        .get_webview_window("botguard")
        .ok_or_else(|| "BotGuard WebView2 window missing".to_string())?;

    let (req_id, rx) = state.botguard.begin_mint().await;
    let encoded_id = serde_json::to_string(identifier).map_err(|e| e.to_string())?;
    let script = format!("window.mintForRust({req_id}, {encoded_id});");

    if let Err(err) = window.eval(&script) {
        state.botguard.cancel_mint(req_id).await;
        return Err(format!("BotGuard eval failed: {err}"));
    }

    let result = tokio::time::timeout(Duration::from_secs(10), rx)
        .await
        .map_err(|_| "BotGuard PoToken mint timed out (10s)".to_string())?
        .map_err(|_| "BotGuard token channel closed".to_string())?;

    result
}

async fn mint_po_token_pair(
    app: &AppHandle,
    state: &AppState,
    video_id: &str,
) -> Result<PoTokenPair, String> {
    let _guard = state.botguard_lock.lock().await;
    let start = std::time::Instant::now();
    let visitor_data = ensure_visitor_data(state, false).await?;

    if let Err(err) = ensure_botguard_ready(app, state).await {
        state.botguard.reset().await;
        return Err(err);
    }

    let player_request_po_token = match mint_token_in_webview(app, state, &visitor_data).await {
        Ok(tok) => tok,
        Err(_) => {
            state.botguard.reset().await;
            ensure_botguard_ready(app, state).await?;
            mint_token_in_webview(app, state, &visitor_data).await?
        }
    };

    let streaming_data_po_token = mint_token_in_webview(app, state, video_id).await?;

    Ok(PoTokenPair {
        visitor_data,
        video_id: video_id.to_string(),
        player_request_po_token,
        streaming_data_po_token,
        mint_duration_ms: start.elapsed().as_millis() as u64,
    })
}

#[tauri::command]
async fn yt_session_status(state: State<'_, AppState>) -> Result<YtSessionStatus, String> {
    let cookie = state.youtube_cookie.read().await;
    let profile = state.account_profile.read().await;
    Ok(YtSessionStatus {
        signed_in: cookie.is_some(),
        has_sapisid: cookie.as_deref().and_then(extract_sapisid).is_some(),
        account_name: profile.as_ref().map(|p| p.name.clone()),
        avatar_url: profile.as_ref().and_then(|p| p.avatar_url.clone()),
    })
}

#[tauri::command]
async fn yt_open_signin(app: AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("yt-signin") {
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = YT_SIGNIN_URL
        .parse()
        .map_err(|e| format!("invalid YouTube sign-in URL: {e}"))?;

    WebviewWindowBuilder::new(&app, "yt-signin", WebviewUrl::External(url))
        .title("Sign in to YouTube Music — FungChord")
        .inner_size(520.0, 720.0)
        .center()
        .build()
        .map_err(|e| format!("failed to open YouTube sign-in window: {e}"))?;

    Ok(())
}

#[tauri::command]
async fn yt_complete_signin(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<YtSessionStatus, String> {
    let window = app
        .get_webview_window("yt-signin")
        .ok_or_else(|| "Jendela login belum terbuka. Klik 'Sign in YouTube' dulu.".to_string())?;

    let target_url: tauri::Url = "https://music.youtube.com/"
        .parse()
        .map_err(|e| format!("invalid URL: {e}"))?;

    let cookies = window
        .cookies_for_url(target_url)
        .map_err(|e| format!("gagal membaca cookie WebView2: {e}"))?;

    let cookie_header = cookies
        .into_iter()
        .map(|c| format!("{}={}", c.name(), c.value()))
        .collect::<Vec<_>>()
        .join("; ");

    if extract_sapisid(&cookie_header).is_none() {
        return Err("Belum terdeteksi login Google/YouTube Music (cookie SAPISID belum ada). Selesaikan login di jendela terlebih dahulu.".to_string());
    }

    *state.youtube_cookie.write().await = Some(cookie_header.clone());
    // Refresh visitorData cleanly after sign-in.
    *state.visitor_data.write().await = None;
    let _ = window.close();

    let vd = ensure_visitor_data(&state, false).await.ok();
    let profile = state
        .innertube
        .fetch_account_profile(vd.as_deref(), &cookie_header)
        .await
        .ok()
        .flatten();
    *state.account_profile.write().await = profile.clone();

    Ok(YtSessionStatus {
        signed_in: true,
        has_sapisid: true,
        account_name: profile.as_ref().map(|p| p.name.clone()),
        avatar_url: profile.and_then(|p| p.avatar_url),
    })
}

#[tauri::command]
async fn yt_signout(state: State<'_, AppState>) -> Result<YtSessionStatus, String> {
    *state.youtube_cookie.write().await = None;
    *state.visitor_data.write().await = None;
    *state.account_profile.write().await = None;
    Ok(YtSessionStatus {
        signed_in: false,
        has_sapisid: false,
        account_name: None,
        avatar_url: None,
    })
}

#[tauri::command]
async fn yt_search_songs(
    state: State<'_, AppState>,
    query: String,
    filter: Option<SearchFilter>,
) -> Result<Vec<SearchTrackResult>, String> {
    let vd = ensure_visitor_data(&state, false).await.ok();
    let cookie = state.youtube_cookie.read().await.clone();
    state
        .innertube
        .search_filtered(
            &query,
            filter.unwrap_or(SearchFilter::All),
            vd.as_deref(),
            cookie.as_deref(),
        )
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn yt_get_search_suggestions(
    state: State<'_, AppState>,
    input: String,
) -> Result<SearchSuggestionsResult, String> {
    let vd = ensure_visitor_data(&state, false).await.ok();
    let cookie = state.youtube_cookie.read().await.clone();
    state
        .innertube
        .get_search_suggestions(&input, vd.as_deref(), cookie.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn yt_get_home_shelves(
    state: State<'_, AppState>,
    browse_id: Option<String>,
) -> Result<Vec<HomeShelf>, String> {
    let target = browse_id.as_deref().unwrap_or("FEmusic_home");
    let vd = ensure_visitor_data(&state, false).await.ok();
    let cookie = state.youtube_cookie.read().await.clone();
    state
        .innertube
        .browse_shelves(target, vd.as_deref(), cookie.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn yt_get_up_next(
    state: State<'_, AppState>,
    video_id: String,
) -> Result<Vec<SearchTrackResult>, String> {
    let vd = ensure_visitor_data(&state, false).await.ok();
    let cookie = state.youtube_cookie.read().await.clone();
    state
        .innertube
        .fetch_up_next(&video_id, vd.as_deref(), cookie.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn yt_get_artist_page(
    state: State<'_, AppState>,
    browse_id: String,
) -> Result<ArtistPageResult, String> {
    let vd = ensure_visitor_data(&state, false).await.ok();
    let cookie = state.youtube_cookie.read().await.clone();
    state
        .innertube
        .fetch_artist_page(&browse_id, vd.as_deref(), cookie.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn fetch_artwork_data_url(
    state: State<'_, AppState>,
    url: String,
) -> Result<String, String> {
    state.innertube.fetch_image_data_url(&url).await
}

#[tauri::command]
async fn yt_get_moods_and_genres(
    state: State<'_, AppState>,
) -> Result<Vec<MoodGenreSection>, String> {
    let vd = ensure_visitor_data(&state, false).await.ok();
    let cookie = state.youtube_cookie.read().await.clone();
    state
        .innertube
        .fetch_moods_and_genres(vd.as_deref(), cookie.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn yt_browse_category_tracks(
    state: State<'_, AppState>,
    browse_id: String,
    params: Option<String>,
    fallback_query: Option<String>,
) -> Result<Vec<SearchTrackResult>, String> {
    let vd = ensure_visitor_data(&state, false).await.ok();
    let cookie = state.youtube_cookie.read().await.clone();
    state
        .innertube
        .browse_category_tracks(
            &browse_id,
            params.as_deref(),
            fallback_query.as_deref(),
            vd.as_deref(),
            cookie.as_deref(),
        )
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lyrics_get(
    state: State<'_, AppState>,
    title: String,
    artist: String,
    duration_ms: Option<u64>,
) -> Result<LyricsResult, String> {
    fetch_lrclib_lyrics(state.innertube.http_client(), &title, &artist, duration_ms)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_window_theme(app: AppHandle, dark: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    if let Some(window) = app.get_webview_window("main") {
        let _ = window_vibrancy::clear_mica(&window);
        let _ = window_vibrancy::apply_mica(&window, Some(dark));
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (app, dark);
    Ok(())
}

#[tauri::command]
async fn yt_mint_potoken(
    app: AppHandle,
    state: State<'_, AppState>,
    video_id: String,
) -> Result<PoTokenPair, String> {
    mint_po_token_pair(&app, &state, &video_id).await
}

fn append_pot_param(raw_url: &str, pot: Option<&str>) -> String {
    let Some(token) = pot else {
        return raw_url.to_string();
    };
    if raw_url.contains("pot=") {
        return raw_url.to_string();
    }
    let sep = if raw_url.contains('?') { '&' } else { '?' };
    format!("{raw_url}{sep}pot={token}")
}

#[tauri::command]
async fn yt_resolve_and_proxy(
    app: AppHandle,
    state: State<'_, AppState>,
    video_id: String,
    client_profile: PlayerClientProfile,
    use_potoken: bool,
) -> Result<YtResolvedPlayback, String> {
    let visitor_data = ensure_visitor_data(&state, false).await?;
    let cookie = state.youtube_cookie.read().await.clone();

    // Smart Auto selection:
    // - If signed in, prefer WEB_REMIX (authenticated + EJS + PoToken).
    // - If guest, try VISIONOS fast-path first, then fall back to WEB_REMIX + EJS + PoToken.
    let mut active_profile = if client_profile == PlayerClientProfile::Auto {
        if cookie.is_some() {
            PlayerClientProfile::WebRemix
        } else {
            PlayerClientProfile::VisionOs
        }
    } else {
        client_profile
    };

    let mut po_token = if active_profile == PlayerClientProfile::WebRemix || use_potoken {
        Some(mint_po_token_pair(&app, &state, &video_id).await?)
    } else {
        None
    };

    let mut player = state
        .innertube
        .fetch_player(
            &video_id,
            active_profile,
            Some(&visitor_data),
            None,
            cookie.as_deref(),
        )
        .await
        .map_err(|e| e.to_string())?;

    if player.playability_status != "OK" {
        if let Ok(fresh_vd) = ensure_visitor_data(&state, true).await {
            if let Ok(retried) = state
                .innertube
                .fetch_player(
                    &video_id,
                    active_profile,
                    Some(&fresh_vd),
                    None,
                    cookie.as_deref(),
                )
                .await
            {
                player = retried;
            }
        }
    }

    // Fallback from VISIONOS -> WEB_REMIX + EJS + PoToken in Auto mode if VISIONOS failed.
    if client_profile == PlayerClientProfile::Auto
        && active_profile == PlayerClientProfile::VisionOs
        && (player.playability_status != "OK"
            || !player.audio_formats.iter().any(|f| f.direct_url.is_some()))
    {
        active_profile = PlayerClientProfile::WebRemix;
        if po_token.is_none() {
            po_token = Some(mint_po_token_pair(&app, &state, &video_id).await?);
        }
        let vd_now = ensure_visitor_data(&state, false).await?;
        player = state
            .innertube
            .fetch_player(
                &video_id,
                PlayerClientProfile::WebRemix,
                Some(&vd_now),
                None,
                cookie.as_deref(),
            )
            .await
            .map_err(|e| e.to_string())?;
    }

    let pot_query = if active_profile == PlayerClientProfile::WebRemix {
        po_token
            .as_ref()
            .map(|p| p.streaming_data_po_token.as_str())
    } else {
        None
    };

    let best_audio = player
        .audio_formats
        .iter()
        .find(|f| f.direct_url.is_some() && f.mime_type.contains("audio/mp4"))
        .or_else(|| player.audio_formats.iter().find(|f| f.direct_url.is_some()));

    let proxied_audio_url = match best_audio.and_then(|f| f.direct_url.as_ref()) {
        Some(raw) => {
            let content_type = best_audio
                .map(|f| f.mime_type.split(';').next().unwrap_or("audio/mp4").to_string());
            Some(
                state
                    .stream_proxy
                    .register(ProxyStreamSpec {
                        url: append_pot_param(raw, pot_query),
                        headers: player.media_headers.clone(),
                        content_type,
                    })
                    .await,
            )
        }
        None => None,
    };

    let best_video = player
        .video_formats
        .iter()
        .find(|f| {
            f.direct_url.is_some()
                && f.mime_type.contains("video/mp4")
                && f.mime_type.contains("avc1")
                && f.height.unwrap_or(0) <= 1080
        })
        .or_else(|| {
            player.video_formats.iter().find(|f| {
                f.direct_url.is_some()
                    && f.mime_type.contains("video/mp4")
                    && f.height.unwrap_or(0) <= 1080
            })
        })
        .or_else(|| player.video_formats.iter().find(|f| f.direct_url.is_some()));

    let proxied_video_url = match best_video.and_then(|f| f.direct_url.as_ref()) {
        Some(raw) => {
            let content_type = best_video
                .map(|f| f.mime_type.split(';').next().unwrap_or("video/mp4").to_string());
            Some(
                state
                    .stream_proxy
                    .register(ProxyStreamSpec {
                        url: append_pot_param(raw, pot_query),
                        headers: player.media_headers.clone(),
                        content_type,
                    })
                    .await,
            )
        }
        None => None,
    };

    Ok(YtResolvedPlayback {
        player,
        po_token,
        proxied_audio_url,
        proxied_video_url,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "bitchord=info,warn".into()),
        )
        .try_init();

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("failed to build Tokio runtime");

    let stream_proxy = runtime
        .block_on(StreamProxy::start())
        .expect("failed to start BitChord local stream proxy");

    let botguard = runtime
        .block_on(BotGuardBridge::start())
        .expect("failed to start BotGuard local bridge");

    let innertube = InnerTubeClient::new().expect("failed to build InnerTube HTTP client");

    let audio_engine = Arc::new(AudioEngine::new(runtime.handle().clone()));

    let app_state = AppState {
        stream_proxy: Arc::new(stream_proxy),
        audio_engine,
        innertube: Arc::new(innertube),
        botguard: Arc::new(botguard),
        visitor_data: Arc::new(RwLock::new(None)),
        youtube_cookie: Arc::new(RwLock::new(None)),
        account_profile: Arc::new(RwLock::new(None)),
        botguard_lock: Arc::new(Mutex::new(())),
    };

    tauri::Builder::default()
        .manage(app_state)
        .setup(move |app| {
            // Keep Tokio runtime alive for the lifetime of the Tauri application.
            app.manage(runtime);

            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("main") {
                if let Err(err) = window_vibrancy::apply_mica(&window, Some(true)) {
                    info!("Mica backdrop unavailable on this Windows build: {err}");
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_engine_status,
            list_audio_devices,
            register_video_stream,
            probe_local_audio,
            audio_play_url,
            audio_play_file,
            audio_pause,
            audio_resume,
            audio_stop,
            audio_seek_ms,
            audio_set_output_config,
            audio_get_dsp,
            audio_update_dsp,
            audio_get_state,
            yt_session_status,
            yt_open_signin,
            yt_complete_signin,
            yt_signout,
            yt_search_songs,
            yt_get_search_suggestions,
            yt_get_home_shelves,
            yt_get_up_next,
            yt_get_artist_page,
            fetch_artwork_data_url,
            yt_get_moods_and_genres,
            yt_browse_category_tracks,
            yt_mint_potoken,
            yt_resolve_and_proxy,
            lyrics_get,
            set_window_theme,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FungChord Desktop");
}
