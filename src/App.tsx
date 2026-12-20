import { createSignal, For, onMount, Show } from "solid-js";
import {
  AudioDeviceInfo,
  AudioOutputMode,
  EngineStatus,
  getEngineStatus,
  isTauriRuntime,
  listAudioDevices,
  PlayerClientProfile,
  PoTokenPair,
  probeLocalAudio,
  registerVideoStream,
  SearchTrackResult,
  TrackProbeResult,
  ytCompleteSignin,
  ytMintPoToken,
  ytOpenSignin,
  ytResolveAndProxy,
  YtResolvedPlayback,
  ytSearchSongs,
  ytSessionStatus,
  YtSessionStatus,
  ytSignout,
} from "./lib/tauri";

type TabId = "youtube" | "audio" | "poc" | "home";

export default function App() {
  const [activeTab, setActiveTab] = createSignal<TabId>("youtube");
  const [status, setStatus] = createSignal<EngineStatus | null>(null);
  const [devices, setDevices] = createSignal<AudioDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = createSignal<string>("");
  const [outputMode, setOutputMode] = createSignal<AudioOutputMode>("shared");

  // YouTube InnerTube & PoToken PoC state
  const [ytQuery, setYtQuery] = createSignal("Daft Punk Get Lucky");
  const [ytResults, setYtResults] = createSignal<SearchTrackResult[]>([]);
  const [ytSearching, setYtSearching] = createSignal(false);
  const [ytError, setYtError] = createSignal<string | null>(null);

  const [selectedVideoId, setSelectedVideoId] = createSignal("7_lZzb13nGw");
  const [clientProfile, setClientProfile] = createSignal<PlayerClientProfile>("vision_os");
  const [usePoToken, setUsePoToken] = createSignal(false);
  const [ytSession, setYtSession] = createSignal<YtSessionStatus>({
    signedIn: false,
    hasSapisid: false,
  });
  const [signinOpen, setSigninOpen] = createSignal(false);
  const [resolving, setResolving] = createSignal(false);
  const [resolved, setResolved] = createSignal<YtResolvedPlayback | null>(null);
  const [mediaError, setMediaError] = createSignal<string | null>(null);
  const [mintingPot, setMintingPot] = createSignal(false);
  const [mintedPot, setMintedPot] = createSignal<PoTokenPair | null>(null);

  // Local probe & generic video proxy state
  const [audioPath, setAudioPath] = createSignal("");
  const [probeResult, setProbeResult] = createSignal<TrackProbeResult | null>(null);
  const [probeError, setProbeError] = createSignal<string | null>(null);

  const [videoUrl, setVideoUrl] = createSignal("");
  const [proxiedVideoUrl, setProxiedVideoUrl] = createSignal<string | null>(null);
  const [videoError, setVideoError] = createSignal<string | null>(null);

  onMount(async () => {
    if (!isTauriRuntime()) {
      return;
    }
    try {
      const [engineStatus, outputDevices, sessionState] = await Promise.all([
        getEngineStatus(),
        listAudioDevices(),
        ytSessionStatus(),
      ]);
      setStatus(engineStatus);
      setDevices(outputDevices);
      setYtSession(sessionState);
      const def = outputDevices.find((d) => d.isDefault) ?? outputDevices[0];
      if (def) {
        setSelectedDeviceId(def.id);
      }
    } catch (err) {
      console.error("Failed to load Tauri engine state:", err);
    }
  });

  async function handleYtSearch(e: Event) {
    e.preventDefault();
    if (!ytQuery().trim()) return;
    setYtError(null);
    setYtSearching(true);
    try {
      const items = await ytSearchSongs(ytQuery().trim());
      setYtResults(items);
      if (items[0]) {
        setSelectedVideoId(items[0].videoId);
      }
    } catch (err) {
      setYtError(String(err));
    } finally {
      setYtSearching(false);
    }
  }

  async function handleResolveStream(videoId?: string) {
    const targetId = (videoId ?? selectedVideoId()).trim();
    if (!targetId) return;
    setSelectedVideoId(targetId);
    setYtError(null);
    setMediaError(null);
    setResolving(true);
    try {
      const res = await ytResolveAndProxy(targetId, clientProfile(), usePoToken());
      setResolved(res);
      if (res.poToken) {
        setMintedPot(res.poToken);
      }
    } catch (err) {
      setYtError(String(err));
    } finally {
      setResolving(false);
    }
  }

  async function handleTestMintPoToken() {
    const targetId = selectedVideoId().trim() || "7_lZzb13nGw";
    setYtError(null);
    setMintingPot(true);
    try {
      const pair = await ytMintPoToken(targetId);
      setMintedPot(pair);
    } catch (err) {
      setYtError(String(err));
    } finally {
      setMintingPot(false);
    }
  }

  async function handleOpenSignin() {
    setYtError(null);
    try {
      await ytOpenSignin();
      setSigninOpen(true);
    } catch (err) {
      setYtError(String(err));
    }
  }

  async function handleCompleteSignin() {
    setYtError(null);
    try {
      const st = await ytCompleteSignin();
      setYtSession(st);
      setSigninOpen(false);
    } catch (err) {
      setYtError(String(err));
    }
  }

  async function handleSignout() {
    setYtError(null);
    try {
      const st = await ytSignout();
      setYtSession(st);
    } catch (err) {
      setYtError(String(err));
    }
  }

  async function handleProbeAudio(e: Event) {
    e.preventDefault();
    setProbeError(null);
    setProbeResult(null);
    if (!audioPath().trim()) return;
    try {
      const res = await probeLocalAudio(audioPath().trim());
      setProbeResult(res);
    } catch (err) {
      setProbeError(String(err));
    }
  }

  async function handleRegisterVideo(e: Event) {
    e.preventDefault();
    setVideoError(null);
    if (!videoUrl().trim()) return;
    try {
      const url = await registerVideoStream(videoUrl().trim(), "video/mp4");
      setProxiedVideoUrl(url);
    } catch (err) {
      setVideoError(String(err));
    }
  }

  const nowPlayingTitle = () =>
    resolved()?.player.title ?? "BitChord Ready";
  const nowPlayingSub = () => {
    const r = resolved();
    if (!r) return "SolidJS + Tauri v2 · Zero JVM";
    return `${r.player.author ?? "YouTube Music"} · ${r.player.clientUsed} (${r.player.resolveMs}ms)`;
  };

  return (
    <div class="astra-shell">
      <aside class="astra-sidebar">
        <div class="brand">
          <span class="brand-title">BitChord</span>
          <span class="badge">Rust PoC</span>
        </div>

        <div class="nav-group">
          <div class="nav-label">YouTube PoC</div>
          <button
            class={`nav-item ${activeTab() === "youtube" ? "active" : ""}`}
            onClick={() => setActiveTab("youtube")}
          >
            InnerTube &amp; PoToken
          </button>
          <button
            class={`nav-item ${activeTab() === "home" ? "active" : ""}`}
            onClick={() => setActiveTab("home")}
          >
            Runtime Status
          </button>
        </div>

        <div class="nav-group">
          <div class="nav-label">Engine &amp; Windows</div>
          <button
            class={`nav-item ${activeTab() === "audio" ? "active" : ""}`}
            onClick={() => setActiveTab("audio")}
          >
            Audio Output (WASAPI)
          </button>
          <button
            class={`nav-item ${activeTab() === "poc" ? "active" : ""}`}
            onClick={() => setActiveTab("poc")}
          >
            Local Probe &amp; Video Proxy
          </button>
        </div>
      </aside>

      <main class="astra-main">
        <Show when={activeTab() === "youtube"}>
          <div class="header-row">
            <div>
              <h1>YouTube InnerTube &amp; PoToken PoC</h1>
              <p class="subtitle">
                Cari lagu YouTube Music, mint BotGuard PoToken lewat WebView2 tersembunyi, dan stream via Rust proxy
              </p>
            </div>
          </div>

          <div class="card">
            <h2>1. Search YouTube Music (WEB_REMIX)</h2>
            <form class="input-row" onSubmit={handleYtSearch}>
              <input
                class="input"
                placeholder="Cari judul lagu atau artis..."
                value={ytQuery()}
                onInput={(e) => setYtQuery(e.currentTarget.value)}
              />
              <button class="btn" type="submit" disabled={ytSearching()}>
                {ytSearching() ? "Mencari..." : "Search"}
              </button>
            </form>

            <Show when={ytError()}>
              {(err) => <div class="error-text">{err()}</div>}
            </Show>

            <Show when={ytResults().length > 0}>
              <div class="track-results">
                <For each={ytResults()}>
                  {(item) => (
                    <div
                      class={`track-row ${selectedVideoId() === item.videoId ? "selected" : ""}`}
                      onClick={() => handleResolveStream(item.videoId)}
                    >
                      <Show when={item.thumbnailUrl}>
                        {(thumb) => (
                          <img
                            class="track-thumb"
                            src={thumb()}
                            referrerPolicy="no-referrer"
                            alt=""
                          />
                        )}
                      </Show>
                      <div class="track-info">
                        <div class="track-title">{item.title}</div>
                        <div class="device-meta">
                          {item.artist} {item.duration ? `· ${item.duration}` : ""} · {item.videoId}
                        </div>
                      </div>
                      <span class="badge">Play</span>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </div>

          <div class="grid-two">
            <div class="card">
              <h2>2. Player Client &amp; BotGuard PoToken</h2>
              <div class="input-row">
                <input
                  class="input"
                  placeholder="YouTube videoId (mis. 5NV6Rdv1a3I)"
                  value={selectedVideoId()}
                  onInput={(e) => setSelectedVideoId(e.currentTarget.value)}
                />
                <button
                  class="btn"
                  onClick={() => handleResolveStream()}
                  disabled={resolving()}
                >
                  {resolving() ? "Resolving..." : "Resolve & Play"}
                </button>
              </div>

              <div class="input-row">
                <For
                  each={["vision_os", "android_vr", "ios", "web_remix"] as PlayerClientProfile[]}
                >
                  {(profile) => (
                    <button
                      class="dock-btn"
                      style={
                        clientProfile() === profile
                          ? { "border-color": "#fa2d48", background: "rgba(250,45,72,0.18)" }
                          : {}
                      }
                      onClick={() => setClientProfile(profile)}
                    >
                      {profile === "vision_os" ? "VISIONOS (Recommended)" : profile.toUpperCase()}
                    </button>
                  )}
                </For>
              </div>

              <label class="checkbox-label">
                <input
                  type="checkbox"
                  checked={usePoToken() || clientProfile() === "web_remix"}
                  disabled={clientProfile() === "web_remix"}
                  onChange={(e) => setUsePoToken(e.currentTarget.checked)}
                />
                Mint BotGuard PoToken via WebView2 tersembunyi (otomatis aktif di WEB_REMIX)
              </label>

              <div class="input-row">
                <button
                  class="dock-btn"
                  onClick={handleTestMintPoToken}
                  disabled={mintingPot()}
                >
                  {mintingPot() ? "Minting PoToken..." : "Benchmark Mint PoToken"}
                </button>

                <Show
                  when={!ytSession().signedIn}
                  fallback={
                    <button class="dock-btn" onClick={handleSignout}>
                      Signed In (Sign Out)
                    </button>
                  }
                >
                  <button class="dock-btn" onClick={handleOpenSignin}>
                    Sign in YouTube
                  </button>
                  <Show when={signinOpen()}>
                    <button class="btn" onClick={handleCompleteSignin}>
                      Confirm Login
                    </button>
                  </Show>
                </Show>
              </div>

              <Show when={mintedPot()}>
                {(pot) => (
                  <div class="kv-list">
                    <div class="kv-key">Mint Time</div>
                    <div class="kv-val">{pot().mintDurationMs} ms</div>
                    <div class="kv-key">VisitorData</div>
                    <div class="kv-val">{pot().visitorData.slice(0, 28)}...</div>
                    <div class="kv-key">Player PoToken</div>
                    <div class="kv-val">{pot().playerRequestPoToken.slice(0, 36)}...</div>
                    <div class="kv-key">Stream PoToken</div>
                    <div class="kv-val">{pot().streamingDataPoToken.slice(0, 36)}...</div>
                  </div>
                )}
              </Show>
            </div>

            <div class="card">
              <h2>3. Resolved Stream &amp; Playback</h2>
              <Show
                when={resolved()}
                fallback={
                  <p class="subtitle">
                    Pilih lagu dari hasil pencarian atau klik <strong>Resolve &amp; Play</strong>.
                  </p>
                }
              >
                {(res) => (
                  <>
                    <div class="kv-list">
                      <div class="kv-key">Status</div>
                      <div class="kv-val">
                        {res().player.playabilityStatus} ({res().player.resolveMs} ms)
                      </div>
                      <div class="kv-key">Judul</div>
                      <div class="kv-val">{res().player.title ?? "-"}</div>
                      <div class="kv-key">Audio Formats</div>
                      <div class="kv-val">{res().player.audioFormats.length} stream</div>
                      <div class="kv-key">Video Formats</div>
                      <div class="kv-val">{res().player.videoFormats.length} stream</div>
                    </div>

                    <Show when={res().player.playabilityReason}>
                      {(reason) => <div class="error-text">{reason()}</div>}
                    </Show>

                    <div class="format-pill-list">
                      <For each={res().player.audioFormats.slice(0, 4)}>
                        {(fmt) => (
                          <span class="format-pill">
                            itag {fmt.itag} · {fmt.mimeType.split(";")[0]} ·{" "}
                            {fmt.bitrate ? `${Math.round(fmt.bitrate / 1000)} kbps` : "?"}
                            {fmt.hasSignatureCipher ? " (cipher)" : " (direct)"}
                          </span>
                        )}
                      </For>
                    </div>

                    <Show when={res().proxiedAudioUrl}>
                      {(src) => (
                        <audio
                          class="audio-player"
                          controls
                          autoplay
                          src={src()}
                          onError={(e) =>
                            setMediaError(
                              `Audio error code: ${e.currentTarget.error?.code ?? "unknown"}`,
                            )
                          }
                        />
                      )}
                    </Show>

                    <Show when={res().proxiedVideoUrl}>
                      {(src) => (
                        <video
                          class="video-preview"
                          controls
                          muted
                          src={src()}
                          onError={(e) =>
                            setMediaError(
                              `Video error code: ${e.currentTarget.error?.code ?? "unknown"}`,
                            )
                          }
                        />
                      )}
                    </Show>

                    <Show when={mediaError()}>
                      {(err) => <div class="error-text">{err()}</div>}
                    </Show>
                  </>
                )}
              </Show>
            </div>
          </div>
        </Show>

        <Show when={activeTab() === "home"}>
          <div class="header-row">
            <div>
              <h1>BitChord Rust Edition</h1>
              <p class="subtitle">
                Tauri v2 + SolidJS + Native Windows Mica &amp; Audio Pipeline (Fase 0)
              </p>
            </div>
          </div>

          <div class="card">
            <h2>Runtime Status</h2>
            <Show
              when={status()}
              fallback={
                <p class="subtitle">
                  Buka melalui <code>npm run tauri dev</code> untuk koneksi Rust backend.
                </p>
              }
            >
              {(s) => (
                <div class="kv-list">
                  <div class="kv-key">Versi</div>
                  <div class="kv-val">{s().version}</div>
                  <div class="kv-key">Platform</div>
                  <div class="kv-val">{s().platform}</div>
                  <div class="kv-key">UI Stack</div>
                  <div class="kv-val">{s().uiStack}</div>
                  <div class="kv-key">Video Backend</div>
                  <div class="kv-val">{s().videoBackend}</div>
                  <div class="kv-key">Stream Proxy</div>
                  <div class="kv-val">{s().streamProxyUrl}</div>
                </div>
              )}
            </Show>
          </div>
        </Show>

        <Show when={activeTab() === "audio"}>
          <div class="header-row">
            <div>
              <h1>Windows Audio Output</h1>
              <p class="subtitle">
                Enumerasi device WASAPI dari `bitchord-audio` (`cpal` + jalur Fase 1 Exclusive/ASIO)
              </p>
            </div>
          </div>

          <div class="grid-two">
            <div class="card">
              <h2>Output Mode</h2>
              <div class="input-row">
                <For each={["shared", "wasapi_exclusive", "asio"] as AudioOutputMode[]}>
                  {(mode) => (
                    <button
                      class={`dock-btn ${outputMode() === mode ? "active" : ""}`}
                      style={
                        outputMode() === mode
                          ? { "border-color": "#fa2d48", background: "rgba(250,45,72,0.18)" }
                          : {}
                      }
                      onClick={() => setOutputMode(mode)}
                    >
                      {mode === "shared"
                        ? "WASAPI Shared"
                        : mode === "wasapi_exclusive"
                          ? "WASAPI Exclusive"
                          : "ASIO"}
                    </button>
                  )}
                </For>
              </div>
              <p class="subtitle">
                Mode <strong>{outputMode()}</strong> disiapkan untuk DSP lock-free &amp; Bit-Perfect
                tanpa JVM/JNI.
              </p>
            </div>

            <div class="card">
              <h2>Detected Devices ({devices().length})</h2>
              <div class="device-list">
                <For each={devices()}>
                  {(dev) => (
                    <div
                      class={`device-row ${selectedDeviceId() === dev.id ? "selected" : ""}`}
                      onClick={() => setSelectedDeviceId(dev.id)}
                    >
                      <div>
                        <div class="device-name">
                          {dev.name} {dev.isDefault ? "• Default" : ""}
                        </div>
                        <div class="device-meta">
                          {dev.defaultSampleRateHz ?? "?"} Hz · {dev.defaultChannels ?? "?"} ch
                        </div>
                      </div>
                      <span class="badge">WASAPI</span>
                    </div>
                  )}
                </For>
              </div>
            </div>
          </div>
        </Show>

        <Show when={activeTab() === "poc"}>
          <div class="header-row">
            <div>
              <h1>Local Probe &amp; Video Proxy</h1>
              <p class="subtitle">
                Uji `symphonia` (tanpa FFmpeg) &amp; local `axum` range-proxy untuk WebView2 &lt;video&gt;
              </p>
            </div>
          </div>

          <div class="grid-two">
            <div class="card">
              <h2>Probe File Audio Lokal (Symphonia)</h2>
              <form class="input-row" onSubmit={handleProbeAudio}>
                <input
                  class="input"
                  placeholder="C:\Music\track.flac"
                  value={audioPath()}
                  onInput={(e) => setAudioPath(e.currentTarget.value)}
                />
                <button class="btn" type="submit">
                  Probe
                </button>
              </form>
              <Show when={probeError()}>
                {(err) => <div class="error-text">{err()}</div>}
              </Show>
              <Show when={probeResult()}>
                {(res) => (
                  <div class="kv-list">
                    <div class="kv-key">Codec</div>
                    <div class="kv-val">
                      {res().codec} ({res().isLossless ? "Lossless" : "Lossy"})
                    </div>
                    <div class="kv-key">Sample Rate</div>
                    <div class="kv-val">{res().sampleRateHz ?? "-"} Hz</div>
                    <div class="kv-key">Bit Depth</div>
                    <div class="kv-val">{res().bitsPerSample ?? "-"} bit</div>
                    <div class="kv-key">Channels</div>
                    <div class="kv-val">{res().channels ?? "-"}</div>
                  </div>
                )}
              </Show>
            </div>

            <div class="card">
              <h2>Hardware &lt;video&gt; via Rust StreamProxy</h2>
              <form class="input-row" onSubmit={handleRegisterVideo}>
                <input
                  class="input"
                  placeholder="https://.../sample.mp4"
                  value={videoUrl()}
                  onInput={(e) => setVideoUrl(e.currentTarget.value)}
                />
                <button class="btn" type="submit">
                  Stream
                </button>
              </form>
              <Show when={videoError()}>
                {(err) => <div class="error-text">{err()}</div>}
              </Show>
              <Show when={proxiedVideoUrl()}>
                {(src) => (
                  <>
                    <div class="subtitle">Ticket URL: {src()}</div>
                    <video class="video-preview" controls src={src()} />
                  </>
                )}
              </Show>
            </div>
          </div>
        </Show>
      </main>

      <footer class="astra-dock">
        <div class="dock-track">
          <div class="dock-art">BC</div>
          <div>
            <div class="device-name">{nowPlayingTitle()}</div>
            <div class="device-meta">{nowPlayingSub()}</div>
          </div>
        </div>

        <div class="dock-controls">
          <button class="dock-btn" disabled>
            Prev
          </button>
          <button class="dock-btn" disabled>
            Play
          </button>
          <button class="dock-btn" disabled>
            Next
          </button>
        </div>

        <div class="dock-meta">Mode: {outputMode()}</div>
      </footer>
    </div>
  );
}
