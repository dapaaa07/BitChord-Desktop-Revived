import { invoke } from "@tauri-apps/api/core";

export interface EngineStatus {
  version: string;
  platform: string;
  uiStack: string;
  videoBackend: string;
  streamProxyUrl: string;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  isDefault: boolean;
  defaultSampleRateHz: number | null;
  defaultChannels: number | null;
  supportedModes: AudioOutputMode[];
}

export interface TrackProbeResult {
  codec: string;
  sampleRateHz: number | null;
  channels: number | null;
  bitsPerSample: number | null;
  durationSecs: number | null;
  isLossless: boolean;
}

export type AudioOutputMode = "shared" | "wasapi_exclusive" | "asio";

export interface AudioPipelineState {
  isPlaying: boolean;
  isPaused: boolean;
  isBuffering: boolean;
  title: string | null;
  artist: string | null;
  positionMs: number;
  durationMs: number | null;
  sourceCodec: string | null;
  sourceSampleRateHz: number | null;
  sourceChannels: number | null;
  sourceBitsPerSample: number | null;
  sourceIsLossless: boolean | null;
  outputSampleRateHz: number | null;
  outputBitsPerSample: number | null;
  outputIsFloat: boolean | null;
  deviceName: string | null;
  requestedMode: AudioOutputMode;
  effectiveMode: AudioOutputMode;
  bitPerfectRequested: boolean;
  bitPerfectActive: boolean;
  dspBypass: boolean;
  resampling: boolean;
  loudnessGainDb: number;
  fallbackReason: string | null;
  lastError: string | null;
}

export interface DspSettings {
  volume: number;
  muted: boolean;
  bitPerfect: boolean;
  eqEnabled: boolean;
  preampDb: number;
  bandGainsDb: number[];
  spatialEnabled: boolean;
  loudnessNormEnabled: boolean;
  targetLufs: number;
}

export type SearchFilter =
  | "all"
  | "songs"
  | "videos"
  | "albums"
  | "artists"
  | "playlists";

export interface SearchTrackResult {
  videoId: string;
  title: string;
  artist: string;
  duration: string | null;
  thumbnailUrl: string | null;
  subtitle?: string | null;
  browseId?: string | null;
  playlistId?: string | null;
  kind?: string | null;
}

export interface HomeShelf {
  title: string;
  items: SearchTrackResult[];
}

export interface MoodGenreTile {
  title: string;
  colorHex: string;
  browseId: string;
  params: string | null;
}

export interface MoodGenreSection {
  title: string;
  items: MoodGenreTile[];
}

export interface SearchSuggestionsResult {
  queries: string[];
  items: SearchTrackResult[];
}

export interface ArtistPageResult {
  browseId: string;
  name: string;
  avatarUrl: string | null;
  bannerUrl?: string | null;
  subscribers: string | null;
  monthlyListeners: string | null;
  description: string | null;
  topSongs: SearchTrackResult[];
  shelves: HomeShelf[];
}

export interface LyricLine {
  timeMs: number;
  text: string;
}

export interface LyricsResult {
  found: boolean;
  source: string;
  trackName: string;
  artistName: string;
  instrumental: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  lines: LyricLine[];
}

export type PlayerClientProfile =
  | "auto"
  | "vision_os"
  | "web_remix"
  | "android_vr"
  | "ios";

export interface StreamFormatInfo {
  itag: number;
  mimeType: string;
  bitrate: number | null;
  audioSampleRate: string | null;
  audioChannels: number | null;
  width: number | null;
  height: number | null;
  contentLength: string | null;
  loudnessDb: number | null;
  directUrl: string | null;
  hasSignatureCipher: boolean;
  isAudio: boolean;
}

export interface PlayerResolveResult {
  videoId: string;
  clientUsed: string;
  playabilityStatus: string;
  playabilityReason: string | null;
  title: string | null;
  author: string | null;
  lengthSeconds: string | null;
  audioFormats: StreamFormatInfo[];
  videoFormats: StreamFormatInfo[];
  mediaHeaders: Record<string, string>;
  resolveMs: number;
}

export interface PoTokenPair {
  visitorData: string;
  videoId: string;
  playerRequestPoToken: string;
  streamingDataPoToken: string;
  mintDurationMs: number;
}

export interface YtResolvedPlayback {
  player: PlayerResolveResult;
  poToken: PoTokenPair | null;
  proxiedAudioUrl: string | null;
  proxiedVideoUrl: string | null;
}

export interface YtSessionStatus {
  signedIn: boolean;
  hasSapisid: boolean;
  accountName: string | null;
  avatarUrl: string | null;
}

export const getEngineStatus = () => invoke<EngineStatus>("get_engine_status");
export const listAudioDevices = () => invoke<AudioDeviceInfo[]>("list_audio_devices");
export const probeLocalAudio = (path: string) =>
  invoke<TrackProbeResult>("probe_local_audio", { path });

export const audioGetState = () => invoke<AudioPipelineState>("audio_get_state");

export async function audioPlayUrl(
  url: string,
  title?: string | null,
  artist?: string | null,
  loudnessDb?: number | null,
  durationHintMs?: number | null
): Promise<AudioPipelineState> {
  await invoke<void>("audio_play_url", {
    url,
    title: title ?? null,
    artist: artist ?? null,
    loudnessDb: loudnessDb ?? null,
    durationHintMs: durationHintMs ?? null,
  });
  return audioGetState();
}

export async function audioPlayFile(
  path: string,
  title?: string | null,
  artist?: string | null
): Promise<AudioPipelineState> {
  await invoke<void>("audio_play_file", {
    path,
    title: title ?? null,
    artist: artist ?? null,
  });
  return audioGetState();
}

export async function audioPause(): Promise<AudioPipelineState> {
  await invoke<void>("audio_pause");
  return audioGetState();
}

export async function audioResume(): Promise<AudioPipelineState> {
  await invoke<void>("audio_resume");
  return audioGetState();
}

export async function audioStop(): Promise<AudioPipelineState> {
  await invoke<void>("audio_stop");
  return audioGetState();
}

export async function audioSeekMs(ms: number): Promise<AudioPipelineState> {
  await invoke<void>("audio_seek_ms", { ms: Math.max(0, Math.round(ms)) });
  return audioGetState();
}

export async function audioSetOutputConfig(
  mode: AudioOutputMode,
  deviceName?: string | null
): Promise<AudioPipelineState> {
  await invoke<void>("audio_set_output_config", {
    deviceName: deviceName ?? null,
    mode,
  });
  return audioGetState();
}

export const audioGetDsp = () => invoke<DspSettings>("audio_get_dsp");

export async function audioUpdateDsp(settings: DspSettings): Promise<DspSettings> {
  await invoke<void>("audio_update_dsp", { settings });
  return audioGetDsp();
}

export const ytSessionStatus = () => invoke<YtSessionStatus>("yt_session_status");
export const ytOpenSignin = () => invoke<void>("yt_open_signin");
export const ytCompleteSignin = () => invoke<YtSessionStatus>("yt_complete_signin");
export const ytSignout = () => invoke<YtSessionStatus>("yt_signout");

export const ytSearchSongs = (query: string, filter: SearchFilter = "all") =>
  invoke<SearchTrackResult[]>("yt_search_songs", { query, filter });

export const ytGetSearchSuggestions = (input: string) =>
  invoke<SearchSuggestionsResult>("yt_get_search_suggestions", { input });

export const ytGetHomeShelves = (browseId?: string) =>
  invoke<HomeShelf[]>("yt_get_home_shelves", { browseId: browseId ?? null });

export const ytGetUpNext = (videoId: string) =>
  invoke<SearchTrackResult[]>("yt_get_up_next", { videoId });

export const ytGetArtistPage = (browseId: string) =>
  invoke<ArtistPageResult>("yt_get_artist_page", { browseId });

export const fetchArtworkDataUrl = (url: string) =>
  invoke<string>("fetch_artwork_data_url", { url });

export const ytGetMoodsAndGenres = () =>
  invoke<MoodGenreSection[]>("yt_get_moods_and_genres");

export const ytBrowseCategoryTracks = (
  browseId: string,
  params?: string | null,
  fallbackQuery?: string | null
) =>
  invoke<SearchTrackResult[]>("yt_browse_category_tracks", {
    browseId,
    params: params ?? null,
    fallbackQuery: fallbackQuery ?? null,
  });

export const ytMintPoToken = (videoId: string) =>
  invoke<PoTokenPair>("yt_mint_potoken", { videoId });

export const ytResolveAndProxy = (
  videoId: string,
  clientProfile: PlayerClientProfile,
  usePotoken: boolean
) =>
  invoke<YtResolvedPlayback>("yt_resolve_and_proxy", {
    videoId,
    clientProfile,
    usePotoken,
  });

export const lyricsGet = (
  title: string,
  artist: string,
  durationMs?: number | null
) =>
  invoke<LyricsResult>("lyrics_get", {
    title,
    artist,
    durationMs: durationMs ?? null,
  });

export const setWindowTheme = (dark: boolean) =>
  invoke<void>("set_window_theme", { dark });
