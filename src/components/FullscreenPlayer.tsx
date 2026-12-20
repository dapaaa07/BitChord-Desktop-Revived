import { Show, createMemo } from "solid-js";
import { artworkAmbientColors, formatMs, highResArtwork } from "../lib/artwork";
import type { AudioPipelineState, LyricsResult, SearchTrackResult } from "../lib/tauri";
import {
  ChevronDownIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  VolumeIcon,
} from "./Icons";
import { LyricsView } from "./LyricsView";
import { TrackArt } from "./TrackArt";

export type FullscreenLayoutMode = "classic" | "centered" | "video";

interface FullscreenPlayerProps {
  open: boolean;
  layout: FullscreenLayoutMode;
  onChangeLayout: (mode: FullscreenLayoutMode) => void;
  onClose: () => void;
  track: SearchTrackResult | null;
  audioState: AudioPipelineState;
  lyrics: LyricsResult | null;
  lyricsLoading: boolean;
  videoUrl: string | null;
  volume: number;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeekMs: (ms: number) => void;
  onVolumeChange: (val: number) => void;
}

export function FullscreenPlayer(props: FullscreenPlayerProps) {
  const artwork = createMemo(() => highResArtwork(props.track?.thumbnailUrl, 720));
  const palette = createMemo(() =>
    artworkAmbientColors(`${props.track?.videoId ?? ""}:${props.track?.title ?? "FungChord"}`)
  );

  const isPlaying = () => props.audioState.isPlaying && !props.audioState.isPaused;
  const isBuffering = () => props.audioState.isBuffering;
  const durationMs = () => props.audioState.durationMs ?? 0;

  const currentLyricCaption = createMemo(() => {
    const lines = props.lyrics?.lines;
    if (!lines || lines.length === 0) return null;
    const pos = props.audioState.positionMs;
    let active = "";
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].timeMs <= pos + 180) active = lines[i].text;
      else break;
    }
    return active || null;
  });

  return (
    <Show when={props.open}>
      <div class="fullscreen-overlay" role="dialog" aria-label="Now Playing">
        {/* Dynamic Apple Music Artwork Mesh Backdrop */}
        <div
          class="mesh-backdrop"
          style={{
            "background-image": `radial-gradient(circle at 18% 22%, ${palette()[0]}55 0%, transparent 58%), radial-gradient(circle at 82% 76%, ${palette()[1]}88 0%, transparent 62%), linear-gradient(155deg, ${palette()[2]} 0%, #09090b 100%)`,
          }}
        >
          <Show when={artwork()}>
            <img
              class="mesh-art mesh-art-a"
              src={artwork()!}
              alt=""
              referrerPolicy="no-referrer"
              onError={(e) => (e.currentTarget.style.display = "none")}
            />
            <img
              class="mesh-art mesh-art-b"
              src={artwork()!}
              alt=""
              referrerPolicy="no-referrer"
              onError={(e) => (e.currentTarget.style.display = "none")}
            />
          </Show>
          <div class="mesh-scrim" />
        </div>

        {/* Top Bar inside Fullscreen */}
        <header class="fullscreen-header">
          <div class="fullscreen-layout-pills" role="tablist">
            <button
              type="button"
              classList={{ active: props.layout === "classic" }}
              onClick={() => props.onChangeLayout("classic")}
            >
              Classic
            </button>
            <button
              type="button"
              classList={{ active: props.layout === "centered" }}
              onClick={() => props.onChangeLayout("centered")}
            >
              Centered
            </button>
            <button
              type="button"
              classList={{ active: props.layout === "video" }}
              onClick={() => props.onChangeLayout("video")}
            >
              Video
            </button>
          </div>

          <div class="fullscreen-header-meta">
            <Show when={props.audioState.bitPerfectActive}>
              <span class="meta-badge accent">Bit-Perfect</span>
            </Show>
            <Show when={props.audioState.sourceCodec}>
              <span class="meta-badge">
                {props.audioState.sourceCodec} ·{" "}
                {props.audioState.outputSampleRateHz
                  ? `${(props.audioState.outputSampleRateHz / 1000).toFixed(1)} kHz`
                  : "WASAPI"}
              </span>
            </Show>
            <button
              type="button"
              class="fullscreen-close-btn"
              onClick={props.onClose}
              title="Collapse Now Playing (Esc)"
            >
              <ChevronDownIcon size={20} />
            </button>
          </div>
        </header>

        {/* Body by layout mode */}
        <Show when={props.layout === "classic"}>
          <div class="fullscreen-classic-grid">
            <div class="fullscreen-left-stage">
              <div class="fullscreen-art-frame">
                <TrackArt
                  url={props.track?.thumbnailUrl}
                  videoId={props.track?.videoId}
                  title={props.track?.title}
                  size={720}
                  loading="eager"
                />
              </div>

              <div class="fullscreen-track-meta">
                <h2>{props.track?.title ?? "No Track Playing"}</h2>
                <p>{props.track?.artist ?? "Choose a song from Home or Search"}</p>
              </div>

              <div class="fullscreen-scrubber">
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, durationMs())}
                  value={Math.min(props.audioState.positionMs, Math.max(1, durationMs()))}
                  onInput={(e) => props.onSeekMs(Number(e.currentTarget.value))}
                />
                <div class="fullscreen-time-row">
                  <span>{formatMs(props.audioState.positionMs)}</span>
                  <span>{durationMs() > 0 ? formatMs(durationMs()) : "--:--"}</span>
                </div>
              </div>

              <div class="fullscreen-transport">
                <button type="button" class="transport-btn" onClick={props.onPrev} title="Previous">
                  <PrevIcon size={24} />
                </button>
                <button
                  type="button"
                  class="transport-btn primary-round"
                  onClick={props.onTogglePlay}
                  title="Play / Pause"
                >
                  {isPlaying() ? (
                    <PauseIcon size={24} />
                  ) : isBuffering() ? (
                    <span class="btn-dots">...</span>
                  ) : (
                    <PlayIcon size={24} />
                  )}
                </button>
                <button type="button" class="transport-btn" onClick={props.onNext} title="Next">
                  <NextIcon size={24} />
                </button>
              </div>

              <div class="fullscreen-volume-row">
                <VolumeIcon size={16} />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={props.volume}
                  onInput={(e) => props.onVolumeChange(Number(e.currentTarget.value))}
                />
              </div>
            </div>

            <div class="fullscreen-right-lyrics">
              <LyricsView
                lyrics={props.lyrics}
                loading={props.lyricsLoading}
                positionMs={props.audioState.positionMs}
                variant="fullscreen"
                onSeekMs={props.onSeekMs}
              />
            </div>
          </div>
        </Show>

        <Show when={props.layout === "centered"}>
          <div class="fullscreen-centered-stage">
            <div class="fullscreen-art-frame large">
              <TrackArt
                url={props.track?.thumbnailUrl}
                videoId={props.track?.videoId}
                title={props.track?.title}
                size={720}
                loading="eager"
              />
            </div>

            <div class="fullscreen-track-meta centered">
              <h2>{props.track?.title ?? "No Track Playing"}</h2>
              <p>{props.track?.artist ?? "Choose a song from Home or Search"}</p>
            </div>

            <Show when={currentLyricCaption()}>
              <div class="centered-lyric-caption">{currentLyricCaption()}</div>
            </Show>

            <div class="fullscreen-scrubber wide">
              <input
                type="range"
                min={0}
                max={Math.max(1, durationMs())}
                value={Math.min(props.audioState.positionMs, Math.max(1, durationMs()))}
                onInput={(e) => props.onSeekMs(Number(e.currentTarget.value))}
              />
              <div class="fullscreen-time-row">
                <span>{formatMs(props.audioState.positionMs)}</span>
                <span>{durationMs() > 0 ? formatMs(durationMs()) : "--:--"}</span>
              </div>
            </div>

            <div class="fullscreen-transport">
              <button type="button" class="transport-btn" onClick={props.onPrev}>
                <PrevIcon size={26} />
              </button>
              <button type="button" class="transport-btn primary-round" onClick={props.onTogglePlay}>
                {isPlaying() ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
              </button>
              <button type="button" class="transport-btn" onClick={props.onNext}>
                <NextIcon size={26} />
              </button>
            </div>
          </div>
        </Show>

        <Show when={props.layout === "video"}>
          <div class="fullscreen-video-stage">
            <Show
              when={props.videoUrl}
              fallback={
                <div class="video-unavailable">
                  <p class="lyrics-empty-title">No Video Stream Attached</p>
                  <p class="secondary">
                    Start a YouTube Music track to stream its hardware-decoded video companion.
                  </p>
                </div>
              }
            >
              <video
                class="fullscreen-video-el"
                src={props.videoUrl!}
                controls
                muted
                playsinline
                autoplay
              />
            </Show>
            <div class="fullscreen-video-caption">
              <strong>{props.track?.title ?? "Music Video"}</strong>
              <span>{props.track?.artist ?? ""}</span>
            </div>
          </div>
        </Show>
      </div>
    </Show>
  );
}
