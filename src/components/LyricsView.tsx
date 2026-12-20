import { For, Show, createEffect, createMemo } from "solid-js";
import type { LyricsResult } from "../lib/tauri";

interface LyricsViewProps {
  lyrics: LyricsResult | null;
  loading: boolean;
  positionMs: number;
  variant: "panel" | "fullscreen";
  onSeekMs: (ms: number) => void;
}

export function LyricsView(props: LyricsViewProps) {
  let containerRef: HTMLDivElement | undefined;
  let lastScrolledIndex = -1;

  const activeIndex = createMemo(() => {
    const lines = props.lyrics?.lines;
    if (!lines || lines.length === 0) return -1;
    const pos = props.positionMs;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].timeMs <= pos + 180) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  });

  createEffect(() => {
    const idx = activeIndex();
    if (idx < 0 || idx === lastScrolledIndex || !containerRef) return;
    lastScrolledIndex = idx;
    const el = containerRef.querySelector<HTMLElement>(`[data-lyric-idx="${idx}"]`);
    if (el) {
      el.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  });

  return (
    <div
      class={
        props.variant === "fullscreen"
          ? "lyrics-stage lyrics-stage-fullscreen"
          : "lyrics-stage lyrics-stage-panel"
      }
      ref={containerRef}
    >
      <Show when={props.loading}>
        <div class="lyrics-empty">
          <div class="spinner" />
          <p class="secondary">Fetching synced lyrics from LrcLib...</p>
        </div>
      </Show>

      <Show when={!props.loading && (!props.lyrics || !props.lyrics.found)}>
        <div class="lyrics-empty">
          <p class="lyrics-empty-title">No Lyrics Available</p>
          <p class="secondary">
            Play any song to fetch line-synced or plain lyrics automatically.
          </p>
        </div>
      </Show>

      <Show when={!props.loading && props.lyrics?.found && props.lyrics.instrumental}>
        <div class="lyrics-empty">
          <p class="lyrics-empty-title">Instrumental</p>
          <p class="secondary">This track is marked instrumental on LrcLib.</p>
        </div>
      </Show>

      <Show when={!props.loading && (props.lyrics?.lines.length ?? 0) > 0}>
        <div class="lyrics-lines">
          <For each={props.lyrics?.lines ?? []}>
            {(line, idx) => {
              const isActive = () => idx() === activeIndex();
              const isPast = () => idx() < activeIndex();
              return (
                <button
                  type="button"
                  data-lyric-idx={idx()}
                  classList={{
                    "lyric-line": true,
                    active: isActive(),
                    past: isPast(),
                  }}
                  onClick={() => props.onSeekMs(line.timeMs)}
                  title="Jump to this line"
                >
                  {line.text || "..."}
                </button>
              );
            }}
          </For>
        </div>
      </Show>

      <Show
        when={
          !props.loading &&
          props.lyrics?.found &&
          !props.lyrics.instrumental &&
          (props.lyrics.lines.length ?? 0) === 0 &&
          !!props.lyrics.plainLyrics
        }
      >
        <div class="lyrics-plain-box">
          <div class="lyrics-source-pill">Plain Lyrics</div>
          <pre class="lyrics-plain">{props.lyrics?.plainLyrics}</pre>
        </div>
      </Show>
    </div>
  );
}
