import { invoke } from "@tauri-apps/api/core";

export interface EngineStatus {
  appName: string;
  version: string;
  runtime: string;
  uiFramework: string;
  videoBackend: string;
  proxyBaseUrl: string;
  botguardBridgeUrl: string;
  activeStreams: number;
  audio: AudioPipelineState;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  isDefault: boolean;
  supportsExclusive: boolean;
}

export interface TrackProbeResult {
  source: string;
  codec: string;
  sampleRate: number | null;
  channels: number | null;
  bitsPerSample: number | null;
  durationMs: number | null;
}

export type AudioOutputMode = "shared" | "exclusive";

export type AudioPlaybackState =
  | "Idle"
  | "Buffering"
  | "Playing"
  | "Paused"
  | "Stopped"
  | "Error";

export interface AudioPipelineState {
  state: AudioPlaybackState;
  sourceLabel: string | null;
  codec: string | null;
  inputSampleRate: number | null;
  deviceSampleRate: number | null;
  channels: number | null;
  positionMs: number;
  durationMs: number | null;
  outputMode: AudioOutputMode;
  deviceName: string | null;
  volume: number;
  bitPerfectActive: boolean;
  lastError: string | null;
}

export interface DspSettings {
  volume: number;
  bitPerfect: boolean;
  eqEnabled: boolean;
  eqGainsDb: number[];
  spatialEnabled: boolean;
  spatialWidth: number;
  loudnessEnabled: boolean;
  loudnessTargetLufs: number;
}

export interface StreamCandidateInput {
  url: string;
  headers: Record<string, string>;
}

export interface SearchTrackResult {
  videoId: string;
  title: string;
  artist: string;
  duration: string | null;
  thumbnailUrl: string | null;
}

export interface HomeShelf {
  title: string;
  items: SearchTrackResult[];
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
  | "AUTO"
  | "VISIONOS"
  | "WEB_REMIX"
  | "ANDROID_VR"
  | "IOS";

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
  playerPoToken: string;
  streamPoToken: string;
  mintedAtMs: number;
}

export interface YtResolvedPlayback {
  player: PlayerResolveResult;
  poToken: PoTokenPair | null;
  proxiedAudioUrl: string | null;
  proxiedVideoUrl: string | null;
  selectedAudioItag: number | null;
  selectedVideoItag: number | null;
  directAudioStreamUrl: string | null;
  audioStarted: boolean;
  audioStartError: string | null;
}

export interface YtSessionStatus {
  signedIn: boolean;
  hasSapisid: boolean;
}

export const getEngineStatus = () => invoke<EngineStatus>("get_engine_status");
export const listAudioDevices = () => invoke<AudioDeviceInfo[]>("list_audio_devices");
export const probeLocalAudio = (path: string) =>
  invoke<TrackProbeResult>("probe_local_audio", { path });

export const audioPlayUrl = (
  url: string,
  headers: Record<string, string>,
  label?: string,
  loudnessDb?: number | null,
  fallbackCandidates?: StreamCandidateInput[],
  durationMsHint?: number | null
) =>
  invoke<AudioPipelineState>("audio_play_url", {
    url,
    headers,
    label: label ?? null,
    loudnessDb: loudnessDb ?? null,
    fallbackCandidates: fallbackCandidates ?? [],
    durationMsHint: durationMsHint ?? null,
  });

export const audioPlayFile = (path: string) =>
  invoke<AudioPipelineState>("audio_play_file", { path });

export const audioPause = () => invoke<AudioPipelineState>("audio_pause");
export const audioResume = () => invoke<AudioPipelineState>("audio_resume");
export const audioStop = () => invoke<AudioPipelineState>("audio_stop");
export const audioSeekMs = (positionMs: number) =>
  invoke<AudioPipelineState>("audio_seek_ms", { positionMs });

export const audioSetOutputConfig = (
  mode: AudioOutputMode,
  deviceName?: string | null
) =>
  invoke<AudioPipelineState>("audio_set_output_config", {
    mode,
    deviceName: deviceName ?? null,
  });

export const audioGetDsp = () => invoke<DspSettings>("audio_get_dsp");
export const audioUpdateDsp = (settings: DspSettings) =>
  invoke<DspSettings>("audio_update_dsp", { settings });
export const audioGetState = () => invoke<AudioPipelineState>("audio_get_state");

export const ytSessionStatus = () => invoke<YtSessionStatus>("yt_session_status");
export const ytOpenSignin = () => invoke<void>("yt_open_signin");
export const ytCompleteSignin = () => invoke<YtSessionStatus>("yt_complete_signin");
export const ytSignout = () => invoke<YtSessionStatus>("yt_signout");

export const ytSearchSongs = (query: string) =>
  invoke<SearchTrackResult[]>("yt_search_songs", { query });

export const ytGetHomeShelves = (browseId?: string) =>
  invoke<HomeShelf[]>("yt_get_home_shelves", { browseId: browseId ?? null });

export const ytGetUpNext = (videoId: string) =>
  invoke<SearchTrackResult[]>("yt_get_up_next", { videoId });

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
