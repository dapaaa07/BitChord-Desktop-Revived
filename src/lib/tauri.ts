import { invoke } from "@tauri-apps/api/core";

export type AudioOutputMode = "shared" | "wasapi_exclusive" | "asio";
export type PlayerClientProfile = "vision_os" | "android_vr" | "ios" | "web_remix";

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
