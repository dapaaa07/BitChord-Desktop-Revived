import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import {
  AudioDeviceInfo,
  audioGetDsp,
  audioGetState,
  AudioOutputMode,
  audioPause,
  AudioPipelineState,
  audioPlayFile,
  audioPlayUrl,
  audioResume,
  audioSeekMs,
  audioSetOutputConfig,
  audioStop,
  audioUpdateDsp,
  DspSettings,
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

const EQ_LABELS = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];

const EQ_PRESETS: Record<string, { preamp: number; bands: number[] }> = {
  Flat: { preamp: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  "Bass Boost": { preamp: -2, bands: [6, 5, 3.5, 1.5, 0, 0, 0, 0.5, 1, 1] },
  Vocal: { preamp: -1, bands: [-2, -1.5, 0, 2, 3.5, 4, 3, 1.5, 0, -1] },
  Studio: { preamp: -1, bands: [2, 1.5, 0, -0.5, 0, 0.5, 1.5, 2, 2.5, 2] },
  Electronic: { preamp: -2, bands: [5, 4, 1.5, 0, -1.5, 0.5, 1.5, 3, 4.5, 5] },
};

function formatMs(ms: number | null | undefined): string {
  if (!ms || ms < 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function App() {
  const [activeTab, setActiveTab] = createSignal<TabId>("youtube");
  const [status, setStatus] = createSignal<EngineStatus | null>(null);
  const [devices, setDevices] = createSignal<AudioDeviceInfo[]>([]);
  const [selectedDeviceName, setSelectedDeviceName] = createSignal<string | null>(null);
  const [outputMode, setOutputMode] = createSignal<AudioOutputMode>("shared");

  // Native Rust Audio Engine & DSP state
  const [audioState, setAudioState] = createSignal<AudioPipelineState | null>(null);
  const [dsp, setDsp] = createSignal<DspSettings>({
    volume: 1.0,
    muted: false,
    bitPerfect: false,
    eqEnabled: false,
    preampDb: 0.0,
    bandGainsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    spatialEnabled: false,
    loudnessNormEnabled: true,
    targetLufs: -14.0,
  });

  // YouTube InnerTube & PoToken PoC state
  const [ytQuery, setYtQuery] = createSignal("Daft Punk Get Lucky");
  const [ytResults, setYtResults] = createSignal<SearchTrackResult[]>([]);
  const [ytSearching, setYtSearching] = createSignal(false);
  const [ytError, setYtError] = createSignal<string | null>(null);

  const [selectedVideoId, setSelectedVideoId] = createSignal("7_lZzb13nGw");
  const [clientProfile, setClientProfile] = createSignal<PlayerClientProfile>("auto");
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
      const [engineStatus, outputDevices, sessionState, initialDsp, initialAudio] =
        await Promise.all([
          getEngineStatus(),
          listAudioDevices(),
          ytSessionStatus(),
          audioGetDsp(),
          audioGetState(),
        ]);
      setStatus(engineStatus);
      setDevices(outputDevices);
      setYtSession(sessionState);
      setDsp(initialDsp);
      setAudioState(initialAudio);
      const def = outputDevices.find((d) => d.isDefault) ?? outputDevices[0];
      if (def) {
        setSelectedDeviceName(def.name);
        await audioSetOutputConfig(def.name, outputMode());
      }
    } catch (err) {
      console.error("Failed to load Tauri engine state:", err);
    }

    const timer = window.setInterval(async () => {
      try {
        const st = await audioGetState();
        setAudioState(st);
      } catch {
        // Ignore transient polling failures
      }
    }, 250);

    onCleanup(() => window.clearInterval(timer));
  });

  async function pushDspUpdate(next: DspSettings) {
    setDsp(next);
    if (isTauriRuntime()) {
      await audioUpdateDsp(next);
    }
  }

  async function handleSelectOutput(deviceName: string | null, mode: AudioOutputMode) {
    setSelectedDeviceName(deviceName);
    setOutputMode(mode);
    if (isTauriRuntime()) {
      await audioSetOutputConfig(deviceName, mode);
    }
  }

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
      if (res.proxiedAudioUrl) {
        const loudness = res.player.audioFormats[0]?.loudnessDb ?? null;
        const lenMs = res.player.lengthSeconds
          ? Number(res.player.lengthSeconds) * 1000
          : null;
        await audioPlayUrl(
          res.proxiedAudioUrl,
          res.player.title,
          res.player.author,
          loudness,
          Number.isFinite(lenMs) ? lenMs : null,
        );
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

  async function handlePlayLocalFile() {
    const path = audioPath().trim();
    if (!path) return;
    const fileName = path.split(/[\\/]/).pop() ?? path;
    await audioPlayFile(path, fileName, "Local Library");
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

  async function handleTogglePlayPause() {
    const st = audioState();
    if (!st || !st.isPlaying) return;
    if (st.isPaused) {
      await audioResume();
    } else {
      await audioPause();
    }
  }

  const nowPlayingTitle = () =>
    audioState()?.title ?? resolved()?.player.title ?? "BitChord Ready";

  const nowPlayingSub = () => {
    const st = audioState();
    if (st && st.isPlaying) {
      const codec = st.sourceCodec ?? "Audio";
      const rate = st.outputSampleRateHz
        ? `${(st.outputSampleRateHz / 1000).toFixed(1)} kHz`
        : "";
      const mode =
        st.effectiveMode === "wasapi_exclusive"
          ? st.bitPerfectActive
            ? "WASAPI Exclusive · Bit-Perfect"
            : "WASAPI Exclusive"
          : "WASAPI Shared";
      return `${st.artist ?? "Unknown"} · ${codec} ${rate} → ${mode}`;
    }
    return "Rust Native Audio Engine · SolidJS + Tauri v2";
  };

  return (
    <div class="astra-shell">
      <aside class="astra-sidebar">
        <div class="brand">
          <span class="brand-title">BitChord</span>
          <span class="badge">Fase 1</span>
        </div>

        <div class="nav-group">
          <div class="nav-label">YouTube &amp; Playback</div>
          <button
            class={`nav-item ${activeTab() === "youtube" ? "active" : ""}`}
            onClick={() => setActiveTab("youtube")}
          >
            InnerTube &amp; Stream
          </button>
          <button
            class={`nav-item ${activeTab() === "home" ? "active" : ""}`}
            onClick={() => setActiveTab("home")}
          >
            Runtime Status
          </button>
        </div>

        <div class="nav-group">
          <div class="nav-label">Audio Engine &amp; DSP</div>
          <button
            class={`nav-item ${activeTab() === "audio" ? "active" : ""}`}
            onClick={() => setActiveTab("audio")}
          >
            WASAPI, EQ &amp; Signal Chain
          </button>
          <button
            class={`nav-item ${activeTab() === "poc" ? "active" : ""}`}
            onClick={() => setActiveTab("poc")}
          >
            Local Audio &amp; Video Proxy
          </button>
        </div>
      </aside>

      <main class="astra-main">
        <Show when={activeTab() === "youtube"}>
          <div class="header-row">
            <div>
              <h1>YouTube Music (Native Rust Engine)</h1>
              <p class="subtitle">
                Cari lagu YouTube Music dan putar langsung lewat pipeline Rust `symphonia` → DSP → WASAPI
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
              <h2>2. Player Client &amp; Session</h2>
              <div class="input-row">
                <input
                  class="input"
                  placeholder="YouTube videoId"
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
                  each={["auto", "vision_os", "web_remix", "android_vr", "ios"] as PlayerClientProfile[]}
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
                      {profile === "auto"
                        ? "AUTO (Smart)"
                        : profile === "vision_os"
                          ? "VISIONOS"
                          : profile.toUpperCase()}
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
                  </div>
                )}
              </Show>
            </div>

            <div class="card">
              <h2>3. Stream &amp; Music Video</h2>
              <Show
                when={resolved()}
                fallback={
                  <p class="subtitle">
                    Pilih lagu dari hasil pencarian — audio langsung diputar oleh Rust WASAPI engine.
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
                      <div class="kv-key">Audio Engine</div>
                      <div class="kv-val">
                        {audioState()?.isBuffering
                          ? "Buffering..."
                          : audioState()?.isPlaying
                            ? `${audioState()?.sourceCodec ?? "Decoding"} (${audioState()?.effectiveMode})`
                            : "Idle"}
                      </div>
                    </div>

                    <Show when={res().player.playabilityReason}>
                      {(reason) => <div class="error-text">{reason()}</div>}
                    </Show>
                    <Show when={audioState()?.lastError}>
                      {(err) => <div class="error-text">{err()}</div>}
                    </Show>

                    <div class="format-pill-list">
                      <For each={res().player.audioFormats.slice(0, 4)}>
                        {(fmt) => (
                          <span class="format-pill">
                            itag {fmt.itag} · {fmt.mimeType.split(";")[0]} ·{" "}
                            {fmt.bitrate ? `${Math.round(fmt.bitrate / 1000)} kbps` : "?"}
                          </span>
                        )}
                      </For>
                    </div>

                    <Show when={res().proxiedVideoUrl}>
                      {(src) => (
                        <video
                          class="video-preview"
                          controls
                          muted
                          src={src()}
                          onError={(e) =>
                            setMediaError(
                              `Video preview error code: ${e.currentTarget.error?.code ?? "unknown"}`,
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

        <Show when={activeTab() === "audio"}>
          <div class="header-row">
            <div>
              <h1>Windows Audio Output, Signal Chain &amp; 10-Band EQ</h1>
              <p class="subtitle">
                Rust `symphonia` → lock-free `ringbuf` → WASAPI Shared / Exclusive + Parametric EQ
              </p>
            </div>
          </div>

          <div class="grid-two">
            <div class="card">
              <h2>Output Mode &amp; Device</h2>
              <div class="input-row">
                <For each={["shared", "wasapi_exclusive", "asio"] as AudioOutputMode[]}>
                  {(mode) => (
                    <button
                      class="dock-btn"
                      style={
                        outputMode() === mode
                          ? { "border-color": "#fa2d48", background: "rgba(250,45,72,0.18)" }
                          : {}
                      }
                      onClick={() => handleSelectOutput(selectedDeviceName(), mode)}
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
                Perubahan mode berlaku saat track berikutnya dimulai (atau tekan Resolve &amp; Play ulang).
              </p>
              <div class="device-list">
                <For each={devices()}>
                  {(dev) => (
                    <div
                      class={`device-row ${selectedDeviceName() === dev.name ? "selected" : ""}`}
                      onClick={() => handleSelectOutput(dev.name, outputMode())}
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

            <div class="card">
              <h2>Live Signal Chain Diagnostics</h2>
              <Show
                when={audioState()}
                fallback={<p class="subtitle">Belum ada audio aktif.</p>}
              >
                {(st) => (
                  <div class="kv-list">
                    <div class="kv-key">Source</div>
                    <div class="kv-val">
                      {st().sourceCodec ?? "-"} ·{" "}
                      {st().sourceSampleRateHz ? `${st().sourceSampleRateHz} Hz` : "-"} ·{" "}
                      {st().sourceBitsPerSample ? `${st().sourceBitsPerSample}-bit` : "float"}
                    </div>
                    <div class="kv-key">Output</div>
                    <div class="kv-val">
                      {st().effectiveMode} ·{" "}
                      {st().outputSampleRateHz ? `${st().outputSampleRateHz} Hz` : "-"} ·{" "}
                      {st().outputBitsPerSample ? `${st().outputBitsPerSample}-bit` : "-"}
                    </div>
                    <div class="kv-key">Device</div>
                    <div class="kv-val">{st().deviceName ?? selectedDeviceName() ?? "-"}</div>
                    <div class="kv-key">Bit-Perfect</div>
                    <div class="kv-val">
                      {st().bitPerfectActive
                        ? "ACTIVE (DSP Bypassed & Unresampled)"
                        : st().bitPerfectRequested
                          ? "Requested (butuh WASAPI Exclusive + rate cocok + vol 100%)"
                          : "Off"}
                    </div>
                    <div class="kv-key">Resampling</div>
                    <div class="kv-val">{st().resampling ? "Yes (Catmull-Rom)" : "No (1:1)"}</div>
                    <div class="kv-key">Loudness Gain</div>
                    <div class="kv-val">{st().loudnessGainDb.toFixed(2)} dB</div>
                    <Show when={st().fallbackReason}>
                      {(r) => (
                        <>
                          <div class="kv-key">Fallback</div>
                          <div class="error-text">{r()}</div>
                        </>
                      )}
                    </Show>
                  </div>
                )}
              </Show>
            </div>
          </div>

          <div class="card">
            <div class="header-row">
              <h2>10-Band Parametric EQ &amp; DSP</h2>
              <div class="input-row">
                <For each={Object.keys(EQ_PRESETS)}>
                  {(presetName) => (
                    <button
                      class="dock-btn"
                      onClick={() => {
                        const p = EQ_PRESETS[presetName];
                        pushDspUpdate({
                          ...dsp(),
                          eqEnabled: presetName !== "Flat" ? true : dsp().eqEnabled,
                          preampDb: p.preamp,
                          bandGainsDb: [...p.bands],
                        });
                      }}
                    >
                      {presetName}
                    </button>
                  )}
                </For>
              </div>
            </div>

            <div class="input-row" style={{ "flex-wrap": "wrap", gap: "16px" }}>
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  checked={dsp().eqEnabled}
                  disabled={dsp().bitPerfect}
                  onChange={(e) =>
                    pushDspUpdate({ ...dsp(), eqEnabled: e.currentTarget.checked })
                  }
                />
                Enable 10-Band EQ
              </label>
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  checked={dsp().spatialEnabled}
                  disabled={dsp().bitPerfect}
                  onChange={(e) =>
                    pushDspUpdate({ ...dsp(), spatialEnabled: e.currentTarget.checked })
                  }
                />
                Spatial Audio (Crossfeed)
              </label>
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  checked={dsp().loudnessNormEnabled}
                  disabled={dsp().bitPerfect}
                  onChange={(e) =>
                    pushDspUpdate({ ...dsp(), loudnessNormEnabled: e.currentTarget.checked })
                  }
                />
                Loudness Normalization (-14 LUFS)
              </label>
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  checked={dsp().bitPerfect}
                  onChange={(e) =>
                    pushDspUpdate({
                      ...dsp(),
                      bitPerfect: e.currentTarget.checked,
                      volume: e.currentTarget.checked ? 1.0 : dsp().volume,
                    })
                  }
                />
                Bit-Perfect Mode (Bypass DSP &amp; Lock 100%)
              </label>
            </div>

            <div class="eq-grid">
              <For each={EQ_LABELS}>
                {(label, idx) => (
                  <div class="eq-band">
                    <div class="eq-val">
                      {dsp().bandGainsDb[idx()].toFixed(1)} dB
                    </div>
                    <div class="eq-slider-wrap">
                      <input
                        class="eq-slider"
                        type="range"
                        min="-12"
                        max="12"
                        step="0.5"
                        disabled={!dsp().eqEnabled || dsp().bitPerfect}
                        value={dsp().bandGainsDb[idx()]}
                        onInput={(e) => {
                          const nextBands = [...dsp().bandGainsDb];
                          nextBands[idx()] = Number(e.currentTarget.value);
                          pushDspUpdate({ ...dsp(), bandGainsDb: nextBands });
                        }}
                      />
                    </div>
                    <div class="eq-freq">{label} Hz</div>
                  </div>
                )}
              </For>
            </div>
          </div>
        </Show>

        <Show when={activeTab() === "poc"}>
          <div class="header-row">
            <div>
              <h1>Local Audio Playback &amp; Video Proxy</h1>
              <p class="subtitle">
                Putar file FLAC / ALAC / MP3 / Opus / WAV lokal langsung lewat Rust WASAPI engine
              </p>
            </div>
          </div>

          <div class="grid-two">
            <div class="card">
              <h2>File Audio Lokal (Symphonia → WASAPI)</h2>
              <form class="input-row" onSubmit={handleProbeAudio}>
                <input
                  class="input"
                  placeholder="E:\Music\track.flac"
                  value={audioPath()}
                  onInput={(e) => setAudioPath(e.currentTarget.value)}
                />
                <button class="dock-btn" type="submit">
                  Probe
                </button>
                <button class="btn" type="button" onClick={handlePlayLocalFile}>
                  Play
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

        <Show when={activeTab() === "home"}>
          <div class="header-row">
            <div>
              <h1>BitChord Rust Edition</h1>
              <p class="subtitle">
                Tauri v2 + SolidJS + Native Windows Mica &amp; Rust Audio Pipeline (Fase 1)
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
      </main>

      <footer class="astra-dock">
        <div class="dock-track">
          <div class="dock-art">BC</div>
          <div>
            <div class="device-name">{nowPlayingTitle()}</div>
            <div class="device-meta">{nowPlayingSub()}</div>
          </div>
        </div>

        <div class="dock-center">
          <div class="dock-controls">
            <button
              class="btn"
              disabled={!audioState()?.isPlaying}
              onClick={handleTogglePlayPause}
            >
              {audioState()?.isPaused ? "Resume" : audioState()?.isPlaying ? "Pause" : "Play"}
            </button>
            <button
              class="dock-btn"
              disabled={!audioState()?.isPlaying}
              onClick={() => audioStop()}
            >
              Stop
            </button>
          </div>

          <div class="scrubber-row">
            <span class="time-text">{formatMs(audioState()?.positionMs)}</span>
            <input
              class="scrubber"
              type="range"
              min="0"
              max={audioState()?.durationMs ?? 1000}
              value={audioState()?.positionMs ?? 0}
              disabled={!audioState()?.isPlaying || !audioState()?.durationMs}
              onChange={(e) => audioSeekMs(Number(e.currentTarget.value))}
            />
            <span class="time-text">{formatMs(audioState()?.durationMs)}</span>
          </div>
        </div>

        <div class="dock-meta" style={{ display: "flex", "align-items": "center", gap: "10px" }}>
          <span>Vol {Math.round(dsp().volume * 100)}%</span>
          <input
            class="vol-slider"
            type="range"
            min="0"
            max="1"
            step="0.01"
            disabled={dsp().bitPerfect}
            value={dsp().volume}
            onInput={(e) => pushDspUpdate({ ...dsp(), volume: Number(e.currentTarget.value) })}
          />
        </div>
      </footer>
    </div>
  );
}
