import { invoke } from "@tauri-apps/api/core";

export type AudioOutputMode = "shared" | "wasapi_exclusive" | "asio";
export type PlayerClientProfile = "auto" | "vision_os" | "web_remix" | "android_vr" | "ios";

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

export interface SearchTrackResult {
  videoId: string;
  title: string;
  artist: string;
  duration: string | null;
  thumbnailUrl: string | null;
}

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
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getEngineStatus(): Promise<EngineStatus> {
  return invoke<EngineStatus>("get_engine_status");
}

export async function listAudioDevices(): Promise<AudioDeviceInfo[]> {
  return invoke<AudioDeviceInfo[]>("list_audio_devices");
}

export async function registerVideoStream(
  url: string,
  contentType?: string,
): Promise<string> {
  return invoke<string>("register_video_stream", { url, contentType });
}

export async function probeLocalAudio(path: string): Promise<TrackProbeResult> {
  return invoke<TrackProbeResult>("probe_local_audio", { path });
}

export async function audioPlayUrl(
  url: string,
  title?: string | null,
  artist?: string | null,
  loudnessDb?: number | null,
  durationHintMs?: number | null,
): Promise<void> {
  return invoke<void>("audio_play_url", {
    url,
    title,
    artist,
    loudnessDb,
    durationHintMs,
  });
}

export async function audioPlayFile(
  path: string,
  title?: string | null,
  artist?: string | null,
): Promise<void> {
  return invoke<void>("audio_play_file", { path, title, artist });
}

export async function audioPause(): Promise<void> {
  return invoke<void>("audio_pause");
}

export async function audioResume(): Promise<void> {
  return invoke<void>("audio_resume");
}

export async function audioStop(): Promise<void> {
  return invoke<void>("audio_stop");
}

export async function audioSeekMs(ms: number): Promise<void> {
  return invoke<void>("audio_seek_ms", { ms });
}

export async function audioSetOutputConfig(
  deviceName: string | null,
  mode: AudioOutputMode,
): Promise<void> {
  return invoke<void>("audio_set_output_config", { deviceName, mode });
}

export async function audioGetDsp(): Promise<DspSettings> {
  return invoke<DspSettings>("audio_get_dsp");
}

export async function audioUpdateDsp(settings: DspSettings): Promise<void> {
  return invoke<void>("audio_update_dsp", { settings });
}

export async function audioGetState(): Promise<AudioPipelineState> {
  return invoke<AudioPipelineState>("audio_get_state");
}

export async function ytSearchSongs(query: string): Promise<SearchTrackResult[]> {
  return invoke<SearchTrackResult[]>("yt_search_songs", { query });
}

export async function ytMintPoToken(videoId: string): Promise<PoTokenPair> {
  return invoke<PoTokenPair>("yt_mint_potoken", { videoId });
}

export async function ytResolveAndProxy(
  videoId: string,
  clientProfile: PlayerClientProfile,
  usePotoken: boolean,
): Promise<YtResolvedPlayback> {
  return invoke<YtResolvedPlayback>("yt_resolve_and_proxy", {
    videoId,
    clientProfile,
    usePotoken,
  });
}

export async function ytSessionStatus(): Promise<YtSessionStatus> {
  return invoke<YtSessionStatus>("yt_session_status");
}

export async function ytOpenSignin(): Promise<void> {
  return invoke<void>("yt_open_signin");
}

export async function ytCompleteSignin(): Promise<YtSessionStatus> {
  return invoke<YtSessionStatus>("yt_complete_signin");
}

export async function ytSignout(): Promise<YtSessionStatus> {
  return invoke<YtSessionStatus>("yt_signout");
}
