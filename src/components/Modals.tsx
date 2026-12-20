import { For, Show, createEffect, createSignal } from "solid-js";
import type { SearchTrackResult } from "../lib/tauri";
import { PlayIcon, PlusIcon, SearchIcon } from "./Icons";
import { TrackArt } from "./TrackArt";

interface QuickSearchModalProps {
  open: boolean;
  query: string;
  results: SearchTrackResult[];
  loading: boolean;
  onClose: () => void;
  onQueryChange: (q: string) => void;
  onSubmitSearch: () => void;
  onPlayTrack: (track: SearchTrackResult) => void;
  onQueueTrack: (track: SearchTrackResult) => void;
}

export function QuickSearchModal(props: QuickSearchModalProps) {
  let inputRef: HTMLInputElement | undefined;

  createEffect(() => {
    if (props.open) {
      queueMicrotask(() => inputRef?.focus());
    }
  });

  return (
    <Show when={props.open}>
      <div class="modal-backdrop" onClick={props.onClose}>
        <div
          class="spotlight-modal"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-label="Quick Search"
        >
          <form
            class="spotlight-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              props.onSubmitSearch();
            }}
          >
            <SearchIcon size={18} />
            <input
              ref={inputRef}
              type="text"
              value={props.query}
              onInput={(e) => props.onQueryChange(e.currentTarget.value)}
              placeholder="Search songs, artists, or lyrics on YouTube Music..."
            />
            <span class="kbd-chip">Enter</span>
          </form>

          <div class="spotlight-results">
            <Show when={props.loading}>
              <div class="modal-empty">Searching YouTube Music...</div>
            </Show>
            <Show when={!props.loading && props.results.length === 0}>
              <div class="modal-empty">
                Type a song or artist and press Enter to search instantly.
              </div>
            </Show>
            <For each={props.results}>
              {(track) => (
                <div
                  class="spotlight-row"
                  onClick={() => {
                    props.onPlayTrack(track);
                    props.onClose();
                  }}
                >
                  <TrackArt
                    class="row-thumb"
                    url={track.thumbnailUrl}
                    videoId={track.videoId}
                    title={track.title}
                    size={120}
                  />
                  <div class="row-text">
                    <div class="row-title">{track.title}</div>
                    <div class="row-sub">
                      {track.artist}
                      {track.duration ? ` · ${track.duration}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    class="row-icon-btn"
                    title="Add to Queue"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onQueueTrack(track);
                    }}
                  >
                    <PlusIcon size={14} />
                  </button>
                  <span class="row-play-chip">
                    <PlayIcon size={12} />
                  </span>
                </div>
              )}
            </For>
          </div>
        </div>
      </div>
    </Show>
  );
}

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: [string, string][] = [
  ["Ctrl + K", "Open Quick Search"],
  ["Ctrl + B", "Minimize / Expand Left Sidebar"],
  ["Space", "Play / Pause current track"],
  ["Ctrl + Right", "Skip to Next track in queue"],
  ["Ctrl + Left", "Return to Previous track"],
  ["Ctrl + L", "Toggle Lyrics side panel"],
  ["Ctrl + U", "Toggle Up Next Queue side panel"],
  ["F11 / F", "Toggle Fullscreen Now Playing (when idle)"],
  ["Ctrl + /", "Show Keyboard Shortcuts"],
  ["Esc", "Close overlay / modal"],
];

export function ShortcutsModal(props: ShortcutsModalProps) {
  return (
    <Show when={props.open}>
      <div class="modal-backdrop" onClick={props.onClose}>
        <div class="shortcuts-modal" onClick={(e) => e.stopPropagation()}>
          <div class="shortcuts-header">
            <h3>Keyboard Shortcuts</h3>
            <button type="button" class="pill-btn" onClick={props.onClose}>
              Done
            </button>
          </div>
          <div class="shortcuts-list">
            <For each={SHORTCUTS}>
              {([keys, desc]) => (
                <div class="shortcut-row">
                  <span>{desc}</span>
                  <kbd class="kbd-chip">{keys}</kbd>
                </div>
              )}
            </For>
          </div>
        </div>
      </div>
    </Show>
  );
}

interface NewPlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string) => void;
}

export function NewPlaylistModal(props: NewPlaylistModalProps) {
  const [name, setName] = createSignal("");
  let inputRef: HTMLInputElement | undefined;

  createEffect(() => {
    if (props.open) {
      setName("");
      queueMicrotask(() => inputRef?.focus());
    }
  });

  return (
    <Show when={props.open}>
      <div class="modal-backdrop" onClick={props.onClose}>
        <div class="shortcuts-modal" onClick={(e) => e.stopPropagation()}>
          <div class="shortcuts-header">
            <h3>New Playlist</h3>
            <button type="button" class="pill-btn" onClick={props.onClose}>
              Cancel
            </button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = name().trim();
              if (!clean) return;
              props.onCreate(clean);
              props.onClose();
            }}
            style={{ display: "flex", "flex-direction": "column", gap: "12px" }}
          >
            <div class="search-input-wrap">
              <input
                ref={inputRef}
                type="text"
                value={name()}
                onInput={(e) => setName(e.currentTarget.value)}
                placeholder="Playlist name (e.g. Late Night Mix)"
              />
            </div>
            <button type="submit" class="pill-btn primary">
              Create Playlist
            </button>
          </form>
        </div>
      </div>
    </Show>
  );
}

interface ImportPlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onImportByQuery: (name: string, query: string) => void;
}

export function ImportSpotifyModal(props: ImportPlaylistModalProps) {
  const [linkOrQuery, setLinkOrQuery] = createSignal("");
  const [playlistName, setPlaylistName] = createSignal("");

  return (
    <Show when={props.open}>
      <div class="modal-backdrop" onClick={props.onClose}>
        <div class="shortcuts-modal" onClick={(e) => e.stopPropagation()}>
          <div class="shortcuts-header">
            <h3>Import Playlist</h3>
            <button type="button" class="pill-btn" onClick={props.onClose}>
              Cancel
            </button>
          </div>
          <p class="secondary" style={{ "font-size": "12.5px", margin: "0 0 12px" }}>
            Paste a playlist link or type a playlist theme/vibe to auto-populate tracks from YouTube Music.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = linkOrQuery().trim();
              if (!q) return;
              const title = playlistName().trim() || "Imported Mix";
              props.onImportByQuery(title, q);
              setLinkOrQuery("");
              setPlaylistName("");
              props.onClose();
            }}
            style={{ display: "flex", "flex-direction": "column", gap: "10px" }}
          >
            <div class="search-input-wrap">
              <input
                type="text"
                value={playlistName()}
                onInput={(e) => setPlaylistName(e.currentTarget.value)}
                placeholder="Playlist title (optional)"
              />
            </div>
            <div class="search-input-wrap">
              <input
                type="text"
                value={linkOrQuery()}
                onInput={(e) => setLinkOrQuery(e.currentTarget.value)}
                placeholder="Spotify URL or artist/mood query..."
              />
            </div>
            <button type="submit" class="pill-btn primary">
              Build Playlist
            </button>
          </form>
        </div>
      </div>
    </Show>
  );
}
