import { Show, createEffect, createMemo, createSignal } from "solid-js";
import { artworkAmbientColors, artworkCandidates } from "../lib/artwork";

interface TrackArtProps {
  url?: string | null;
  videoId?: string | null;
  title?: string | null;
  size?: number;
  class?: string;
  loading?: "lazy" | "eager";
}

export function TrackArt(props: TrackArtProps) {
  const candidates = createMemo(() =>
    artworkCandidates(props.url, props.videoId, props.size ?? 360)
  );
  const [attempt, setAttempt] = createSignal(0);

  createEffect(() => {
    // Reset attempt whenever track or URL changes
    candidates();
    setAttempt(0);
  });

  const activeSrc = () => {
    const list = candidates();
    const idx = attempt();
    return idx < list.length ? list[idx] : null;
  };

  const colors = createMemo(() =>
    artworkAmbientColors(`${props.videoId ?? ""}:${props.title ?? "FungChord"}`)
  );
  const monogram = createMemo(() => {
    const ch = (props.title ?? "F").trim().charAt(0).toUpperCase();
    return ch || "F";
  });

  return (
    <Show
      when={activeSrc()}
      fallback={
        <div
          class={`track-art-fallback ${props.class ?? ""}`}
          style={{
            background: `linear-gradient(145deg, ${colors()[0]} 0%, ${colors()[1]} 100%)`,
          }}
        >
          <span>{monogram()}</span>
        </div>
      }
    >
      <img
        class={props.class}
        src={activeSrc()!}
        alt=""
        loading={props.loading ?? "lazy"}
        referrerPolicy="no-referrer"
        onError={() => setAttempt((a) => a + 1)}
      />
    </Show>
  );
}
