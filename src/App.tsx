import { For, Show, createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { FullscreenPlayer, type FullscreenLayoutMode } from "./components/FullscreenPlayer";
import {
  BitChordLogoIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DatabaseIcon,
  DownloadIcon,
  ExpandIcon,
  FungChordLogoIcon,
  GaugeIcon,
  GlobeIcon,
  HistoryIcon,
  HomeIcon,
  InfoCircleIcon,
  LibraryStackIcon,
  LocalShelfIcon,
  LyricsIcon,
  MoodBlueIcon,
  MoodEnergyIcon,
  MoodFocusIcon,
  MoodRelaxIcon,
  MoodSparkleIcon,
  NewGridIcon,
  NextIcon,
  PaletteBrushIcon,
  PauseIcon,
  PlayCircleIcon,
  PlayIcon,
  PlusIcon,
  PrevIcon,
  PuzzleIcon,
  QueueIcon,
  RadioIcon,
  RefreshIcon,
  SearchIcon,
  SettingsIcon,
  ShuffleIcon,
  SlidersIcon,
  SmartphoneIcon,
  SpeakerIcon,
  SpotifyIcon,
  StarIcon,
  UserIcon,
  UsersGroupIcon,
  VolumeIcon,
  WifiWaveIcon,
} from "./components/Icons";
import { LyricsView } from "./components/LyricsView";
import {
  ImportSpotifyModal,
  NewPlaylistModal,
  QuickSearchModal,
  ShortcutsModal,
} from "./components/Modals";
import { TrackArt } from "./components/TrackArt";
import { type RgbColor, extractDominantColor, formatMs } from "./lib/artwork";
import {
  type ArtistPageResult,
  type AudioDeviceInfo,
  type AudioOutputMode,
  type AudioPipelineState,
  type DspSettings,
  type EngineStatus,
  type HomeShelf,
  type LyricsResult,
  type MoodGenreSection,
  type MoodGenreTile,
  type PlayerClientProfile,
  type SearchFilter,
  type SearchSuggestionsResult,
  type SearchTrackResult,
  type TrackProbeResult,
  type YtResolvedPlayback,
  audioGetDsp,
  audioGetState,
  audioPause,
  audioPlayFile,
  audioPlayUrl,
  audioResume,
  audioSeekMs,
  audioSetOutputConfig,
  audioStop,
  audioUpdateDsp,
  fetchArtworkDataUrl,
  getEngineStatus,
  listAudioDevices,
  lyricsGet,
  probeLocalAudio,
  setWindowTheme,
  ytBrowseCategoryTracks,
  ytCompleteSignin,
  ytGetArtistPage,
  ytGetHomeShelves,
  ytGetMoodsAndGenres,
  ytGetSearchSuggestions,
  ytGetUpNext,
  ytOpenSignin,
  ytResolveAndProxy,
  ytSearchSongs,
  ytSessionStatus,
  ytSignout,
} from "./lib/tauri";
import "./styles/astra.css";

type NavPage =
  | "home"
  | "explore"
  | "search"
  | "artist"
  | "radio"
  | "library"
  | "history"
  | "downloads"
  | "local"
  | "audio"
  | "settings";

type AstraTheme = "dark" | "pitch_black" | "light";
type SidePanelTab = "queue" | "lyrics";
type LibraryTab = "playlists" | "albums" | "artists" | "subscriptions";
type LibrarySort = "default" | "az" | "plays";

interface LocalPlaylist {
  id: string;
  name: string;
  subtitle: string;
  tracks: SearchTrackResult[];
}

interface ListenStats {
  totalSecs: number;
  totalPlays: number;
  artists: Record<string, { plays: number; secs: number }>;
  songs: Record<
    string,
    {
      videoId: string;
      title: string;
      artist: string;
      thumbnailUrl: string | null;
      plays: number;
      secs: number;
    }
  >;
}

const EQ_BAND_LABELS = ["32", "64", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Warm Bass": [4.5, 4, 2.5, 1, 0, -0.5, 0, 1, 1.5, 1],
  "Vocal Clarity": [-2, -1, 0, 1.5, 3, 3.5, 2.5, 1.5, 0.5, 0],
  Electronic: [5, 4, 1.5, 0, -1, 1, 2.5, 3.5, 4, 3.5],
};

const STARTER_PICKS: SearchTrackResult[] = [
  {
    videoId: "7_lZzb13nGw",
    title: "Sambutlah",
    artist: "The Jeblogs",
    duration: "5:02",
    thumbnailUrl: "https://i.ytimg.com/vi/7_lZzb13nGw/hqdefault.jpg",
  },
  {
    videoId: "dQw4w9WgXcQ",
    title: "Never Gonna Give You Up",
    artist: "Rick Astley",
    duration: "3:33",
    thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  },
  {
    videoId: "5qap5aO4i9A",
    title: "lofi hip hop radio",
    artist: "Lofi Girl",
    duration: "Live",
    thumbnailUrl: "https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg",
  },
];

const INITIAL_AUDIO_STATE: AudioPipelineState = {
  isPlaying: false,
  isPaused: false,
  isBuffering: false,
  title: null,
  artist: null,
  positionMs: 0,
  durationMs: null,
  sourceCodec: null,
  sourceSampleRateHz: null,
  sourceChannels: null,
  sourceBitsPerSample: null,
  sourceIsLossless: null,
  outputSampleRateHz: null,
  outputBitsPerSample: null,
  outputIsFloat: null,
  deviceName: null,
  requestedMode: "shared",
  effectiveMode: "shared",
  bitPerfectRequested: false,
  bitPerfectActive: false,
  dspBypass: false,
  resampling: false,
  loudnessGainDb: 0,
  fallbackReason: null,
  lastError: null,
};

function parseDurationHintMs(duration?: string | null): number | null {
  if (!duration) return null;
  const parts = duration.trim().split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
  if (parts.length === 3) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  return null;
}

function greetingText(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good Morning";
  if (hr < 18) return "Good Afternoon";
  return "Good Evening";
}

function loadInitialHistory(): SearchTrackResult[] {
  try {
    return JSON.parse(localStorage.getItem("bitchord_history") || "[]");
  } catch {
    return [];
  }
}

function loadInitialPlaylists(): LocalPlaylist[] {
  try {
    return JSON.parse(localStorage.getItem("bitchord_playlists") || "[]");
  } catch {
    return [];
  }
}

function loadInitialStats(): ListenStats {
  try {
    const parsed = JSON.parse(localStorage.getItem("bitchord_listen_stats") || "null");
    if (parsed && typeof parsed.totalSecs === "number") return parsed;
  } catch {
    // fallback empty
  }
  return { totalSecs: 0, totalPlays: 0, artists: {}, songs: {} };
}

function loadInitialSearchQueries(): string[] {
  try {
    return JSON.parse(localStorage.getItem("bitchord_search_queries") || "[]");
  } catch {
    return [];
  }
}

interface SubscribedArtist {
  browseId: string;
  name: string;
  avatarUrl: string | null;
}

function loadInitialSubscribedArtists(): SubscribedArtist[] {
  try {
    return JSON.parse(localStorage.getItem("bitchord_subscribed_artists") || "[]");
  } catch {
    return [];
  }
}

export function App() {
  // Navigation & Theme
  const [page, setPage] = createSignal<NavPage>("home");
  const [navHistory, setNavHistory] = createSignal<NavPage[]>(["home"]);
  const [navIndex, setNavIndex] = createSignal(0);
  const [sidebarCollapsed, setSidebarCollapsed] = createSignal(
    localStorage.getItem("bitchord_sidebar_collapsed") === "1"
  );
  const [playlistsOpen, setPlaylistsOpen] = createSignal(true);
  const [theme, setTheme] = createSignal<AstraTheme>(
    (localStorage.getItem("bitchord_theme") as AstraTheme) || "dark"
  );

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("bitchord_sidebar_collapsed", next ? "1" : "0");
      return next;
    });
  };

  // Side Panel & Fullscreen Now Playing
  const [sidePanelOpen, setSidePanelOpen] = createSignal(false);
  const [sidePanelTab, setSidePanelTab] = createSignal<SidePanelTab>("queue");
  const [fullscreenOpen, setFullscreenOpen] = createSignal(false);
  const [fullscreenLayout, setFullscreenLayout] =
    createSignal<FullscreenLayoutMode>("classic");

  // Modals
  const [quickSearchOpen, setQuickSearchOpen] = createSignal(false);
  const [shortcutsOpen, setShortcutsOpen] = createSignal(false);
  const [newPlaylistOpen, setNewPlaylistOpen] = createSignal(false);
  const [importPlaylistOpen, setImportPlaylistOpen] = createSignal(false);

  // Library UI State & Listening Stats
  const [libraryTab, setLibraryTab] = createSignal<LibraryTab>("playlists");
  const [libraryFilter, setLibraryFilter] = createSignal("");
  const [librarySort, setLibrarySort] = createSignal<LibrarySort>("default");
  const [playlists, setPlaylists] = createSignal<LocalPlaylist[]>(loadInitialPlaylists());
  const [selectedPlaylistId, setSelectedPlaylistId] = createSignal<string | null>(null);
  const [listenStats, setListenStats] = createSignal<ListenStats>(loadInitialStats());

  // Discovery / Search / History
  const [homeShelves, setHomeShelves] = createSignal<HomeShelf[]>([]);
  const [homeLoading, setHomeLoading] = createSignal(false);
  const [exploreShelves, setExploreShelves] = createSignal<HomeShelf[]>([]);
  const [exploreLoading, setExploreLoading] = createSignal(false);
  const [moodSections, setMoodSections] = createSignal<MoodGenreSection[]>([]);
  const [moodsLoading, setMoodsLoading] = createSignal(false);
  const [accountFrequentTracks, setAccountFrequentTracks] = createSignal<SearchTrackResult[]>([]);
  const [activeCategoryTitle, setActiveCategoryTitle] = createSignal<string | null>(null);
  const [searchQuery, setSearchQuery] = createSignal("");
  const [searchFilter, setSearchFilter] = createSignal<SearchFilter>("all");
  const [searchResults, setSearchResults] = createSignal<SearchTrackResult[]>([]);
  const [searchLoading, setSearchLoading] = createSignal(false);
  const [searchFocused, setSearchFocused] = createSignal(false);
  const [searchQueryHistory, setSearchQueryHistory] = createSignal<string[]>(
    loadInitialSearchQueries()
  );
  const [liveSuggestions, setLiveSuggestions] = createSignal<SearchSuggestionsResult>({
    queries: [],
    items: [],
  });
  const [suggestionsLoading, setSuggestionsLoading] = createSignal(false);
  const [artistData, setArtistData] = createSignal<ArtistPageResult | null>(null);
  const [artistLoading, setArtistLoading] = createSignal(false);
  const [artistOriginTab, setArtistOriginTab] = createSignal<NavPage>("search");
  const [artistDominantRgb, setArtistDominantRgb] = createSignal<RgbColor | null>(null);
  const [settingsSearch, setSettingsSearch] = createSignal("");
  const [settingsSection, setSettingsSection] = createSignal<string | null>(null);
  const [directSourceStream, setDirectSourceStream] = createSignal(true);
  const [autoAdvanceEnabled, setAutoAdvanceEnabled] = createSignal(true);
  const [explicitContentAllowed, setExplicitContentAllowed] = createSignal(true);
  const [appLanguage, setAppLanguage] = createSignal("English");
  const [subscribedArtists, setSubscribedArtists] = createSignal<SubscribedArtist[]>(
    loadInitialSubscribedArtists()
  );
  const [historyTracks, setHistoryTracks] = createSignal<SearchTrackResult[]>(
    loadInitialHistory()
  );

  // Playback, Queue & Lyrics
  const [currentTrack, setCurrentTrack] = createSignal<SearchTrackResult | null>(null);
  const [queue, setQueue] = createSignal<SearchTrackResult[]>([]);
  const [playedStack, setPlayedStack] = createSignal<SearchTrackResult[]>([]);
  const [resolvingTrack, setResolvingTrack] = createSignal(false);
  const [resolvedPlayback, setResolvedPlayback] =
    createSignal<YtResolvedPlayback | null>(null);
  const [lyrics, setLyrics] = createSignal<LyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = createSignal(false);

  // Engine & Audio State
  const [engineStatus, setEngineStatus] = createSignal<EngineStatus | null>(null);
  const [audioState, setAudioState] =
    createSignal<AudioPipelineState>(INITIAL_AUDIO_STATE);
  const [devices, setDevices] = createSignal<AudioDeviceInfo[]>([]);
  const [selectedDevice, setSelectedDevice] = createSignal<string | null>(null);
  const [outputMode, setOutputMode] = createSignal<AudioOutputMode>("shared");
  const [dsp, setDsp] = createSignal<DspSettings>({
    volume: 1,
    muted: false,
    bitPerfect: false,
    eqEnabled: false,
    preampDb: 0,
    bandGainsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    spatialEnabled: false,
    loudnessNormEnabled: true,
    targetLufs: -14,
  });

  // Local Files & YouTube Session
  const [localPath, setLocalPath] = createSignal("");
  const [probeResult, setProbeResult] = createSignal<TrackProbeResult | null>(null);
  const [statusError, setStatusError] = createSignal("");
  const [ytSignedIn, setYtSignedIn] = createSignal(false);
  const [ytAccountName, setYtAccountName] = createSignal<string | null>(null);
  const [ytAccountAvatar, setYtAccountAvatar] = createSignal<string | null>(null);
  const [ytSigninAwaiting, setYtSigninAwaiting] = createSignal(false);
  const [clientProfile, setClientProfile] =
    createSignal<PlayerClientProfile>("auto");
  const [usePoToken, setUsePoToken] = createSignal(false);

  let prevWasPlaying = false;
  let manualStopLock = false;
  let advancingAuto = false;
  let retriedWebRemixForVideoId: string | null = null;
  let suggestionTimer: number | undefined;
  let suggestionReqSeq = 0;

  const saveSearchQueryHistory = (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    const next = [
      clean,
      ...searchQueryHistory().filter((item) => item.toLowerCase() !== clean.toLowerCase()),
    ].slice(0, 15);
    setSearchQueryHistory(next);
    localStorage.setItem("bitchord_search_queries", JSON.stringify(next));
  };

  const removeSearchQueryHistory = (q: string) => {
    const next = searchQueryHistory().filter(
      (item) => item.toLowerCase() !== q.toLowerCase()
    );
    setSearchQueryHistory(next);
    localStorage.setItem("bitchord_search_queries", JSON.stringify(next));
  };

  const handleSearchInput = (val: string) => {
    setSearchQuery(val);
    setSearchFocused(true);
    if (!val.trim() && !activeCategoryTitle()) {
      setSearchResults([]);
    }
    if (suggestionTimer !== undefined) {
      window.clearTimeout(suggestionTimer);
    }
    const trimmed = val.trim();
    if (!trimmed) {
      suggestionReqSeq += 1;
      setSuggestionsLoading(false);
      setLiveSuggestions({ queries: [], items: [] });
      return;
    }
    // Debounce 260ms before requesting live suggestions from YouTube Music
    setSuggestionsLoading(true);
    suggestionTimer = window.setTimeout(async () => {
      const mySeq = ++suggestionReqSeq;
      try {
        const res = await ytGetSearchSuggestions(trimmed);
        if (mySeq === suggestionReqSeq) {
          setLiveSuggestions(res);
        }
      } catch {
        if (mySeq === suggestionReqSeq) {
          setLiveSuggestions({ queries: [], items: [] });
        }
      } finally {
        if (mySeq === suggestionReqSeq) {
          setSuggestionsLoading(false);
        }
      }
    }, 260);
  };

  const navigate = (next: NavPage) => {
    if (next === page()) return;
    const trimmed = navHistory().slice(0, navIndex() + 1);
    setNavHistory([...trimmed, next]);
    setNavIndex(trimmed.length);
    setPage(next);
  };

  const goBack = () => {
    const idx = navIndex();
    if (idx <= 0) return;
    setNavIndex(idx - 1);
    setPage(navHistory()[idx - 1]);
  };

  const goForward = () => {
    const idx = navIndex();
    if (idx >= navHistory().length - 1) return;
    setNavIndex(idx + 1);
    setPage(navHistory()[idx + 1]);
  };

  createEffect(() => {
    const t = theme();
    document.documentElement.setAttribute("data-theme", t);
    localStorage.setItem("bitchord_theme", t);
    setWindowTheme(t !== "light").catch(() => {});
  });

  const loadHome = async () => {
    setHomeLoading(true);
    try {
      const shelves = await ytGetHomeShelves("FEmusic_home");
      setHomeShelves(shelves);
    } catch (e) {
      setStatusError(String(e));
    } finally {
      setHomeLoading(false);
    }
  };

  const loadExplore = async () => {
    setExploreLoading(true);
    try {
      const shelves = await ytGetHomeShelves("FEmusic_explore");
      setExploreShelves(shelves);
    } catch (e) {
      setStatusError(String(e));
    } finally {
      setExploreLoading(false);
    }
  };

  const loadSearchBrowse = async (signedInOverride?: boolean) => {
    setMoodsLoading(true);
    const isSigned = signedInOverride ?? ytSignedIn();
    try {
      const [sections, accountHist] = await Promise.all([
        ytGetMoodsAndGenres(),
        isSigned
          ? ytGetHomeShelves("FEmusic_history").catch(() => [] as HomeShelf[])
          : Promise.resolve([] as HomeShelf[]),
      ]);
      setMoodSections(sections);
      if (isSigned) {
        const flat = accountHist.flatMap((s) => s.items);
        setAccountFrequentTracks(flat);
      } else {
        setAccountFrequentTracks([]);
      }
    } catch {
      // Keep existing cached sections on transient network errors
    } finally {
      setMoodsLoading(false);
    }
  };

  const runSearch = async (filterOverride?: SearchFilter) => {
    const q = searchQuery().trim();
    if (!q) {
      setSearchResults([]);
      setActiveCategoryTitle(null);
      return;
    }
    saveSearchQueryHistory(q);
    setSearchFocused(false);
    const activeFilter = filterOverride ?? searchFilter();
    setActiveCategoryTitle(null);
    setSearchLoading(true);
    try {
      const hits = await ytSearchSongs(q, activeFilter);
      setSearchResults(hits);
    } catch (e) {
      setStatusError(String(e));
    } finally {
      setSearchLoading(false);
    }
  };

  const toggleArtistSubscription = (artist: SubscribedArtist) => {
    const exists = subscribedArtists().some((a) => a.browseId === artist.browseId);
    const next = exists
      ? subscribedArtists().filter((a) => a.browseId !== artist.browseId)
      : [artist, ...subscribedArtists()];
    setSubscribedArtists(next);
    localStorage.setItem("bitchord_subscribed_artists", JSON.stringify(next));
  };

  const openArtistPage = async (
    browseId?: string | null,
    fallbackName?: string,
    fallbackAvatar?: string | null
  ) => {
    setSearchFocused(false);
    const curPage = page();
    if (curPage !== "artist") {
      setArtistOriginTab(curPage);
    }
    navigate("artist");
    setArtistLoading(true);
    setArtistDominantRgb(null);
    setArtistData({
      browseId: browseId || "",
      name: fallbackName || "Artist",
      avatarUrl: fallbackAvatar ?? null,
      bannerUrl: fallbackAvatar ?? null,
      subscribers: null,
      monthlyListeners: null,
      description: null,
      topSongs: [],
      shelves: [],
    });

    if (fallbackAvatar) {
      void extractDominantColor(fallbackAvatar, fetchArtworkDataUrl).then((rgb) => {
        if (rgb) setArtistDominantRgb(rgb);
      });
    }

    try {
      if (browseId) {
        const res = await ytGetArtistPage(browseId);
        // If InnerTube header only returned a wide banner (no separate square foreground), prefer square search avatar
        const hasDedicatedForeground =
          Boolean(res.avatarUrl) && res.avatarUrl !== res.bannerUrl;
        const resolvedAvatar = hasDedicatedForeground
          ? res.avatarUrl!
          : fallbackAvatar || res.avatarUrl || null;
        const resolvedBanner = res.bannerUrl || resolvedAvatar;

        setArtistData({
          ...res,
          name: res.name !== "Artist" ? res.name : fallbackName || res.name,
          avatarUrl: resolvedAvatar,
          bannerUrl: resolvedBanner,
        });
        const sampleSrc = resolvedAvatar || resolvedBanner;
        if (sampleSrc) {
          void extractDominantColor(sampleSrc, fetchArtworkDataUrl).then((rgb) => {
            if (rgb) setArtistDominantRgb(rgb);
          });
        }
      } else if (fallbackName) {
        const hits = await ytSearchSongs(fallbackName, "all");
        const thumb = fallbackAvatar ?? hits[0]?.thumbnailUrl ?? null;
        setArtistData({
          browseId: "",
          name: fallbackName,
          avatarUrl: thumb,
          bannerUrl: thumb,
          subscribers: null,
          monthlyListeners: null,
          description: null,
          topSongs: hits.filter((h) => Boolean(h.videoId)).slice(0, 9),
          shelves: [],
        });
        if (thumb) {
          void extractDominantColor(thumb, fetchArtworkDataUrl).then((rgb) => {
            if (rgb) setArtistDominantRgb(rgb);
          });
        }
      }
    } catch (e) {
      setStatusError(String(e));
    } finally {
      setArtistLoading(false);
    }
  };

  const openSearchItem = async (item: SearchTrackResult) => {
    saveSearchQueryHistory(item.title);
    setSearchFocused(false);
    if (
      item.kind === "artist" ||
      (!item.videoId && item.browseId && item.browseId.startsWith("UC"))
    ) {
      await openArtistPage(item.browseId, item.title, item.thumbnailUrl);
      return;
    }
    await playTrack(item);
  };

  const openMoodGenreTile = async (tile: MoodGenreTile) => {
    setSearchQuery("");
    setActiveCategoryTitle(tile.title);
    setSearchLoading(true);
    try {
      const hits = await ytBrowseCategoryTracks(tile.browseId, tile.params, tile.title);
      setSearchResults(hits);
    } catch (e) {
      setStatusError(String(e));
    } finally {
      setSearchLoading(false);
    }
  };

  const pushHistory = (track: SearchTrackResult) => {
    const next = [
      track,
      ...historyTracks().filter((t) => t.videoId !== track.videoId),
    ].slice(0, 40);
    setHistoryTracks(next);
    localStorage.setItem("bitchord_history", JSON.stringify(next));

    // Increment real play count in local listening stats
    const cur = listenStats();
    const artistKey = track.artist.replace(/\s*-\s*Topic$/i, "").trim() || "Unknown Artist";
    const prevArtist = cur.artists[artistKey] ?? { plays: 0, secs: 0 };
    const prevSong = cur.songs[track.videoId] ?? {
      videoId: track.videoId,
      title: track.title,
      artist: artistKey,
      thumbnailUrl: track.thumbnailUrl,
      plays: 0,
      secs: 0,
    };
    const updatedStats: ListenStats = {
      totalSecs: cur.totalSecs,
      totalPlays: cur.totalPlays + 1,
      artists: {
        ...cur.artists,
        [artistKey]: { plays: prevArtist.plays + 1, secs: prevArtist.secs },
      },
      songs: {
        ...cur.songs,
        [track.videoId]: {
          ...prevSong,
          thumbnailUrl: prevSong.thumbnailUrl || track.thumbnailUrl,
          plays: prevSong.plays + 1,
        },
      },
    };
    setListenStats(updatedStats);
    localStorage.setItem("bitchord_listen_stats", JSON.stringify(updatedStats));
  };

  const createPlaylist = (name: string, tracks: SearchTrackResult[] = [], subtitle = "Saved locally") => {
    const item: LocalPlaylist = {
      id: `pl-${Date.now()}`,
      name,
      subtitle,
      tracks,
    };
    const next = [item, ...playlists()];
    setPlaylists(next);
    localStorage.setItem("bitchord_playlists", JSON.stringify(next));
    setSelectedPlaylistId(item.id);
    return item;
  };

  const addTrackToPlaylist = (playlistId: string, track: SearchTrackResult) => {
    const next = playlists().map((pl) =>
      pl.id === playlistId && !pl.tracks.some((t) => t.videoId === track.videoId)
        ? { ...pl, tracks: [...pl.tracks, track] }
        : pl
    );
    setPlaylists(next);
    localStorage.setItem("bitchord_playlists", JSON.stringify(next));
  };

  const importPlaylistByQuery = async (name: string, rawQuery: string) => {
    const cleaned = rawQuery.includes("spotify.com") ? name : rawQuery;
    try {
      const hits = await ytSearchSongs(cleaned);
      createPlaylist(name, hits.slice(0, 12), "Imported mix");
    } catch {
      createPlaylist(name, [], "Imported playlist");
    }
  };

  const loadLyricsForTrack = async (track: SearchTrackResult, durMs?: number | null) => {
    setLyricsLoading(true);
    setLyrics(null);
    try {
      const res = await lyricsGet(
        track.title,
        track.artist,
        durMs ?? parseDurationHintMs(track.duration)
      );
      setLyrics(res);
    } catch {
      setLyrics(null);
    } finally {
      setLyricsLoading(false);
    }
  };

  const playTrack = async (
    track: SearchTrackResult,
    options?: { skipPrevPush?: boolean; keepQueue?: boolean }
  ) => {
    // Handle Album / Mix / Playlist cards that carry browseId or playlistId instead of a direct videoId
    if (!track.videoId && (track.browseId || track.playlistId)) {
      setResolvingTrack(true);
      setStatusError("");
      try {
        const targetBrowse =
          track.browseId ||
          (track.playlistId!.startsWith("VL")
            ? track.playlistId!
            : `VL${track.playlistId!}`);
        const list = await ytBrowseCategoryTracks(targetBrowse, null, track.title);
        if (list.length > 0) {
          setQueue(list.slice(1));
          await playTrack(list[0], { keepQueue: true });
          return;
        }
        setStatusError(`No playable tracks found inside "${track.title}"`);
      } catch (e) {
        setStatusError(String(e));
      } finally {
        setResolvingTrack(false);
      }
      return;
    }

    const previous = currentTrack();
    if (!options?.skipPrevPush && previous && previous.videoId !== track.videoId) {
      setPlayedStack((s) => [...s.slice(-24), previous]);
    }

    manualStopLock = true;
    setResolvingTrack(true);
    setStatusError("");
    setCurrentTrack(track);
    pushHistory(track);

    // Fetch LrcLib lyrics in parallel without blocking playback start
    void loadLyricsForTrack(track);

    // Fetch Up Next Radio queue in parallel unless caller explicitly keeps current queue slice
    if (!options?.keepQueue) {
      ytGetUpNext(track.videoId)
        .then((items) => {
          const filtered = items.filter((i) => i.videoId !== track.videoId);
          if (filtered.length > 0) setQueue(filtered);
        })
        .catch(() => {});
    }

    try {
      const resolved = await ytResolveAndProxy(
        track.videoId,
        clientProfile(),
        usePoToken()
      );
      setResolvedPlayback(resolved);

      const finalTrack: SearchTrackResult = {
        ...track,
        title: resolved.player.title || track.title,
        artist: resolved.player.author || track.artist,
      };
      setCurrentTrack(finalTrack);
      retriedWebRemixForVideoId = null;

      if (resolved.proxiedAudioUrl) {
        const bestAudio = resolved.player.audioFormats[0];
        const durationHint = resolved.player.lengthSeconds
          ? Number(resolved.player.lengthSeconds) * 1000
          : parseDurationHintMs(track.duration);
        const state = await audioPlayUrl(
          resolved.proxiedAudioUrl,
          finalTrack.title,
          finalTrack.artist,
          bestAudio?.loudnessDb ?? null,
          Number.isFinite(durationHint) ? durationHint : null
        );
        manualStopLock = false;
        setAudioState(state);
        if (state.lastError) setStatusError(state.lastError);
      } else {
        manualStopLock = false;
        setStatusError(
          resolved.player.playabilityReason ||
            `Stream unavailable (${resolved.player.playabilityStatus})`
        );
      }
    } catch (e) {
      manualStopLock = false;
      setStatusError(String(e));
    } finally {
      setResolvingTrack(false);
    }
  };

  const addToQueue = (track: SearchTrackResult) => {
    setQueue((prev) =>
      prev.some((q) => q.videoId === track.videoId) ? prev : [...prev, track]
    );
    setSidePanelOpen(true);
    setSidePanelTab("queue");
  };

  const playNextInQueue = async () => {
    const q = queue();
    if (q.length === 0) return;
    const [next, ...rest] = q;
    setQueue(rest);
    await playTrack(next, { keepQueue: rest.length > 0 });
  };

  const playPrevTrack = async () => {
    const stack = playedStack();
    if (stack.length === 0) {
      await audioSeekMs(0);
      return;
    }
    const prev = stack[stack.length - 1];
    setPlayedStack(stack.slice(0, -1));
    if (currentTrack()) {
      setQueue((q) => [currentTrack()!, ...q]);
    }
    await playTrack(prev, { skipPrevPush: true, keepQueue: true });
  };

  const togglePlayPause = async () => {
    const st = audioState();
    if (st.isPlaying && !st.isPaused) {
      setAudioState(await audioPause());
    } else if (st.isPlaying && st.isPaused) {
      setAudioState(await audioResume());
    } else if (currentTrack()) {
      await playTrack(currentTrack()!, { skipPrevPush: true, keepQueue: true });
    } else {
      await playTrack(STARTER_PICKS[0]);
    }
  };

  const applyDsp = async (patch: Partial<DspSettings>) => {
    const next = { ...dsp(), ...patch };
    setDsp(next);
    try {
      const saved = await audioUpdateDsp(next);
      setDsp(saved);
    } catch (e) {
      setStatusError(String(e));
    }
  };

  const applyOutputConfig = async (mode: AudioOutputMode, dev?: string | null) => {
    setOutputMode(mode);
    setSelectedDevice(dev ?? null);
    try {
      const next = await audioSetOutputConfig(mode, dev ?? null);
      setAudioState(next);
      if (next.lastError) setStatusError(next.lastError);
    } catch (e) {
      setStatusError(String(e));
    }
  };

  const startSignin = async () => {
    setStatusError("");
    try {
      await ytOpenSignin();
      setYtSigninAwaiting(true);
    } catch (e) {
      setStatusError(String(e));
    }
  };

  const finishSignin = async () => {
    try {
      const st = await ytCompleteSignin();
      setYtSignedIn(st.signedIn);
      setYtAccountName(st.accountName ?? null);
      setYtAccountAvatar(st.avatarUrl ?? null);
      setYtSigninAwaiting(false);
      void loadHome();
      void loadSearchBrowse(st.signedIn);
    } catch (e) {
      setStatusError(String(e));
    }
  };

  const signOutYt = async () => {
    const st = await ytSignout();
    setYtSignedIn(st.signedIn);
    setYtAccountName(null);
    setYtAccountAvatar(null);
    void loadHome();
    void loadSearchBrowse(false);
  };

  const openPanelTab = (tab: SidePanelTab) => {
    if (sidePanelOpen() && sidePanelTab() === tab) {
      setSidePanelOpen(false);
    } else {
      setSidePanelTab(tab);
      setSidePanelOpen(true);
    }
  };

  onMount(async () => {
    try {
      const [status, initialAudio, devList, dspCfg, ytSt] = await Promise.all([
        getEngineStatus(),
        audioGetState(),
        listAudioDevices(),
        audioGetDsp(),
        ytSessionStatus(),
      ]);
      setEngineStatus(status);
      setAudioState(initialAudio);
      setDevices(devList);
      setDsp(dspCfg);
      setYtSignedIn(ytSt.signedIn);
      setYtAccountName(ytSt.accountName ?? null);
      setYtAccountAvatar(ytSt.avatarUrl ?? null);
    } catch (e) {
      setStatusError(String(e));
    }

    void loadHome();
    void loadExplore();
    void loadSearchBrowse(ytSignedIn());

    let lastStatFlushAt = Date.now();
    let pendingSecs = 0;

    const timer = window.setInterval(async () => {
      try {
        const next = await audioGetState();
        const isActivelyPlaying = next.isPlaying && !next.isPaused;
        const finishedCleanly =
          prevWasPlaying && !next.isPlaying && !next.isPaused && !next.isBuffering;
        prevWasPlaying = isActivelyPlaying;
        setAudioState(next);

        if (isActivelyPlaying && !next.isBuffering) {
          pendingSecs += 0.28;
          const now = Date.now();
          if (now - lastStatFlushAt >= 3000 && pendingSecs >= 1) {
            const delta = Math.floor(pendingSecs);
            pendingSecs -= delta;
            lastStatFlushAt = now;
            const active = currentTrack();
            const cur = listenStats();
            const nextArtists = { ...cur.artists };
            const nextSongs = { ...cur.songs };
            if (active) {
              const aKey =
                active.artist.replace(/\s*-\s*Topic$/i, "").trim() || "Unknown Artist";
              const aPrev = nextArtists[aKey] ?? { plays: 1, secs: 0 };
              nextArtists[aKey] = { ...aPrev, secs: aPrev.secs + delta };
              const sPrev = nextSongs[active.videoId] ?? {
                videoId: active.videoId,
                title: active.title,
                artist: aKey,
                thumbnailUrl: active.thumbnailUrl,
                plays: 1,
                secs: 0,
              };
              nextSongs[active.videoId] = { ...sPrev, secs: sPrev.secs + delta };
            }
            const flushed: ListenStats = {
              totalSecs: cur.totalSecs + delta,
              totalPlays: cur.totalPlays,
              artists: nextArtists,
              songs: nextSongs,
            };
            setListenStats(flushed);
            localStorage.setItem("bitchord_listen_stats", JSON.stringify(flushed));
          }
        }

        if (next.lastError) {
          setStatusError(next.lastError);
          // Automatic fallback: if Auto resolved VISIONOS and stream URL got 403, retry once with WEB_REMIX + PoToken
          const active = currentTrack();
          const res = resolvedPlayback();
          if (
            clientProfile() === "auto" &&
            res?.player.clientUsed === "VISIONOS" &&
            active &&
            retriedWebRemixForVideoId !== active.videoId &&
            next.lastError.includes("403")
          ) {
            retriedWebRemixForVideoId = active.videoId;
            try {
              setResolvingTrack(true);
              const fallbackRes = await ytResolveAndProxy(
                active.videoId,
                "web_remix",
                true
              );
              setResolvedPlayback(fallbackRes);
              if (fallbackRes.proxiedAudioUrl) {
                setStatusError("");
                const dur = fallbackRes.player.lengthSeconds
                  ? Number(fallbackRes.player.lengthSeconds) * 1000
                  : parseDurationHintMs(active.duration);
                const retriedState = await audioPlayUrl(
                  fallbackRes.proxiedAudioUrl,
                  fallbackRes.player.title || active.title,
                  fallbackRes.player.author || active.artist,
                  fallbackRes.player.audioFormats[0]?.loudnessDb ?? null,
                  Number.isFinite(dur) ? dur : null
                );
                setAudioState(retriedState);
              }
            } finally {
              setResolvingTrack(false);
            }
          }
        }

        if (
          finishedCleanly &&
          !next.lastError &&
          !manualStopLock &&
          !advancingAuto &&
          autoAdvanceEnabled() &&
          queue().length > 0
        ) {
          advancingAuto = true;
          try {
            await playNextInQueue();
          } finally {
            advancingAuto = false;
          }
        }
      } catch {
        // Ignore transient poll glitches while audio worker switches
      }
    }, 280);

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickSearchOpen(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "b" || e.key === "\\")) {
        e.preventDefault();
        toggleSidebar();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "/") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
        e.preventDefault();
        openPanelTab("lyrics");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "u") {
        e.preventDefault();
        openPanelTab("queue");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "ArrowRight") {
        e.preventDefault();
        void playNextInQueue();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "ArrowLeft") {
        e.preventDefault();
        void playPrevTrack();
        return;
      }
      if (e.key === "Escape") {
        if (quickSearchOpen()) setQuickSearchOpen(false);
        else if (shortcutsOpen()) setShortcutsOpen(false);
        else if (fullscreenOpen()) setFullscreenOpen(false);
        return;
      }
      if (!isTyping && e.code === "Space") {
        e.preventDefault();
        void togglePlayPause();
        return;
      }
      if (!isTyping && (e.key.toLowerCase() === "f" || e.key === "F11")) {
        e.preventDefault();
        setFullscreenOpen((v) => !v);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
      window.clearInterval(timer);
      if (suggestionTimer !== undefined) window.clearTimeout(suggestionTimer);
      window.removeEventListener("keydown", onKeyDown);
    });
  });

  const pageTitle = () => {
    switch (page()) {
      case "home":
        return "Home";
      case "explore":
        return "New";
      case "search":
        return "Search";
      case "artist":
        return artistData()?.name || "Artist";
      case "radio":
        return "Radio";
      case "library":
        return "Library";
      case "history":
        return "History";
      case "downloads":
        return "Downloads";
      case "local":
        return "Local Music";
      case "audio":
        return "Audio Engine & DSP";
      case "settings":
        return "Settings";
    }
  };

  const renderShelfRow = (shelf: HomeShelf) => {
    let rowRef: HTMLDivElement | undefined;
    const titleLower = shelf.title.toLowerCase();
    const isMatrix =
      titleLower.includes("quick picks") ||
      titleLower.includes("song mixes") ||
      titleLower === "trending" ||
      titleLower.includes("trending songs");
    const isWideVideo =
      titleLower.includes("video") || titleLower.includes("listen together");

    if (isMatrix) {
      return (
        <section class="shelf-section">
          <div class="shelf-header">
            <h3>{shelf.title}</h3>
          </div>
          <div class="songs-matrix-grid">
            <For each={shelf.items.slice(0, 16)}>
              {(item) => {
                const isCurrent = () => currentTrack()?.videoId === item.videoId;
                return (
                  <div
                    classList={{ "matrix-song-row": true, active: isCurrent() }}
                    onClick={() => void playTrack(item)}
                  >
                    <TrackArt
                      class="row-thumb"
                      url={item.thumbnailUrl}
                      videoId={item.videoId}
                      title={item.title}
                      size={120}
                    />
                    <div class="row-text">
                      <div class="row-title">{item.title}</div>
                      <div class="row-sub">{item.artist}</div>
                    </div>
                    <button
                      type="button"
                      class="matrix-more-btn"
                      title="Add to Queue"
                      onClick={(e) => {
                        e.stopPropagation();
                        addToQueue(item);
                      }}
                    >
                      ···
                    </button>
                  </div>
                );
              }}
            </For>
          </div>
        </section>
      );
    }

    return (
      <section class="shelf-section">
        <div class="shelf-header">
          <h3>{shelf.title}</h3>
          <button
            type="button"
            class="shelf-scroll-btn"
            title="Scroll Right"
            onClick={() => rowRef?.scrollBy({ left: 420, behavior: "smooth" })}
          >
            <ChevronRightIcon size={15} />
          </button>
        </div>
        <div class="shelf-row" ref={rowRef}>
          <For each={shelf.items}>
            {(item) => {
              const isCurrent = () =>
                Boolean(item.videoId) && currentTrack()?.videoId === item.videoId;
              return (
                <div
                  classList={{
                    "track-card": true,
                    wide: isWideVideo,
                    playing: isCurrent(),
                  }}
                  onClick={() => void playTrack(item)}
                >
                  <div classList={{ "track-card-art-wrap": true, wide: isWideVideo }}>
                    <TrackArt
                      url={item.thumbnailUrl}
                      videoId={item.videoId}
                      title={item.title}
                      size={isWideVideo ? 480 : 360}
                    />
                    <button
                      type="button"
                      class="card-queue-btn"
                      title="Add to Queue"
                      onClick={(e) => {
                        e.stopPropagation();
                        addToQueue(item);
                      }}
                    >
                      <PlusIcon size={13} />
                    </button>
                    <div class="card-play-overlay">
                      <PlayIcon size={16} />
                    </div>
                  </div>
                  <div class="track-card-title">{item.title}</div>
                  <div class="track-card-sub">{item.subtitle || item.artist}</div>
                </div>
              );
            }}
          </For>
        </div>
      </section>
    );
  };

  const isOverlayHomePanel = () =>
    sidePanelOpen() && (page() === "home" || page() === "explore" || page() === "radio");

  const activeDurationMs = () =>
    audioState().durationMs ?? parseDurationHintMs(currentTrack()?.duration) ?? 0;

  return (
    <div classList={{ "astra-shell": true, "sidebar-collapsed": sidebarCollapsed() }}>
      {/* FungChord Left Sidebar */}
      <aside class="astra-sidebar">
        <div class="sidebar-brand">
          <button
            type="button"
            class="brand-left brand-mark-btn"
            onClick={() => (sidebarCollapsed() ? toggleSidebar() : navigate("home"))}
            title="FungChord"
          >
            <FungChordLogoIcon size={25} />
            <span class="brand-name">FungChord</span>
          </button>
          <button
            type="button"
            class="sidebar-collapse-btn"
            onClick={toggleSidebar}
            title={sidebarCollapsed() ? "Expand Sidebar (Ctrl+B)" : "Minimize Sidebar (Ctrl+B)"}
          >
            {sidebarCollapsed() ? <ChevronRightIcon size={15} /> : <ChevronLeftIcon size={15} />}
          </button>
        </div>

        <div class="sidebar-scroll">
          <div class="nav-section">
            <button
              type="button"
              classList={{
                "nav-item": true,
                active:
                  page() === "home" ||
                  (page() === "artist" && artistOriginTab() === "home"),
              }}
              title="Home"
              onClick={() => navigate("home")}
            >
              <HomeIcon /> <span class="nav-text">Home</span>
            </button>
            <button
              type="button"
              classList={{
                "nav-item": true,
                active:
                  page() === "explore" ||
                  (page() === "artist" && artistOriginTab() === "explore"),
              }}
              title="New"
              onClick={() => navigate("explore")}
            >
              <NewGridIcon /> <span class="nav-text">New</span>
            </button>
            <button
              type="button"
              classList={{
                "nav-item": true,
                active:
                  page() === "search" ||
                  (page() === "artist" && artistOriginTab() === "search"),
              }}
              title="Search (Ctrl+K for Quick Search)"
              onClick={() => navigate("search")}
            >
              <SearchIcon /> <span class="nav-text">Search</span>
            </button>
            <button
              type="button"
              classList={{ "nav-item": true, active: page() === "radio" }}
              title="Radio"
              onClick={() => navigate("radio")}
            >
              <RadioIcon /> <span class="nav-text">Radio</span>
            </button>
            <button
              type="button"
              classList={{
                "nav-item": true,
                active:
                  page() === "library" ||
                  (page() === "artist" && artistOriginTab() === "library"),
              }}
              title="Library"
              onClick={() => navigate("library")}
            >
              <LibraryStackIcon /> <span class="nav-text">Library</span>
            </button>
          </div>

          <div class="sidebar-divider" />

          <div class="nav-section">
            <button
              type="button"
              classList={{ "nav-item": true, active: page() === "history" }}
              title="History"
              onClick={() => navigate("history")}
            >
              <HistoryIcon /> <span class="nav-text">History</span>
            </button>
            <button
              type="button"
              classList={{ "nav-item": true, active: page() === "downloads" }}
              title="Downloads"
              onClick={() => navigate("downloads")}
            >
              <DownloadIcon /> <span class="nav-text">Downloads</span>
            </button>
            <button
              type="button"
              classList={{ "nav-item": true, active: page() === "local" }}
              title="Local Music"
              onClick={() => navigate("local")}
            >
              <LocalShelfIcon /> <span class="nav-text">Local Music</span>
            </button>
          </div>

          <div class="sidebar-divider" />

          <div class="playlists-block">
            <button
              type="button"
              class="playlists-header-btn"
              onClick={() => setPlaylistsOpen((v) => !v)}
            >
              <span>Playlists</span>
              <span classList={{ "playlists-chevron": true, closed: !playlistsOpen() }}>
                <ChevronDownIcon size={14} />
              </span>
            </button>
            <Show when={playlistsOpen()}>
              <Show
                when={playlists().length > 0}
                fallback={<p class="playlists-empty">Your playlists will appear here</p>}
              >
                <div class="sidebar-playlists-list">
                  <For each={playlists()}>
                    {(pl) => (
                      <button
                        type="button"
                        classList={{
                          "nav-item": true,
                          compact: true,
                          active: page() === "library" && selectedPlaylistId() === pl.id,
                        }}
                        onClick={() => {
                          setSelectedPlaylistId(pl.id);
                          setLibraryTab("playlists");
                          navigate("library");
                        }}
                      >
                        <span class="nav-text">{pl.name}</span>
                        <span class="sidebar-pl-count">{pl.tracks.length}</span>
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </Show>
          </div>
        </div>

        <div class="sidebar-footer">
          <button
            type="button"
            class="sidebar-account-btn"
            title={
              ytSignedIn()
                ? `${ytAccountName() || "Google"} · Account`
                : "Guest · Sign in or open Settings"
            }
            onClick={() => navigate("settings")}
          >
            <div class="sidebar-account-avatar">
              <Show
                when={ytSignedIn() && ytAccountAvatar()}
                fallback={<UserIcon size={16} />}
              >
                <img
                  src={ytAccountAvatar()!}
                  alt=""
                  referrerPolicy="no-referrer"
                />
              </Show>
            </div>
            <div class="sidebar-account-text">
              <div class="sidebar-account-name">
                {ytSignedIn() ? ytAccountName() || "Account" : "Guest"}
              </div>
              <div class="sidebar-account-sub">
                {ytSignedIn() ? "Account" : "Sign in"}
              </div>
            </div>
          </button>

          <button
            type="button"
            classList={{
              "nav-item": true,
              compact: true,
              active: page() === "settings" || page() === "audio",
            }}
            title="Settings"
            onClick={() => navigate("settings")}
          >
            <SettingsIcon /> <span class="nav-text">Settings</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area + Top Bar + Side Panel + Floating Dock */}
      <div class="astra-workspace">
        <header class="astra-topbar">
          <div class="topbar-left">
            <div class="history-btns">
              <button
                type="button"
                class="icon-square-btn"
                disabled={navIndex() <= 0}
                onClick={goBack}
                title="Back"
              >
                <ChevronLeftIcon />
              </button>
              <button
                type="button"
                class="icon-square-btn"
                disabled={navIndex() >= navHistory().length - 1}
                onClick={goForward}
                title="Forward"
              >
                <ChevronRightIcon />
              </button>
            </div>
            <div class="topbar-title-group">
              <h1>{pageTitle()}</h1>
            </div>
          </div>

          <div class="topbar-actions">
            <button
              type="button"
              classList={{
                "panel-toggle-btn": true,
                active: sidePanelOpen() && sidePanelTab() === "lyrics",
              }}
              onClick={() => openPanelTab("lyrics")}
            >
              <LyricsIcon size={14} /> Lyrics
            </button>
            <button
              type="button"
              classList={{
                "panel-toggle-btn": true,
                active: sidePanelOpen() && sidePanelTab() === "queue",
              }}
              onClick={() => openPanelTab("queue")}
            >
              <QueueIcon size={14} /> Up Next
            </button>
            <button
              type="button"
              class="panel-toggle-btn"
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard Shortcuts (Ctrl+/)"
            >
              ?
            </button>
          </div>
        </header>

        <div class="workspace-stage">
          <main
            classList={{
              "main-scroll": true,
              "home-with-glass-panel": isOverlayHomePanel(),
            }}
          >
            {/* HOME VIEW (BitChord Original Editorial Layout) */}
            <Show when={page() === "home"}>
              {(() => {
                const personalizedRecent = () => {
                  if (ytSignedIn()) {
                    const acct = accountFrequentTracks();
                    if (acct.length > 0) return acct.slice(0, 16);
                  } else {
                    const songList = Object.values(listenStats().songs)
                      .sort((a, b) => b.plays - a.plays || b.secs - a.secs)
                      .map((s) => ({
                        videoId: s.videoId,
                        title: s.title,
                        artist: s.artist,
                        duration: null,
                        thumbnailUrl: s.thumbnailUrl,
                      }));
                    const merged = [...historyTracks()];
                    for (const s of songList) {
                      if (!merged.some((m) => m.videoId === s.videoId)) merged.push(s);
                    }
                    if (merged.length > 0) return merged.slice(0, 16);
                  }
                  return homeShelves().flatMap((s) => s.items).slice(0, 16);
                };

                const topArtistName = () => {
                  if (ytSignedIn()) {
                    return (
                      accountFrequentTracks()[0]?.artist ||
                      homeShelves()[0]?.items[0]?.artist ||
                      "My"
                    );
                  }
                  const artists = Object.entries(listenStats().artists);
                  if (artists.length > 0) {
                    artists.sort((a, b) => b[1].plays - a[1].plays || b[1].secs - a[1].secs);
                    return artists[0][0];
                  }
                  return historyTracks()[0]?.artist || "My";
                };

                const featuredPick = () =>
                  homeShelves()[0]?.items[0] ?? personalizedRecent()[0] ?? STARTER_PICKS[0];

                const startStation = async (seedQuery: string) => {
                  try {
                    const hits = await ytSearchSongs(seedQuery);
                    if (hits.length > 0) {
                      setQueue(hits.slice(1));
                      await playTrack(hits[0], { keepQueue: true });
                    }
                  } catch (e) {
                    setStatusError(String(e));
                  }
                };

                const openHomeMood = async (label: string, query: string) => {
                  navigate("search");
                  setSearchQuery(query);
                  setActiveCategoryTitle(label);
                  setSearchLoading(true);
                  try {
                    setSearchResults(await ytSearchSongs(query));
                  } finally {
                    setSearchLoading(false);
                  }
                };

                return (
                  <div class="home-page">
                    <div class="home-hero clean">
                      <h2>Home</h2>
                      <button type="button" class="pill-btn" onClick={() => void loadHome()}>
                        <RefreshIcon size={14} /> {homeLoading() ? "Refreshing..." : "Refresh"}
                      </button>
                    </div>

                    {/* Top Picks for You (4 Tall Editorial Cards) */}
                    <section class="shelf-section">
                      <div class="shelf-header">
                        <h3>Top Picks for You</h3>
                      </div>
                      <div class="top-picks-grid">
                        {/* Card 1: Featured / New */}
                        <div
                          class="top-pick-card art-pick"
                          onClick={() => void playTrack(featuredPick())}
                        >
                          <div class="top-pick-art">
                            <TrackArt
                              url={featuredPick().thumbnailUrl}
                              videoId={featuredPick().videoId}
                              title={featuredPick().title}
                              size={544}
                              loading="eager"
                            />
                          </div>
                          <div class="top-pick-scrim" />
                          <div class="top-pick-content">
                            <span class="top-pick-kicker">
                              {ytSignedIn() ? "For You" : "Featured Pick"}
                            </span>
                            <div class="top-pick-title">{featuredPick().title}</div>
                            <div class="top-pick-sub">
                              {featuredPick().subtitle || featuredPick().artist}
                            </div>
                          </div>
                        </div>

                        {/* Card 2: Discovery Station */}
                        <div
                          class="top-pick-card discovery-pick"
                          onClick={() => void startStation(`${topArtistName()} indie alternative`)}
                        >
                          <BitChordLogoIcon size={20} class="top-pick-wave" />
                          <div class="top-pick-content">
                            <span class="top-pick-kicker">Made for You</span>
                            <div class="top-pick-title">Discovery Station</div>
                            <div class="top-pick-sub">New tracks tuned to your plays</div>
                          </div>
                        </div>

                        {/* Card 3: Personalized Artist/Personal Station */}
                        <div
                          class="top-pick-card personal-pick"
                          onClick={() => void startStation(topArtistName())}
                        >
                          <BitChordLogoIcon size={20} class="top-pick-wave" />
                          <div class="top-pick-content">
                            <span class="top-pick-kicker">Made for You</span>
                            <div class="top-pick-title">{topArtistName()}&apos;s Station</div>
                            <div class="top-pick-sub">Continuous personalized mix</div>
                          </div>
                        </div>

                        {/* Card 4: Mood for You - Feel Good */}
                        <div
                          class="top-pick-card mood-gold-pick"
                          onClick={() => void openHomeMood("Feel Good", "feel good upbeat hits")}
                        >
                          <BitChordLogoIcon size={20} class="top-pick-wave" />
                          <div class="top-pick-center-art">
                            <MoodSparkleIcon size={118} />
                          </div>
                          <div class="top-pick-content">
                            <span class="top-pick-kicker">Mood for You</span>
                            <div class="top-pick-title">Feel Good</div>
                            <div class="top-pick-sub">Bright, upbeat songs to lift the day.</div>
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Recents (4x4 Compact Song Matrix matching Guest localStorage or Signed-In Account) */}
                    <Show when={personalizedRecent().length > 0}>
                      <section class="shelf-section">
                        <div class="shelf-header">
                          <h3>Recents</h3>
                        </div>
                        <div class="songs-matrix-grid">
                          <For each={personalizedRecent()}>
                            {(item) => {
                              const isCurrent = () => currentTrack()?.videoId === item.videoId;
                              return (
                                <div
                                  classList={{ "matrix-song-row": true, active: isCurrent() }}
                                  onClick={() => void playTrack(item)}
                                >
                                  <TrackArt
                                    class="row-thumb"
                                    url={item.thumbnailUrl}
                                    videoId={item.videoId}
                                    title={item.title}
                                    size={120}
                                  />
                                  <div class="row-text">
                                    <div class="row-title">{item.title}</div>
                                    <div class="row-sub">{item.artist}</div>
                                  </div>
                                  <button
                                    type="button"
                                    class="matrix-more-btn"
                                    title="Add to Queue"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      addToQueue(item);
                                    }}
                                  >
                                    ···
                                  </button>
                                </div>
                              );
                            }}
                          </For>
                        </div>
                      </section>
                    </Show>

                    {/* Find Your Mood (5 Big Vibrant Geometric Mood Cards) */}
                    <section class="shelf-section">
                      <div class="shelf-header">
                        <h3>Find Your Mood</h3>
                        <button
                          type="button"
                          class="text-link-btn"
                          onClick={() => navigate("search")}
                        >
                          Show all
                        </button>
                      </div>
                      <div class="find-mood-grid">
                        <div
                          class="mood-square-card mood-energy"
                          onClick={() => void openHomeMood("Energy", "energy workout hits")}
                        >
                          <BitChordLogoIcon size={18} class="mood-wave" />
                          <div class="mood-center-svg">
                            <MoodEnergyIcon size={94} />
                          </div>
                          <span class="mood-square-title">Energy</span>
                        </div>

                        <div
                          class="mood-square-card mood-relax"
                          onClick={() => void openHomeMood("Relax", "relaxing chill acoustic")}
                        >
                          <BitChordLogoIcon size={18} class="mood-wave" />
                          <div class="mood-center-svg">
                            <MoodRelaxIcon size={94} />
                          </div>
                          <span class="mood-square-title">Relax</span>
                        </div>

                        <div
                          class="mood-square-card mood-blue"
                          onClick={() => void openHomeMood("Feeling Blue", "melancholic sad indie")}
                        >
                          <BitChordLogoIcon size={18} class="mood-wave" />
                          <div class="mood-center-svg">
                            <MoodBlueIcon size={94} />
                          </div>
                          <span class="mood-square-title">Feeling Blue</span>
                        </div>

                        <div
                          class="mood-square-card mood-feelgood"
                          onClick={() => void openHomeMood("Feel Good", "feel good upbeat hits")}
                        >
                          <BitChordLogoIcon size={18} class="mood-wave" />
                          <div class="mood-center-svg">
                            <MoodSparkleIcon size={94} />
                          </div>
                          <span class="mood-square-title">Feel Good</span>
                        </div>

                        <div
                          class="mood-square-card mood-focus"
                          onClick={() => void openHomeMood("Focus", "focus instrumental lofi")}
                        >
                          <BitChordLogoIcon size={18} class="mood-wave" />
                          <div class="mood-center-svg">
                            <MoodFocusIcon size={94} />
                          </div>
                          <span class="mood-square-title">Focus</span>
                        </div>
                      </div>
                    </section>

                    {/* Live InnerTube Personalized Home Shelves (Listen again, Song mixes, Music videos, Trending, Mixed for you, etc.) */}
                    <Show when={homeLoading() && homeShelves().length === 0}>
                      <div class="astra-card">
                        <div class="spinner" />
                        <p class="secondary" style={{ "text-align": "center", margin: 0 }}>
                          Loading YouTube Music shelves...
                        </p>
                      </div>
                    </Show>

                    <For each={homeShelves()}>{renderShelfRow}</For>
                  </div>
                );
              })()}
            </Show>

            {/* ARTIST DETAIL PAGE (BitChord Original Editorial Artist View) */}
            <Show when={page() === "artist"}>
              {(() => {
                const art = () => artistData();
                const isSubscribed = () =>
                  Boolean(art()?.browseId) &&
                  subscribedArtists().some((a) => a.browseId === art()!.browseId);
                const latestRelease = () => {
                  const shelves = art()?.shelves ?? [];
                  const singles = shelves.find((s) =>
                    s.title.toLowerCase().includes("single")
                  );
                  const albums = shelves.find((s) =>
                    s.title.toLowerCase().includes("album")
                  );
                  return singles?.items[0] ?? albums?.items[0] ?? null;
                };
                const isSimilarArtistsShelf = (title: string) => {
                  const l = title.toLowerCase();
                  return l.includes("fans might also") || l.includes("similar artist");
                };
                const playArtistTop = (shuffle = false) => {
                  const songs = art()?.topSongs ?? [];
                  if (songs.length === 0) return;
                  const ordered = shuffle
                    ? [...songs].sort(() => Math.random() - 0.5)
                    : songs;
                  setQueue(ordered.slice(1));
                  void playTrack(ordered[0], { keepQueue: ordered.length > 1 });
                };

                const rgb = () => artistDominantRgb() ?? { r: 58, g: 58, b: 64 };
                const backdropPhoto = () => art()?.bannerUrl || art()?.avatarUrl;

                return (
                  <div class="artist-page">
                    {/* Seamless Top-to-Bottom Dynamic Dominant Color + Ultra-Blurred Artist Photo Backdrop */}
                    <div
                      class="artist-ambient-backdrop"
                      style={{
                        background: `linear-gradient(180deg, rgba(${rgb().r}, ${rgb().g}, ${rgb().b}, 0.68) 0%, rgba(${rgb().r}, ${rgb().g}, ${rgb().b}, 0.34) 44%, rgba(${rgb().r}, ${rgb().g}, ${rgb().b}, 0.08) 76%, transparent 100%)`,
                      }}
                    >
                      <Show when={backdropPhoto()}>
                        <img
                          class="artist-hero-blur"
                          src={backdropPhoto()!}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={(e) => (e.currentTarget.style.display = "none")}
                        />
                      </Show>
                      <div class="artist-backdrop-fade" />
                    </div>

                    {/* Borderless Centered Hero */}
                    <div class="artist-hero">
                      <div class="artist-hero-inner">
                        <div class="artist-hero-avatar">
                          <TrackArt
                            url={art()?.avatarUrl}
                            videoId={art()?.browseId}
                            title={art()?.name ?? "A"}
                            size={400}
                            loading="eager"
                          />
                        </div>
                        <h2 class="artist-hero-name">{art()?.name ?? "Artist"}</h2>

                        <div class="artist-hero-actions">
                          <button
                            type="button"
                            classList={{ "artist-action-orb": true, active: isSubscribed() }}
                            title={isSubscribed() ? "Subscribed Artist" : "Add to Subscriptions"}
                            onClick={() => {
                              const cur = art();
                              if (!cur) return;
                              toggleArtistSubscription({
                                browseId: cur.browseId || `name:${cur.name}`,
                                name: cur.name,
                                avatarUrl: cur.avatarUrl,
                              });
                            }}
                          >
                            <StarIcon size={17} filled={isSubscribed()} />
                          </button>
                          <button
                            type="button"
                            class="artist-play-orb"
                            title="Play Top Songs"
                            onClick={() => playArtistTop(false)}
                          >
                            <PlayIcon size={20} />
                          </button>
                          <button
                            type="button"
                            class="artist-action-orb"
                            title="Shuffle Artist Songs"
                            onClick={() => playArtistTop(true)}
                          >
                            <ShuffleIcon size={17} />
                          </button>
                        </div>
                      </div>
                    </div>

                    <Show when={artistLoading() && (art()?.topSongs.length ?? 0) === 0}>
                      <div class="astra-card">
                        <div class="spinner" />
                        <p class="secondary" style={{ "text-align": "center", margin: 0 }}>
                          Loading artist catalog...
                        </p>
                      </div>
                    </Show>

                    {/* Latest Release + 3x3 Top Songs Hero Row */}
                    <Show when={latestRelease() || (art()?.topSongs.length ?? 0) > 0}>
                      <div class="artist-top-split">
                        <Show when={latestRelease()}>
                          <div class="artist-latest-col">
                            <h3 class="search-sec-title">Latest Release</h3>
                            <div
                              class="latest-release-card"
                              onClick={() => void openSearchItem(latestRelease()!)}
                            >
                              <div class="latest-release-art">
                                <TrackArt
                                  url={latestRelease()!.thumbnailUrl}
                                  videoId={latestRelease()!.videoId}
                                  title={latestRelease()!.title}
                                  size={360}
                                />
                              </div>
                              <div class="latest-release-meta">
                                <span class="row-sub">
                                  {latestRelease()!.subtitle || "Release"}
                                </span>
                                <div class="latest-release-title">
                                  {latestRelease()!.title}
                                </div>
                                <span class="row-sub">{latestRelease()!.artist}</span>
                              </div>
                            </div>
                          </div>
                        </Show>

                        <Show when={(art()?.topSongs.length ?? 0) > 0}>
                          <div class="artist-songs-col">
                            <h3 class="search-sec-title">Top Songs</h3>
                            <div class="artist-songs-matrix">
                              <For each={(art()?.topSongs ?? []).slice(0, 9)}>
                                {(song) => (
                                  <div
                                    classList={{
                                      "matrix-song-row": true,
                                      active:
                                        Boolean(song.videoId) &&
                                        currentTrack()?.videoId === song.videoId,
                                    }}
                                    onClick={() => void openSearchItem(song)}
                                  >
                                    <TrackArt
                                      class="row-thumb"
                                      url={song.thumbnailUrl}
                                      videoId={song.videoId}
                                      title={song.title}
                                      size={120}
                                    />
                                    <div class="row-text">
                                      <div class="row-title">{song.title}</div>
                                      <div class="row-sub">
                                        {song.subtitle || song.artist}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      class="matrix-more-btn"
                                      title="Add to Queue"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        addToQueue(song);
                                      }}
                                    >
                                      ···
                                    </button>
                                  </div>
                                )}
                              </For>
                            </div>
                          </div>
                        </Show>
                      </div>
                    </Show>

                    {/* Albums, Singles & EPs, Music Videos, Live Performances, Featured on, Playlists, Similar Artists */}
                    <For each={art()?.shelves ?? []}>
                      {(shelf) => {
                        if (isSimilarArtistsShelf(shelf.title)) {
                          return (
                            <section class="shelf-section">
                              <div class="shelf-header">
                                <h3>Similar Artists</h3>
                              </div>
                              <div class="shelf-row">
                                <For each={shelf.items}>
                                  {(sim) => (
                                    <div
                                      class="artist-circle-card fixed-rail"
                                      onClick={() =>
                                        void openArtistPage(
                                          sim.browseId,
                                          sim.title,
                                          sim.thumbnailUrl
                                        )
                                      }
                                    >
                                      <div class="artist-circle-art">
                                        <TrackArt
                                          url={sim.thumbnailUrl}
                                          videoId={sim.videoId || sim.browseId}
                                          title={sim.title}
                                          size={240}
                                        />
                                      </div>
                                      <div class="artist-circle-name">{sim.title}</div>
                                    </div>
                                  )}
                                </For>
                              </div>
                            </section>
                          );
                        }
                        return renderShelfRow(shelf);
                      }}
                    </For>

                    {/* Subscribers & Monthly Listeners Badges */}
                    <Show when={art()?.subscribers || art()?.monthlyListeners}>
                      <div class="artist-stats-badges">
                        <Show when={art()?.subscribers}>
                          <span class="artist-stat-pill">
                            {art()!.subscribers} subscribers
                          </span>
                        </Show>
                        <Show when={art()?.monthlyListeners}>
                          <span class="artist-stat-pill">
                            {art()!.monthlyListeners}
                          </span>
                        </Show>
                      </div>
                    </Show>
                  </div>
                );
              })()}
            </Show>

            {/* NEW / EXPLORE VIEW */}
            <Show when={page() === "explore"}>
              <div class="home-hero">
                <div>
                  <h2>New</h2>
                  <p>Discover trending tracks, new releases, and curated shelves.</p>
                </div>
                <button type="button" class="pill-btn" onClick={() => void loadExplore()}>
                  <RefreshIcon size={14} /> {exploreLoading() ? "Loading..." : "Reload"}
                </button>
              </div>
              <Show when={exploreShelves().length > 0} fallback={
                <div class="astra-card">
                  <p class="secondary" style={{ margin: 0 }}>
                    {exploreLoading()
                      ? "Fetching YouTube Music New & Explore feed..."
                      : "Click Reload to fetch trending shelves."}
                  </p>
                </div>
              }>
                <For each={exploreShelves()}>{renderShelfRow}</For>
              </Show>
            </Show>

            {/* RADIO VIEW */}
            <Show when={page() === "radio"}>
              <div class="home-hero">
                <div>
                  <h2>Radio</h2>
                  <p>Endless YouTube Music stations &amp; continuous mix queues.</p>
                </div>
                <button
                  type="button"
                  class="pill-btn primary"
                  onClick={() => void playTrack(currentTrack() ?? STARTER_PICKS[0])}
                >
                  Start Station
                </button>
              </div>
              {renderShelfRow({
                title: "Featured Stations",
                items: homeShelves()[0]?.items ?? STARTER_PICKS,
              })}
            </Show>

            {/* LIBRARY VIEW (BitChord Original Style) */}
            <Show when={page() === "library"}>
              {(() => {
                const stats = () => listenStats();
                const topArtist = () => {
                  const entries = Object.entries(stats().artists);
                  if (entries.length === 0) return null;
                  entries.sort((a, b) => b[1].plays - a[1].plays || b[1].secs - a[1].secs);
                  return { name: entries[0][0], ...entries[0][1] };
                };
                const topSong = () => {
                  const entries = Object.values(stats().songs);
                  if (entries.length === 0) return null;
                  entries.sort((a, b) => b.plays - a.plays || b.secs - a.secs);
                  return entries[0];
                };
                const recentOrSecondArtist = () => {
                  const entries = Object.entries(stats().artists);
                  if (entries.length > 1) {
                    entries.sort((a, b) => b[1].secs - a[1].secs);
                    return { name: entries[1][0], ...entries[1][1] };
                  }
                  return topArtist();
                };
                const cycleSort = () =>
                  setLibrarySort((s) =>
                    s === "default" ? "az" : s === "az" ? "plays" : "default"
                  );
                const selectedPl = () =>
                  playlists().find((p) => p.id === selectedPlaylistId()) ?? null;

                const filteredPlaylists = () => {
                  const q = libraryFilter().trim().toLowerCase();
                  let list = playlists().filter(
                    (p) =>
                      !q ||
                      p.name.toLowerCase().includes(q) ||
                      p.subtitle.toLowerCase().includes(q)
                  );
                  if (librarySort() === "az") {
                    list = [...list].sort((a, b) => a.name.localeCompare(b.name));
                  } else if (librarySort() === "plays") {
                    list = [...list].sort((a, b) => b.tracks.length - a.tracks.length);
                  }
                  return list;
                };

                const filteredHistory = () => {
                  const q = libraryFilter().trim().toLowerCase();
                  let list = historyTracks().filter(
                    (t) =>
                      !q ||
                      t.title.toLowerCase().includes(q) ||
                      t.artist.toLowerCase().includes(q)
                  );
                  if (librarySort() === "az") {
                    list = [...list].sort((a, b) => a.title.localeCompare(b.title));
                  } else if (librarySort() === "plays") {
                    const s = stats().songs;
                    list = [...list].sort(
                      (a, b) => (s[b.videoId]?.plays ?? 0) - (s[a.videoId]?.plays ?? 0)
                    );
                  }
                  return list;
                };

                return (
                  <div class="library-page">
                    {/* Header Row: Library + Pill Tabs + Search + Sort */}
                    <div class="library-header-row">
                      <div class="library-header-left">
                        <h2 class="library-heading">Library</h2>
                        <div class="library-tabs" role="tablist">
                          {(
                            [
                              ["playlists", "Playlists"],
                              ["albums", "Albums"],
                              ["artists", "Artists"],
                              ["subscriptions", "Subscriptions"],
                            ] as [LibraryTab, string][]
                          ).map(([id, label]) => (
                            <button
                              type="button"
                              classList={{ active: libraryTab() === id }}
                              onClick={() => {
                                setSelectedPlaylistId(null);
                                setLibraryTab(id);
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div class="library-header-right">
                        <div class="library-search-pill">
                          <SearchIcon size={14} />
                          <input
                            type="text"
                            value={libraryFilter()}
                            onInput={(e) => setLibraryFilter(e.currentTarget.value)}
                            placeholder="Search..."
                          />
                        </div>
                        <button type="button" class="library-sort-pill" onClick={cycleSort}>
                          Sort:{" "}
                          {librarySort() === "default"
                            ? "Default"
                            : librarySort() === "az"
                              ? "A-Z"
                              : "Most Played"}
                        </button>
                      </div>
                    </div>

                    {/* 4 Listening Stats Bento Cards */}
                    <div class="stats-bento-grid">
                      <div class="stat-bento-card tone-teal">
                        <div class="stat-card-top">
                          <span class="stat-label">Minutes listened</span>
                          <BitChordLogoIcon size={18} class="stat-brand-mark" />
                        </div>
                        <div class="stat-value">
                          {Math.max(0, Math.round(stats().totalSecs / 60))}
                        </div>
                        <div class="stat-sub">
                          {stats().totalPlays} plays · All time
                        </div>
                      </div>

                      <div class="stat-bento-card tone-taupe">
                        <div class="stat-card-top">
                          <span class="stat-label">Top artist</span>
                          <BitChordLogoIcon size={18} class="stat-brand-mark" />
                        </div>
                        <div class="stat-value">
                          {topArtist()?.name ?? "No plays yet"}
                        </div>
                        <div class="stat-sub">
                          {topArtist()
                            ? `${Math.round(topArtist()!.secs / 60)} mins · ${topArtist()!.plays} plays`
                            : "Start listening to track"}
                        </div>
                      </div>

                      <div class="stat-bento-card tone-ocean">
                        <div class="stat-card-top">
                          <span class="stat-label">Top song</span>
                          <BitChordLogoIcon size={18} class="stat-brand-mark" />
                        </div>
                        <div class="stat-value">
                          {topSong()?.title ?? "No plays yet"}
                        </div>
                        <div class="stat-sub">
                          {topSong()
                            ? `${topSong()!.artist} · ${topSong()!.plays} play${topSong()!.plays === 1 ? "" : "s"}`
                            : "Plays appear here"}
                        </div>
                      </div>

                      <div class="stat-bento-card tone-slate">
                        <div class="stat-card-top">
                          <span class="stat-label">In rotation</span>
                          <BitChordLogoIcon size={18} class="stat-brand-mark" />
                        </div>
                        <div class="stat-value">
                          {recentOrSecondArtist()?.name ?? currentTrack()?.title ?? "FungChord"}
                        </div>
                        <div class="stat-sub">
                          {recentOrSecondArtist()
                            ? `${Math.max(1, Math.round(recentOrSecondArtist()!.secs / 60))} mins · ${recentOrSecondArtist()!.plays} plays`
                            : "FungChord Rust Engine"}
                        </div>
                      </div>
                    </div>

                    {/* Selected Playlist Detail */}
                    <Show when={libraryTab() === "playlists" && selectedPl()}>
                      <div class="astra-card">
                        <div class="shelf-header">
                          <div>
                            <h3 style={{ margin: 0 }}>{selectedPl()!.name}</h3>
                            <p class="secondary" style={{ margin: "2px 0 0", "font-size": "12.5px" }}>
                              {selectedPl()!.tracks.length} tracks · {selectedPl()!.subtitle}
                            </p>
                          </div>
                          <div class="chip-row">
                            <Show when={currentTrack()}>
                              <button
                                type="button"
                                class="pill-btn"
                                onClick={() =>
                                  addTrackToPlaylist(selectedPl()!.id, currentTrack()!)
                                }
                              >
                                + Add Now Playing
                              </button>
                            </Show>
                            <button
                              type="button"
                              class="pill-btn primary"
                              disabled={selectedPl()!.tracks.length === 0}
                              onClick={() => {
                                const tracks = selectedPl()!.tracks;
                                if (tracks.length === 0) return;
                                setQueue(tracks.slice(1));
                                void playTrack(tracks[0], { keepQueue: tracks.length > 1 });
                              }}
                            >
                              Play All
                            </button>
                            <button
                              type="button"
                              class="pill-btn"
                              onClick={() => setSelectedPlaylistId(null)}
                            >
                              Back
                            </button>
                          </div>
                        </div>

                        <Show
                          when={selectedPl()!.tracks.length > 0}
                          fallback={
                            <p class="secondary">
                              Playlist is empty. Play any song and click &quot;+ Add Now Playing&quot;.
                            </p>
                          }
                        >
                          <div class="track-list" style={{ "margin-top": "10px" }}>
                            <For each={selectedPl()!.tracks}>
                              {(track) => (
                                <div class="track-row" onClick={() => void playTrack(track)}>
                                  <TrackArt
                                    class="row-thumb"
                                    url={track.thumbnailUrl}
                                    videoId={track.videoId}
                                    title={track.title}
                                    size={120}
                                  />
                                  <div class="row-text">
                                    <div class="row-title">{track.title}</div>
                                    <div class="row-sub">{track.artist}</div>
                                  </div>
                                  <span class="row-duration">{track.duration ?? ""}</span>
                                </div>
                              )}
                            </For>
                          </div>
                        </Show>
                      </div>
                    </Show>

                    {/* Playlists Tab Grid */}
                    <Show when={libraryTab() === "playlists" && !selectedPl()}>
                      <div class="library-cards-grid">
                        <div
                          class="library-square-card"
                          onClick={() => setNewPlaylistOpen(true)}
                        >
                          <div class="library-action-box">
                            <PlusIcon size={34} />
                          </div>
                          <div class="track-card-title">New playlist</div>
                          <div class="track-card-sub">
                            {ytSignedIn() ? "Saved to library" : "Saved locally"}
                          </div>
                        </div>

                        <div
                          class="library-square-card"
                          onClick={() => setImportPlaylistOpen(true)}
                        >
                          <div class="library-action-box">
                            <SpotifyIcon size={40} />
                          </div>
                          <div class="track-card-title">Import Spotify</div>
                          <div class="track-card-sub">From a playlist link</div>
                        </div>

                        <For each={filteredPlaylists()}>
                          {(pl) => (
                            <div
                              class="library-square-card"
                              onClick={() => setSelectedPlaylistId(pl.id)}
                            >
                              <div class="library-action-box has-art">
                                <TrackArt
                                  url={pl.tracks[0]?.thumbnailUrl}
                                  videoId={pl.tracks[0]?.videoId}
                                  title={pl.name}
                                  size={360}
                                />
                              </div>
                              <div class="track-card-title">{pl.name}</div>
                              <div class="track-card-sub">
                                {pl.tracks.length} tracks · {pl.subtitle}
                              </div>
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>

                    {/* Albums Tab */}
                    <Show when={libraryTab() === "albums"}>
                      <div class="library-cards-grid">
                        <For each={filteredHistory()}>
                          {(track) => (
                            <div
                              class="library-square-card"
                              onClick={() => void playTrack(track)}
                            >
                              <div class="library-action-box has-art">
                                <TrackArt
                                  url={track.thumbnailUrl}
                                  videoId={track.videoId}
                                  title={track.title}
                                  size={360}
                                />
                              </div>
                              <div class="track-card-title">{track.title}</div>
                              <div class="track-card-sub">{track.artist}</div>
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>

                    {/* Artists Tab */}
                    <Show when={libraryTab() === "artists"}>
                      <div class="track-list">
                        <For
                          each={Object.entries(stats().artists).filter(
                            ([name]) =>
                              !libraryFilter().trim() ||
                              name.toLowerCase().includes(libraryFilter().trim().toLowerCase())
                          )}
                        >
                          {([name, info]) => (
                            <div
                              class="track-row"
                              onClick={() => {
                                setSearchQuery(name);
                                navigate("search");
                                void runSearch();
                              }}
                            >
                              <div class="row-text">
                                <div class="row-title">{name}</div>
                                <div class="row-sub">
                                  {info.plays} plays · {Math.round(info.secs / 60)} mins listened
                                </div>
                              </div>
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>

                    {/* Subscriptions Tab */}
                    <Show when={libraryTab() === "subscriptions"}>
                      <Show
                        when={subscribedArtists().length > 0}
                        fallback={
                          <div class="astra-card">
                            <h3>Subscriptions</h3>
                            <p class="secondary" style={{ margin: 0 }}>
                              Open any artist page and click the star icon to follow artists here.
                            </p>
                          </div>
                        }
                      >
                        <div class="artist-circle-grid">
                          <For each={subscribedArtists()}>
                            {(sub) => (
                              <div
                                class="artist-circle-card"
                                onClick={() =>
                                  void openArtistPage(sub.browseId, sub.name, sub.avatarUrl)
                                }
                              >
                                <div class="artist-circle-art">
                                  <TrackArt
                                    url={sub.avatarUrl}
                                    videoId={sub.browseId}
                                    title={sub.name}
                                    size={240}
                                  />
                                </div>
                                <div class="artist-circle-name">{sub.name}</div>
                                <div class="artist-circle-sub">Artist</div>
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>
                    </Show>

                    {/* Google Sign-In CTA Footer matching BitChord Original */}
                    <Show when={!ytSignedIn()}>
                      <div class="library-signin-cta">
                        <p>
                          Sign in to your Google account to see your liked songs, playlists, and YouTube Music history.
                        </p>
                        <Show
                          when={ytSigninAwaiting()}
                          fallback={
                            <button
                              type="button"
                              class="library-signin-btn"
                              onClick={startSignin}
                            >
                              Sign in
                            </button>
                          }
                        >
                          <button
                            type="button"
                            class="library-signin-btn"
                            onClick={finishSignin}
                          >
                            Complete Sign-in
                          </button>
                        </Show>
                      </div>
                    </Show>
                  </div>
                );
              })()}
            </Show>

            {/* DOWNLOADS VIEW */}
            <Show when={page() === "downloads"}>
              <div class="astra-card">
                <h3>Downloads</h3>
                <p class="secondary">
                  Offline tracks &amp; cached audio streams will appear here. You can also play FLAC/WAV/MP3 directly from Local Music.
                </p>
                <button
                  type="button"
                  class="pill-btn"
                  style={{ "margin-top": "10px" }}
                  onClick={() => navigate("local")}
                >
                  Open Local Music
                </button>
              </div>
            </Show>

            {/* SEARCH VIEW (BitChord Original Centered Pill + Adaptive Frequently Played + Moods & Genres) */}
            <Show when={page() === "search"}>
              {(() => {
                const frequentTracks = () => {
                  if (ytSignedIn()) {
                    const acct = accountFrequentTracks();
                    if (acct.length > 0) return acct.slice(0, 14);
                    return homeShelves().flatMap((s) => s.items).slice(0, 14);
                  }
                  const songMap = Object.values(listenStats().songs);
                  if (songMap.length > 0) {
                    return [...songMap]
                      .sort((a, b) => b.plays - a.plays || b.secs - a.secs)
                      .slice(0, 14)
                      .map((s) => ({
                        videoId: s.videoId,
                        title: s.title,
                        artist: s.artist,
                        duration: null,
                        thumbnailUrl: s.thumbnailUrl,
                      }));
                  }
                  return historyTracks().slice(0, 14);
                };

                const artworkPool = () => {
                  const freq = frequentTracks();
                  const fallback = homeShelves().flatMap((s) => s.items);
                  const merged = [...freq, ...fallback];
                  const seen = new Set<string>();
                  return merged.filter((t) => {
                    if (seen.has(t.videoId)) return false;
                    seen.add(t.videoId);
                    return true;
                  });
                };

                const rankAndDecorateSections = () => {
                  const freq = frequentTracks();
                  const keywords = freq
                    .map((t) => `${t.title} ${t.artist}`.toLowerCase())
                    .join(" ");
                  const pool = artworkPool();
                  let artCursor = 0;

                  return moodSections().map((sec) => {
                    const scored = sec.items.map((tile, origIdx) => {
                      const tokens = tile.title
                        .toLowerCase()
                        .split(/[^a-z0-9]+/)
                        .filter((w) => w.length >= 3);
                      let score = 0;
                      for (const tk of tokens) {
                        if (keywords.includes(tk)) score += 10;
                      }
                      const matchedTrack =
                        freq.find((t) =>
                          tokens.some(
                            (tk) =>
                              t.title.toLowerCase().includes(tk) ||
                              t.artist.toLowerCase().includes(tk)
                          )
                        ) ??
                        (pool.length > 0 ? pool[artCursor++ % pool.length] : undefined);
                      return { tile, origIdx, score, matchedTrack };
                    });
                    scored.sort((a, b) => b.score - a.score || a.origIdx - b.origIdx);
                    return {
                      title: sec.title,
                      items: scored,
                    };
                  });
                };

                const showResultsList = () =>
                  searchResults().length > 0 || activeCategoryTitle() !== null || searchLoading();

                const isAllMixedMode = () =>
                  searchFilter() === "all" && !activeCategoryTitle();

                const partitionedResults = () => {
                  const all = searchResults();
                  const topResult = all[0] ?? null;
                  const rest = topResult ? all.slice(1) : [];

                  const artists = all.filter((i) => i.kind === "artist");
                  const albums = all.filter((i) => i.kind === "album");
                  const playlistsRes = all.filter((i) => i.kind === "playlist");
                  const videos = all.filter((i) => i.kind === "video");
                  const songs = rest.filter(
                    (i) => i.kind === "song" || (!i.kind && Boolean(i.videoId))
                  );
                  const heroSongs = (songs.length > 0 ? songs : rest.filter((i) => Boolean(i.videoId))).slice(0, 4);

                  return {
                    topResult,
                    heroSongs,
                    artists: artists.filter((a) => a !== topResult),
                    albums: albums.filter((a) => a !== topResult),
                    playlistsRes: playlistsRes.filter((p) => p !== topResult),
                    videos: videos.filter((v) => v !== topResult),
                  };
                };

                const matchingQueryHistory = () => {
                  const q = searchQuery().trim().toLowerCase();
                  if (!q) return searchQueryHistory().slice(0, 8);
                  return searchQueryHistory()
                    .filter((h) => h.toLowerCase().includes(q))
                    .slice(0, 5);
                };

                const showSuggestionPopover = () => {
                  if (!searchFocused()) return false;
                  const q = searchQuery().trim();
                  if (!q) return matchingQueryHistory().length > 0;
                  return (
                    matchingQueryHistory().length > 0 ||
                    liveSuggestions().queries.length > 0 ||
                    liveSuggestions().items.length > 0 ||
                    suggestionsLoading()
                  );
                };

                return (
                  <div class="search-browse-page">
                    <form
                      class="search-pill-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void runSearch();
                      }}
                    >
                      <div class="search-input-anchor">
                        <div class="search-pill-box">
                          <SearchIcon size={16} />
                          <input
                            type="text"
                            value={searchQuery()}
                            onFocus={() => setSearchFocused(true)}
                            onBlur={() => setSearchFocused(false)}
                            onInput={(e) => handleSearchInput(e.currentTarget.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                setSearchFocused(false);
                              }
                            }}
                            placeholder="Artists, Songs, Lyrics, and More"
                          />
                          <Show when={searchQuery().trim() || showResultsList()}>
                            <button
                              type="button"
                              class="search-clear-btn"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                handleSearchInput("");
                                setSearchResults([]);
                                setActiveCategoryTitle(null);
                                setSearchFilter("all");
                              }}
                            >
                              Clear
                            </button>
                          </Show>
                        </div>

                        <Show when={showSuggestionPopover()}>
                          <div class="search-suggestions-popover">
                            {/* Matching / Empty Recent Search History */}
                            <Show when={matchingQueryHistory().length > 0}>
                              <div class="sug-section-head">
                                <span>Recent searches</span>
                                <Show when={!searchQuery().trim()}>
                                  <button
                                    type="button"
                                    class="sug-clear-all"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => {
                                      setSearchQueryHistory([]);
                                      localStorage.removeItem("bitchord_search_queries");
                                    }}
                                  >
                                    Clear all
                                  </button>
                                </Show>
                              </div>
                              <For each={matchingQueryHistory()}>
                                {(histQ) => (
                                  <div
                                    class="sug-row"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => {
                                      setSearchQuery(histQ);
                                      void runSearch();
                                    }}
                                  >
                                    <HistoryIcon size={14} />
                                    <span class="sug-query-text">{histQ}</span>
                                    <button
                                      type="button"
                                      class="sug-remove-btn"
                                      title="Remove from search history"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        removeSearchQueryHistory(histQ);
                                      }}
                                    >
                                      ×
                                    </button>
                                  </div>
                                )}
                              </For>
                            </Show>

                            {/* Live Text Autocomplete Suggestions */}
                            <Show when={searchQuery().trim() && liveSuggestions().queries.length > 0}>
                              <div class="sug-section-head">
                                <span>Suggestions</span>
                              </div>
                              <For each={liveSuggestions().queries}>
                                {(sugQ) => (
                                  <div
                                    class="sug-row"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => {
                                      setSearchQuery(sugQ);
                                      void runSearch();
                                    }}
                                  >
                                    <SearchIcon size={14} />
                                    <span class="sug-query-text">{sugQ}</span>
                                  </div>
                                )}
                              </For>
                            </Show>

                            {/* Direct Entities (Songs, Artists, Albums, Playlists, Videos) */}
                            <Show when={searchQuery().trim() && liveSuggestions().items.length > 0}>
                              <div class="sug-section-head">
                                <span>Jump directly to</span>
                              </div>
                              <For each={liveSuggestions().items}>
                                {(item) => (
                                  <div
                                    class="sug-entity-row"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => void openSearchItem(item)}
                                  >
                                    <TrackArt
                                      class={
                                        item.kind === "artist"
                                          ? "row-thumb sug-artist-thumb"
                                          : "row-thumb"
                                      }
                                      url={item.thumbnailUrl}
                                      videoId={item.videoId}
                                      title={item.title}
                                      size={120}
                                    />
                                    <div class="row-text">
                                      <div class="row-title">{item.title}</div>
                                      <div class="row-sub">
                                        {item.subtitle || item.artist}
                                      </div>
                                    </div>
                                    <Show when={item.kind}>
                                      <span class="kind-pill">{item.kind}</span>
                                    </Show>
                                  </div>
                                )}
                              </For>
                            </Show>

                            <Show
                              when={
                                suggestionsLoading() &&
                                liveSuggestions().queries.length === 0 &&
                                liveSuggestions().items.length === 0
                              }
                            >
                              <div class="sug-loading">Finding suggestions...</div>
                            </Show>
                          </div>
                        </Show>
                      </div>

                      <Show when={showResultsList() && !activeCategoryTitle()}>
                        <div class="search-filter-bar" role="tablist">
                          {(
                            [
                              ["all", "All"],
                              ["songs", "Songs"],
                              ["videos", "Videos"],
                              ["albums", "Albums"],
                              ["artists", "Artists"],
                              ["playlists", "Playlists"],
                            ] as [SearchFilter, string][]
                          ).map(([f, label]) => (
                            <button
                              type="button"
                              classList={{
                                "filter-pill": true,
                                active: searchFilter() === f,
                              }}
                              onClick={() => {
                                setSearchFilter(f);
                                if (searchQuery().trim()) {
                                  void runSearch(f);
                                }
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </Show>
                    </form>

                    <Show when={showResultsList()}>
                      <Show when={activeCategoryTitle()}>
                        <div class="shelf-header" style={{ "margin-bottom": "14px" }}>
                          <h3>{activeCategoryTitle()!}</h3>
                          <button
                            type="button"
                            class="pill-btn"
                            onClick={() => {
                              setSearchResults([]);
                              setActiveCategoryTitle(null);
                              setSearchQuery("");
                            }}
                          >
                            Browse Moods &amp; Genres
                          </button>
                        </div>
                      </Show>

                      <Show when={searchLoading()}>
                        <div class="astra-card">
                          <div class="spinner" />
                          <p class="secondary" style={{ "text-align": "center", margin: 0 }}>
                            Searching...
                          </p>
                        </div>
                      </Show>

                      {/* Varied Editorial Layout for "All" Search Results */}
                      <Show when={!searchLoading() && isAllMixedMode() && searchResults().length > 0}>
                        {(() => {
                          const p = partitionedResults();
                          return (
                            <div class="search-all-sections">
                              {/* Hero 2-Column Row: Top Result Card + Top 4 Songs */}
                              <div class="search-hero-grid">
                                <Show when={p.topResult}>
                                  <div class="search-col">
                                    <h3 class="search-sec-title">Top result</h3>
                                    <div
                                      class="top-result-card"
                                      onClick={() => void openSearchItem(p.topResult!)}
                                    >
                                      <div
                                        classList={{
                                          "top-result-art": true,
                                          round: p.topResult!.kind === "artist",
                                        }}
                                      >
                                        <TrackArt
                                          url={p.topResult!.thumbnailUrl}
                                          videoId={p.topResult!.videoId}
                                          title={p.topResult!.title}
                                          size={240}
                                          loading="eager"
                                        />
                                      </div>
                                      <div class="top-result-meta">
                                        <div class="top-result-title">{p.topResult!.title}</div>
                                        <div class="top-result-sub">
                                          {p.topResult!.subtitle || p.topResult!.artist}
                                        </div>
                                      </div>
                                      <div class="top-result-actions">
                                        <Show when={Boolean(p.topResult!.videoId)}>
                                          <button
                                            type="button"
                                            class="row-icon-btn"
                                            title="Add to Queue"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              addToQueue(p.topResult!);
                                            }}
                                          >
                                            <PlusIcon size={14} />
                                          </button>
                                        </Show>
                                        <button
                                          type="button"
                                          class="top-result-play-orb"
                                          title="Open / Play"
                                        >
                                          <PlayIcon size={18} />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                </Show>

                                <Show when={p.heroSongs.length > 0}>
                                  <div class="search-col">
                                    <h3 class="search-sec-title">Songs</h3>
                                    <div class="track-list">
                                      <For each={p.heroSongs}>
                                        {(track) => (
                                          <div
                                            classList={{
                                              "track-row": true,
                                              active:
                                                Boolean(track.videoId) &&
                                                currentTrack()?.videoId === track.videoId,
                                            }}
                                            onClick={() => void openSearchItem(track)}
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
                                              <div class="row-sub">{track.artist}</div>
                                            </div>
                                            <span class="row-duration">{track.duration ?? ""}</span>
                                            <button
                                              type="button"
                                              class="row-icon-btn"
                                              title="Add to Queue"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                addToQueue(track);
                                              }}
                                            >
                                              <PlusIcon size={14} />
                                            </button>
                                          </div>
                                        )}
                                      </For>
                                    </div>
                                  </div>
                                </Show>
                              </div>

                              {/* Artists: Circular Portrait Grid */}
                              <Show when={p.artists.length > 0}>
                                <section class="shelf-section">
                                  <div class="shelf-header">
                                    <h3>Artists</h3>
                                  </div>
                                  <div class="artist-circle-grid">
                                    <For each={p.artists.slice(0, 6)}>
                                      {(art) => (
                                        <div
                                          class="artist-circle-card"
                                          onClick={() => void openSearchItem(art)}
                                        >
                                          <div class="artist-circle-art">
                                            <TrackArt
                                              url={art.thumbnailUrl}
                                              videoId={art.videoId}
                                              title={art.title}
                                              size={240}
                                            />
                                          </div>
                                          <div class="artist-circle-name">{art.title}</div>
                                          <div class="artist-circle-sub">Artist</div>
                                        </div>
                                      )}
                                    </For>
                                  </div>
                                </section>
                              </Show>

                              {/* Albums: Square Album Shelf */}
                              <Show when={p.albums.length > 0}>
                                <section class="shelf-section">
                                  <div class="shelf-header">
                                    <h3>Albums</h3>
                                  </div>
                                  <div class="shelf-row">
                                    <For each={p.albums}>
                                      {(alb) => (
                                        <div
                                          class="track-card"
                                          onClick={() => void openSearchItem(alb)}
                                        >
                                          <div class="track-card-art-wrap">
                                            <TrackArt
                                              url={alb.thumbnailUrl}
                                              videoId={alb.videoId}
                                              title={alb.title}
                                              size={360}
                                            />
                                            <div class="card-play-overlay">
                                              <PlayIcon size={16} />
                                            </div>
                                          </div>
                                          <div class="track-card-title">{alb.title}</div>
                                          <div class="track-card-sub">
                                            {alb.subtitle || alb.artist}
                                          </div>
                                        </div>
                                      )}
                                    </For>
                                  </div>
                                </section>
                              </Show>

                              {/* Videos: 16:9 Widescreen Cards */}
                              <Show when={p.videos.length > 0}>
                                <section class="shelf-section">
                                  <div class="shelf-header">
                                    <h3>Videos</h3>
                                  </div>
                                  <div class="shelf-row">
                                    <For each={p.videos}>
                                      {(vid) => (
                                        <div
                                          class="track-card wide"
                                          onClick={() => void openSearchItem(vid)}
                                        >
                                          <div class="track-card-art-wrap wide">
                                            <TrackArt
                                              url={vid.thumbnailUrl}
                                              videoId={vid.videoId}
                                              title={vid.title}
                                              size={480}
                                            />
                                            <div class="card-play-overlay">
                                              <PlayIcon size={16} />
                                            </div>
                                          </div>
                                          <div class="track-card-title">{vid.title}</div>
                                          <div class="track-card-sub">
                                            {vid.artist}
                                            {vid.duration ? ` · ${vid.duration}` : ""}
                                          </div>
                                        </div>
                                      )}
                                    </For>
                                  </div>
                                </section>
                              </Show>

                              {/* Playlists: Wide Horizontal Glass Banner Cards */}
                              <Show when={p.playlistsRes.length > 0}>
                                <section class="shelf-section">
                                  <div class="shelf-header">
                                    <h3>Playlists</h3>
                                  </div>
                                  <div class="playlist-banner-grid">
                                    <For each={p.playlistsRes}>
                                      {(pl) => (
                                        <div
                                          class="playlist-banner-card"
                                          onClick={() => void openSearchItem(pl)}
                                        >
                                          <TrackArt
                                            class="playlist-banner-art"
                                            url={pl.thumbnailUrl}
                                            videoId={pl.videoId}
                                            title={pl.title}
                                            size={180}
                                          />
                                          <div class="row-text">
                                            <div class="row-title">{pl.title}</div>
                                            <div class="row-sub">
                                              {pl.subtitle || pl.artist}
                                            </div>
                                          </div>
                                          <span class="kind-pill">Playlist</span>
                                        </div>
                                      )}
                                    </For>
                                  </div>
                                </section>
                              </Show>
                            </div>
                          );
                        })()}
                      </Show>

                      {/* Focused Filter Mode (Songs / Videos / Albums / Artists / Playlists / Category) */}
                      <Show when={!searchLoading() && (!isAllMixedMode() || searchResults().length === 0)}>
                        <Show when={searchFilter() === "artists" && !activeCategoryTitle()}>
                          <div class="artist-circle-grid">
                            <For each={searchResults()}>
                              {(art) => (
                                <div
                                  class="artist-circle-card"
                                  onClick={() => void openSearchItem(art)}
                                >
                                  <div class="artist-circle-art">
                                    <TrackArt
                                      url={art.thumbnailUrl}
                                      videoId={art.videoId}
                                      title={art.title}
                                      size={240}
                                    />
                                  </div>
                                  <div class="artist-circle-name">{art.title}</div>
                                  <div class="artist-circle-sub">
                                    {art.subtitle || "Artist"}
                                  </div>
                                </div>
                              )}
                            </For>
                          </div>
                        </Show>

                        <Show when={searchFilter() === "videos" && !activeCategoryTitle()}>
                          <div class="videos-wrap-grid">
                            <For each={searchResults()}>
                              {(vid) => (
                                <div
                                  class="track-card wide-fluid"
                                  onClick={() => void openSearchItem(vid)}
                                >
                                  <div class="track-card-art-wrap wide-fluid">
                                    <TrackArt
                                      url={vid.thumbnailUrl}
                                      videoId={vid.videoId}
                                      title={vid.title}
                                      size={480}
                                    />
                                    <div class="card-play-overlay">
                                      <PlayIcon size={16} />
                                    </div>
                                  </div>
                                  <div class="track-card-title">{vid.title}</div>
                                  <div class="track-card-sub">
                                    {vid.artist}
                                    {vid.duration ? ` · ${vid.duration}` : ""}
                                  </div>
                                </div>
                              )}
                            </For>
                          </div>
                        </Show>

                        <Show when={(searchFilter() === "albums" || searchFilter() === "playlists") && !activeCategoryTitle()}>
                          <div class="library-cards-grid">
                            <For each={searchResults()}>
                              {(item) => (
                                <div
                                  class="library-square-card"
                                  onClick={() => void openSearchItem(item)}
                                >
                                  <div class="library-action-box has-art">
                                    <TrackArt
                                      url={item.thumbnailUrl}
                                      videoId={item.videoId}
                                      title={item.title}
                                      size={360}
                                    />
                                  </div>
                                  <div class="track-card-title">{item.title}</div>
                                  <div class="track-card-sub">
                                    {item.subtitle || item.artist}
                                  </div>
                                </div>
                              )}
                            </For>
                          </div>
                        </Show>

                        <Show
                          when={
                            activeCategoryTitle() !== null ||
                            searchFilter() === "songs" ||
                            searchResults().length === 0
                          }
                        >
                          <div class="track-list">
                            <For each={searchResults()}>
                              {(track) => (
                                <div
                                  classList={{
                                    "track-row": true,
                                    active:
                                      Boolean(track.videoId) &&
                                      currentTrack()?.videoId === track.videoId,
                                  }}
                                  onClick={() => void openSearchItem(track)}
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
                                      {track.subtitle || track.artist}
                                    </div>
                                  </div>
                                  <Show when={track.kind}>
                                    <span class="kind-pill">{track.kind}</span>
                                  </Show>
                                  <span class="row-duration">{track.duration ?? ""}</span>
                                  <Show when={Boolean(track.videoId)}>
                                    <button
                                      type="button"
                                      class="row-icon-btn"
                                      title="Add to Queue"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        addToQueue(track);
                                      }}
                                    >
                                      <PlusIcon size={14} />
                                    </button>
                                  </Show>
                                </div>
                              )}
                            </For>
                          </div>
                        </Show>
                      </Show>
                    </Show>

                    <Show when={!showResultsList()}>
                      <Show when={frequentTracks().length > 0}>
                        {renderShelfRow({
                          title: "Frequently played",
                          items: frequentTracks(),
                        })}
                      </Show>

                      <Show when={moodsLoading() && moodSections().length === 0}>
                        <div class="astra-card">
                          <div class="spinner" />
                          <p class="secondary" style={{ "text-align": "center", margin: 0 }}>
                            Loading Moods &amp; Genres...
                          </p>
                        </div>
                      </Show>

                      <For each={rankAndDecorateSections()}>
                        {(sec) => (
                          <section class="shelf-section">
                            <div class="shelf-header">
                              <h3>{sec.title}</h3>
                            </div>
                            <div class="moods-grid">
                              <For each={sec.items}>
                                {(entry) => (
                                  <button
                                    type="button"
                                    class="mood-tile"
                                    onClick={() => void openMoodGenreTile(entry.tile)}
                                  >
                                    <Show when={entry.matchedTrack}>
                                      <div class="mood-tile-art">
                                        <TrackArt
                                          url={entry.matchedTrack!.thumbnailUrl}
                                          videoId={entry.matchedTrack!.videoId}
                                          title={entry.tile.title}
                                          size={360}
                                        />
                                      </div>
                                    </Show>
                                    <div
                                      class="mood-tile-tint"
                                      style={{
                                        background: `linear-gradient(135deg, ${entry.tile.colorHex}cc 0%, ${entry.tile.colorHex}70 55%, rgba(12, 12, 16, 0.86) 100%)`,
                                      }}
                                    />
                                    <span class="mood-tile-label">{entry.tile.title}</span>
                                  </button>
                                )}
                              </For>
                            </div>
                          </section>
                        )}
                      </For>
                    </Show>
                  </div>
                );
              })()}
            </Show>

            {/* HISTORY VIEW */}
            <Show when={page() === "history"}>
              <div class="astra-card">
                <div class="shelf-header">
                  <h3>Recently Played</h3>
                  <Show when={historyTracks().length > 0}>
                    <button
                      type="button"
                      class="pill-btn"
                      onClick={() => {
                        setHistoryTracks([]);
                        localStorage.removeItem("bitchord_history");
                      }}
                    >
                      Clear History
                    </button>
                  </Show>
                </div>
                <Show
                  when={historyTracks().length > 0}
                  fallback={
                    <p class="secondary">
                      Tracks you play appear here for one-click replay.
                    </p>
                  }
                >
                  <div class="track-list">
                    <For each={historyTracks()}>
                      {(track) => (
                        <div
                          classList={{
                            "track-row": true,
                            active: currentTrack()?.videoId === track.videoId,
                          }}
                          onClick={() => void playTrack(track)}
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
                            <div class="row-sub">{track.artist}</div>
                          </div>
                          <span class="row-duration">{track.duration ?? ""}</span>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
              </div>
            </Show>

            {/* LOCAL AUDIO VIEW */}
            <Show when={page() === "local"}>
              <div class="astra-card">
                <h3>Play &amp; Probe Local Audio (FLAC / WAV / MP3 / M4A / OGG)</h3>
                <p class="secondary">
                  Decoded in Rust via Symphonia with zero-copy routing into WASAPI Shared or Exclusive.
                </p>
                <div class="search-bar-hero" style={{ "margin-top": "12px" }}>
                  <div class="search-input-wrap">
                    <LocalShelfIcon size={16} />
                    <input
                      type="text"
                      value={localPath()}
                      onInput={(e) => setLocalPath(e.currentTarget.value)}
                      placeholder="C:\\Users\\Lenovo\\Music\\track.flac"
                    />
                  </div>
                  <button
                    type="button"
                    class="pill-btn"
                    onClick={async () => {
                      if (!localPath().trim()) return;
                      try {
                        setProbeResult(await probeLocalAudio(localPath().trim()));
                      } catch (e) {
                        setStatusError(String(e));
                      }
                    }}
                  >
                    Probe
                  </button>
                  <button
                    type="button"
                    class="pill-btn primary"
                    onClick={async () => {
                      if (!localPath().trim()) return;
                      manualStopLock = true;
                      try {
                        const st = await audioPlayFile(
                          localPath().trim(),
                          localPath().split(/[\\/]/).pop() || "Local Track",
                          "Local Audio File"
                        );
                        manualStopLock = false;
                        setAudioState(st);
                        setCurrentTrack({
                          videoId: `local:${localPath()}`,
                          title: localPath().split(/[\\/]/).pop() || "Local Track",
                          artist: "Local Audio File",
                          duration: null,
                          thumbnailUrl: null,
                        });
                      } catch (e) {
                        manualStopLock = false;
                        setStatusError(String(e));
                      }
                    }}
                  >
                    Play Local
                  </button>
                </div>

                <Show when={probeResult()}>
                  <div class="kv-row">
                    <span>Codec</span>
                    <strong>{probeResult()!.codec}</strong>
                  </div>
                  <div class="kv-row">
                    <span>Sample Rate / Channels</span>
                    <strong>
                      {probeResult()!.sampleRateHz ?? "-"} Hz · {probeResult()!.channels ?? "-"} ch
                    </strong>
                  </div>
                </Show>
              </div>
            </Show>

            {/* AUDIO & DSP VIEW */}
            <Show when={page() === "audio"}>
              <div class="astra-grid-2">
                <div class="astra-card">
                  <h3>WASAPI Output Device</h3>
                  <p class="secondary">
                    Active: {audioState().deviceName ?? "System Default"} ({audioState().effectiveMode})
                  </p>
                  <div class="chip-row" style={{ "margin-bottom": "12px" }}>
                    <button
                      type="button"
                      classList={{ chip: true, active: outputMode() === "shared" }}
                      onClick={() => void applyOutputConfig("shared", selectedDevice())}
                    >
                      WASAPI Shared
                    </button>
                    <button
                      type="button"
                      classList={{ chip: true, active: outputMode() === "wasapi_exclusive" }}
                      onClick={() =>
                        void applyOutputConfig("wasapi_exclusive", selectedDevice())
                      }
                    >
                      WASAPI Exclusive
                    </button>
                  </div>
                  <div class="chip-row">
                    <button
                      type="button"
                      classList={{ chip: true, active: selectedDevice() === null }}
                      onClick={() => void applyOutputConfig(outputMode(), null)}
                    >
                      Default Device
                    </button>
                    <For each={devices()}>
                      {(dev) => (
                        <button
                          type="button"
                          classList={{ chip: true, active: selectedDevice() === dev.name }}
                          onClick={() => void applyOutputConfig(outputMode(), dev.name)}
                        >
                          {dev.name}
                        </button>
                      )}
                    </For>
                  </div>
                </div>

                <div class="astra-card">
                  <h3>Signal Processing Chain</h3>
                  <div class="kv-row">
                    <span>Bit-Perfect Mode (Bypass DSP)</span>
                    <button
                      type="button"
                      classList={{ chip: true, active: dsp().bitPerfect }}
                      onClick={() => void applyDsp({ bitPerfect: !dsp().bitPerfect })}
                    >
                      {dsp().bitPerfect ? "Enabled" : "Off"}
                    </button>
                  </div>
                  <div class="kv-row">
                    <span>-14 LUFS Loudness Normalization</span>
                    <button
                      type="button"
                      classList={{ chip: true, active: dsp().loudnessNormEnabled }}
                      onClick={() =>
                        void applyDsp({
                          loudnessNormEnabled: !dsp().loudnessNormEnabled,
                        })
                      }
                    >
                      {dsp().loudnessNormEnabled ? "Active" : "Off"}
                    </button>
                  </div>
                  <div class="kv-row">
                    <span>Spatial Audio</span>
                    <button
                      type="button"
                      classList={{ chip: true, active: dsp().spatialEnabled }}
                      onClick={() =>
                        void applyDsp({ spatialEnabled: !dsp().spatialEnabled })
                      }
                    >
                      {dsp().spatialEnabled ? "Wide" : "Off"}
                    </button>
                  </div>
                  <div class="kv-row">
                    <span>Preamp ({dsp().preampDb.toFixed(1)} dB)</span>
                    <input
                      type="range"
                      min={-12}
                      max={6}
                      step={0.5}
                      value={dsp().preampDb}
                      onInput={(e) =>
                        void applyDsp({ preampDb: Number(e.currentTarget.value) })
                      }
                      style={{ width: "140px", "accent-color": "var(--nav-accent)" }}
                    />
                  </div>
                </div>
              </div>

              <div class="astra-card">
                <div class="shelf-header">
                  <h3>10-Band Parametric Equalizer</h3>
                  <div class="chip-row">
                    <button
                      type="button"
                      classList={{ chip: true, active: dsp().eqEnabled }}
                      onClick={() => void applyDsp({ eqEnabled: !dsp().eqEnabled })}
                    >
                      {dsp().eqEnabled ? "EQ Active" : "EQ Bypassed"}
                    </button>
                    <For each={Object.entries(EQ_PRESETS)}>
                      {([name, gains]) => (
                        <button
                          type="button"
                          class="chip"
                          onClick={() =>
                            void applyDsp({ eqEnabled: true, bandGainsDb: [...gains] })
                          }
                        >
                          {name}
                        </button>
                      )}
                    </For>
                  </div>
                </div>

                <div class="eq-grid">
                  <For each={EQ_BAND_LABELS}>
                    {(freq, idx) => (
                      <div class="eq-band">
                        <span class="eq-gain">
                          {dsp().bandGainsDb[idx()] >= 0 ? "+" : ""}
                          {dsp().bandGainsDb[idx()].toFixed(1)}
                        </span>
                        <input
                          class="eq-slider-vertical"
                          type="range"
                          min={-12}
                          max={12}
                          step={0.5}
                          value={dsp().bandGainsDb[idx()]}
                          onInput={(e) => {
                            const gains = [...dsp().bandGainsDb];
                            gains[idx()] = Number(e.currentTarget.value);
                            void applyDsp({ eqEnabled: true, bandGainsDb: gains });
                          }}
                        />
                        <span class="eq-freq">{freq}Hz</span>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </Show>

            {/* SETTINGS VIEW (Grouped Apple / BitChord Settings Layout) */}
            <Show when={page() === "settings"}>
              {(() => {
                const q = () => settingsSearch().trim().toLowerCase();
                const matches = (text: string) => !q() || text.toLowerCase().includes(q());
                const sec = () => settingsSection();

                const exportBackupJson = () => {
                  const payload = {
                    app: "FungChord",
                    exportedAt: new Date().toISOString(),
                    playlists: playlists(),
                    history: historyTracks(),
                    listenStats: listenStats(),
                    subscribedArtists: subscribedArtists(),
                  };
                  const blob = new Blob([JSON.stringify(payload, null, 2)], {
                    type: "application/json",
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `fungchord-backup-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                };

                return (
                  <div class="settings-page">
                    <div class="settings-header-bar">
                      <Show
                        when={sec()}
                        fallback={<h2 class="settings-heading">Settings</h2>}
                      >
                        <div class="settings-sub-header">
                          <button
                            type="button"
                            class="pill-btn"
                            onClick={() => setSettingsSection(null)}
                          >
                            <ChevronLeftIcon size={14} /> Settings
                          </button>
                          <h2 class="settings-heading">{sec()}</h2>
                        </div>
                      </Show>
                    </div>

                    <Show when={!sec()}>
                      <div class="settings-search-pill">
                        <SearchIcon size={16} />
                        <input
                          type="text"
                          value={settingsSearch()}
                          onInput={(e) => setSettingsSearch(e.currentTarget.value)}
                          placeholder="Search settings"
                        />
                        <Show when={q()}>
                          <button
                            type="button"
                            class="search-clear-btn"
                            onClick={() => setSettingsSearch("")}
                          >
                            Clear
                          </button>
                        </Show>
                      </div>

                      {/* Group 1: Account & Integrations / Social / Cross Control */}
                      <Show
                        when={
                          matches("Account & integrations YouTube Google") ||
                          matches("Listen together Share code") ||
                          matches("Cross Control Settings Android Wi-Fi")
                        }
                      >
                        <div class="settings-group-card">
                          <Show when={matches("Account & integrations YouTube Google")}>
                            <button
                              type="button"
                              class="settings-row"
                              onClick={() => setSettingsSection("Account & integrations")}
                            >
                              <span class="settings-row-icon"><UserIcon size={17} /></span>
                              <div class="settings-row-text">
                                <div class="settings-row-title">Account &amp; integrations</div>
                                <div class="settings-row-sub">
                                  {ytSignedIn()
                                    ? `Signed in as ${ytAccountName() || "Google Account"}`
                                    : "Sign in to sync YouTube Music history & playlists"}
                                </div>
                              </div>
                              <ChevronRightIcon size={15} class="settings-chevron" />
                            </button>
                          </Show>

                          <Show when={matches("Listen together Share code")}>
                            <button
                              type="button"
                              class="settings-row"
                              onClick={() => setSettingsSection("Listen together")}
                            >
                              <span class="settings-row-icon"><UsersGroupIcon size={17} /></span>
                              <div class="settings-row-text">
                                <div class="settings-row-title">Listen together</div>
                                <div class="settings-row-sub">
                                  Share a code and play the same music, in time
                                </div>
                              </div>
                              <ChevronRightIcon size={15} class="settings-chevron" />
                            </button>
                          </Show>

                          <Show when={matches("Cross Control Settings Android Wi-Fi")}>
                            <button
                              type="button"
                              class="settings-row"
                              onClick={() => setSettingsSection("Cross Control Settings")}
                            >
                              <span class="settings-row-icon"><SmartphoneIcon size={17} /></span>
                              <div class="settings-row-text">
                                <div class="settings-row-title">Cross Control Settings</div>
                                <div class="settings-row-sub">
                                  Control this PC from FungChord Android on Wi-Fi
                                </div>
                              </div>
                              <ChevronRightIcon size={15} class="settings-chevron" />
                            </button>
                          </Show>
                        </div>
                      </Show>

                      {/* Section: AUDIO QUALITY */}
                      <Show
                        when={
                          matches("Music sources order") ||
                          matches("Direct source stream") ||
                          matches("Audio quality Lossless WASAPI EQ") ||
                          matches("Dolby Atmos Spatial Audio")
                        }
                      >
                        <div class="settings-section-label">AUDIO QUALITY</div>
                        <div class="settings-group-card">
                          <Show when={matches("Music sources order")}>
                            <button
                              type="button"
                              class="settings-row"
                              onClick={() => setSettingsSection("Music sources")}
                            >
                              <span class="settings-row-icon"><PuzzleIcon size={17} /></span>
                              <div class="settings-row-text">
                                <div class="settings-row-title">Music sources</div>
                                <div class="settings-row-sub">
                                  Where audio comes from and the order used
                                </div>
                              </div>
                              <ChevronRightIcon size={15} class="settings-chevron" />
                            </button>
                          </Show>

                          <Show when={matches("Direct source stream")}>
                            <div
                              class="settings-row"
                              onClick={() => setDirectSourceStream((v) => !v)}
                            >
                              <span class="settings-row-icon"><WifiWaveIcon size={17} /></span>
                              <div class="settings-row-text">
                                <div class="settings-row-title">Direct source stream</div>
                                <div class="settings-row-sub">
                                  Stream native Symphonia audio directly via local proxy
                                </div>
                              </div>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={directSourceStream()}
                                classList={{ "settings-switch": true, on: directSourceStream() }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDirectSourceStream((v) => !v);
                                }}
                              />
                            </div>
                          </Show>

                          <Show when={matches("Audio quality Lossless WASAPI EQ")}>
                            <button
                              type="button"
                              class="settings-row"
                              onClick={() => navigate("audio")}
                            >
                              <span class="settings-row-icon"><SlidersIcon size={17} /></span>
                              <div class="settings-row-text">
                                <div class="settings-row-title">Audio quality</div>
                                <div class="settings-row-sub">
                                  WASAPI output, 10-band Parametric EQ &amp; Bit-Perfect DSP
                                </div>
                              </div>
                              <span class="settings-row-value">
                                {dsp().bitPerfect
                                  ? "Bit-Perfect"
                                  : outputMode() === "wasapi_exclusive"
                                    ? "Exclusive"
                                    : "Lossless"}
                              </span>
                              <ChevronRightIcon size={15} class="settings-chevron" />
                            </button>
                          </Show>

                          <Show when={matches("Dolby Atmos Spatial Audio")}>
                            <div
                              class="settings-row"
                              onClick={() =>
                                void applyDsp({ spatialEnabled: !dsp().spatialEnabled })
                              }
                            >
                              <span class="settings-row-icon"><SpeakerIcon size={17} /></span>
                              <div class="settings-row-text">
                                <div class="settings-row-title">Spatial Audio / Atmos</div>
                                <div class="settings-row-sub">
                                  Play the more immersive, surround soundstage when available
                                </div>
                              </div>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={dsp().spatialEnabled}
                                classList={{ "settings-switch": true, on: dsp().spatialEnabled }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void applyDsp({ spatialEnabled: !dsp().spatialEnabled });
                                }}
                              />
                            </div>
                          </Show>
                        </div>
                      </Show>

                      {/* Group 3: System & Preferences List */}
                      <div class="settings-group-card">
                        <Show when={matches("Downloads")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => navigate("downloads")}
                          >
                            <span class="settings-row-icon"><DownloadIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Downloads</div>
                            </div>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("Playback")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => setSettingsSection("Playback")}
                          >
                            <span class="settings-row-icon"><PlayCircleIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Playback</div>
                            </div>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("Content preferences")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => setSettingsSection("Content preferences")}
                          >
                            <span class="settings-row-icon"><RadioIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Content preferences</div>
                            </div>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("Appearance Theme Dark Light OLED")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => setSettingsSection("Appearance")}
                          >
                            <span class="settings-row-icon"><PaletteBrushIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Appearance</div>
                            </div>
                            <span class="settings-row-value">
                              {theme() === "dark"
                                ? "Dark"
                                : theme() === "pitch_black"
                                  ? "OLED"
                                  : "Light"}
                            </span>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("Performance Rust Engine")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => setSettingsSection("Performance")}
                          >
                            <span class="settings-row-icon"><GaugeIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Performance</div>
                            </div>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("Local Music")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => navigate("local")}
                          >
                            <span class="settings-row-icon"><LocalShelfIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Local Music</div>
                            </div>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("Storage Cache")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => setSettingsSection("Storage")}
                          >
                            <span class="settings-row-icon"><DatabaseIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Storage</div>
                            </div>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("Backup and Restore")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => setSettingsSection("Backup and Restore")}
                          >
                            <span class="settings-row-icon"><RefreshIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Backup and Restore</div>
                            </div>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("Miscellaneous Shortcuts")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => setShortcutsOpen(true)}
                          >
                            <span class="settings-row-icon"><SlidersIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Miscellaneous</div>
                            </div>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("Language Bahasa English")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => setSettingsSection("Language")}
                          >
                            <span class="settings-row-icon"><GlobeIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Language</div>
                            </div>
                            <span class="settings-row-value">{appLanguage()}</span>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("Window & system Mica Sidebar")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => setSettingsSection("Window & system")}
                          >
                            <span class="settings-row-icon"><SettingsIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">Window &amp; system</div>
                            </div>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>

                        <Show when={matches("About FungChord BitChord Rust")}>
                          <button
                            type="button"
                            class="settings-row"
                            onClick={() => setSettingsSection("About FungChord")}
                          >
                            <span class="settings-row-icon"><InfoCircleIcon size={17} /></span>
                            <div class="settings-row-text">
                              <div class="settings-row-title">About FungChord</div>
                            </div>
                            <ChevronRightIcon size={15} class="settings-chevron" />
                          </button>
                        </Show>
                      </div>
                    </Show>

                    {/* Sub-pages for Settings */}
                    <Show when={sec() === "Account & integrations"}>
                      <div class="astra-card">
                        <h3>YouTube Music &amp; Google Account</h3>
                        <p class="secondary">
                          Sign in to sync your personalized Home shelves, account history, and Google profile.
                        </p>
                        <div class="chip-row" style={{ "margin-top": "12px" }}>
                          <Show when={!ytSignedIn() && !ytSigninAwaiting()}>
                            <button type="button" class="pill-btn primary" onClick={startSignin}>
                              Sign In with YouTube
                            </button>
                          </Show>
                          <Show when={ytSigninAwaiting()}>
                            <button type="button" class="pill-btn primary" onClick={finishSignin}>
                              Complete Sign-In
                            </button>
                          </Show>
                          <Show when={ytSignedIn()}>
                            <button type="button" class="pill-btn" onClick={signOutYt}>
                              Sign Out ({ytAccountName() || "Google"})
                            </button>
                          </Show>
                        </div>
                      </div>
                    </Show>

                    <Show when={sec() === "Music sources"}>
                      <div class="astra-card">
                        <h3>InnerTube Client Profile</h3>
                        <p class="secondary">
                          Select which InnerTube player client FungChord uses when resolving streams.
                        </p>
                        <div class="chip-row" style={{ "margin-top": "12px" }}>
                          <For
                            each={
                              [
                                ["auto", "AUTO (Smart)"],
                                ["vision_os", "VISIONOS"],
                                ["web_remix", "WEB_REMIX"],
                                ["android_vr", "ANDROID_VR"],
                                ["ios", "IOS"],
                              ] as [PlayerClientProfile, string][]
                            }
                          >
                            {([p, label]) => (
                              <button
                                type="button"
                                classList={{ chip: true, active: clientProfile() === p }}
                                onClick={() => setClientProfile(p)}
                              >
                                {label}
                              </button>
                            )}
                          </For>
                        </div>
                        <label
                          style={{
                            display: "flex",
                            "align-items": "center",
                            gap: "8px",
                            "margin-top": "14px",
                            "font-size": "13px",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={usePoToken()}
                            onChange={(e) => setUsePoToken(e.currentTarget.checked)}
                          />
                          Force BotGuard PoToken mint on non-WEB_REMIX clients
                        </label>
                      </div>
                    </Show>

                    <Show when={sec() === "Appearance"}>
                      <div class="astra-card">
                        <h3>Visual Astra Theme</h3>
                        <p class="secondary">
                          Choose between Dark, OLED Pitch Black, and Light Liquid Glass themes.
                        </p>
                        <div class="theme-segmented" style={{ "max-width": "320px", "margin-top": "12px" }}>
                          <button
                            type="button"
                            classList={{ active: theme() === "dark" }}
                            onClick={() => setTheme("dark")}
                          >
                            Dark
                          </button>
                          <button
                            type="button"
                            classList={{ active: theme() === "pitch_black" }}
                            onClick={() => setTheme("pitch_black")}
                          >
                            OLED
                          </button>
                          <button
                            type="button"
                            classList={{ active: theme() === "light" }}
                            onClick={() => setTheme("light")}
                          >
                            Light
                          </button>
                        </div>
                      </div>
                    </Show>

                    <Show when={sec() === "Playback"}>
                      <div class="astra-card">
                        <h3>Playback &amp; Signal Chain</h3>
                        <div class="kv-row">
                          <span>Auto-advance Up Next queue</span>
                          <button
                            type="button"
                            classList={{ "settings-switch": true, on: autoAdvanceEnabled() }}
                            onClick={() => setAutoAdvanceEnabled((v) => !v)}
                          />
                        </div>
                        <div class="kv-row">
                          <span>-14 LUFS Loudness Normalization</span>
                          <button
                            type="button"
                            classList={{ "settings-switch": true, on: dsp().loudnessNormEnabled }}
                            onClick={() =>
                              void applyDsp({ loudnessNormEnabled: !dsp().loudnessNormEnabled })
                            }
                          />
                        </div>
                        <div class="kv-row">
                          <span>Bit-Perfect Mode (Bypass DSP)</span>
                          <button
                            type="button"
                            classList={{ "settings-switch": true, on: dsp().bitPerfect }}
                            onClick={() => void applyDsp({ bitPerfect: !dsp().bitPerfect })}
                          />
                        </div>
                        <div style={{ "margin-top": "12px" }}>
                          <button
                            type="button"
                            class="pill-btn primary"
                            onClick={() => navigate("audio")}
                          >
                            Open 10-Band EQ &amp; WASAPI Settings
                          </button>
                        </div>
                      </div>
                    </Show>

                    <Show when={sec() === "Performance"}>
                      <div class="astra-card">
                        <h3>FungChord Rust Engine Telemetry</h3>
                        <div class="kv-row">
                          <span>Platform</span>
                          <strong>{engineStatus()?.platform ?? "windows-x86_64"}</strong>
                        </div>
                        <div class="kv-row">
                          <span>UI Stack</span>
                          <strong>{engineStatus()?.uiStack ?? "Tauri v2 + SolidJS (WebView2)"}</strong>
                        </div>
                        <div class="kv-row">
                          <span>Local Stream Proxy</span>
                          <strong>{engineStatus()?.streamProxyUrl ?? "-"}</strong>
                        </div>
                        <div class="kv-row">
                          <span>Audio Pipeline</span>
                          <strong>
                            {audioState().isPlaying
                              ? audioState().isPaused
                                ? "Paused"
                                : "Playing"
                              : "Idle"}{" "}
                            · {audioState().sourceCodec ?? "None"}
                          </strong>
                        </div>
                        <Show when={resolvedPlayback()}>
                          <div class="kv-row">
                            <span>Last Resolve</span>
                            <strong>
                              {resolvedPlayback()!.player.clientUsed} ·{" "}
                              {resolvedPlayback()!.player.resolveMs}ms
                            </strong>
                          </div>
                        </Show>
                      </div>
                    </Show>

                    <Show when={sec() === "Storage"}>
                      <div class="astra-card">
                        <h3>Local Storage</h3>
                        <div class="kv-row">
                          <span>Listening history ({historyTracks().length} tracks)</span>
                          <button
                            type="button"
                            class="pill-btn"
                            onClick={() => {
                              setHistoryTracks([]);
                              localStorage.removeItem("bitchord_history");
                            }}
                          >
                            Clear
                          </button>
                        </div>
                        <div class="kv-row">
                          <span>Search queries ({searchQueryHistory().length} saved)</span>
                          <button
                            type="button"
                            class="pill-btn"
                            onClick={() => {
                              setSearchQueryHistory([]);
                              localStorage.removeItem("bitchord_search_queries");
                            }}
                          >
                            Clear
                          </button>
                        </div>
                        <div class="kv-row">
                          <span>Custom playlists ({playlists().length})</span>
                          <span class="secondary">{playlists().length} stored</span>
                        </div>
                      </div>
                    </Show>

                    <Show when={sec() === "Backup and Restore"}>
                      <div class="astra-card">
                        <h3>Backup &amp; Restore</h3>
                        <p class="secondary">
                          Export your playlists, listening stats, history, and subscribed artists as JSON.
                        </p>
                        <button
                          type="button"
                          class="pill-btn primary"
                          style={{ "margin-top": "10px" }}
                          onClick={exportBackupJson}
                        >
                          Export FungChord Backup (.json)
                        </button>
                      </div>
                    </Show>

                    <Show when={sec() === "Content preferences"}>
                      <div class="astra-card">
                        <h3>Content Preferences</h3>
                        <div class="kv-row">
                          <span>Allow explicit tracks &amp; music videos</span>
                          <button
                            type="button"
                            classList={{ "settings-switch": true, on: explicitContentAllowed() }}
                            onClick={() => setExplicitContentAllowed((v) => !v)}
                          />
                        </div>
                      </div>
                    </Show>

                    <Show when={sec() === "Language"}>
                      <div class="astra-card">
                        <h3>Display Language</h3>
                        <div class="chip-row" style={{ "margin-top": "10px" }}>
                          {["English", "Bahasa Indonesia"].map((lang) => (
                            <button
                              type="button"
                              classList={{ chip: true, active: appLanguage() === lang }}
                              onClick={() => setAppLanguage(lang)}
                            >
                              {lang}
                            </button>
                          ))}
                        </div>
                      </div>
                    </Show>

                    <Show when={sec() === "Window & system"}>
                      <div class="astra-card">
                        <h3>Window &amp; System</h3>
                        <div class="kv-row">
                          <span>Compact Icon Rail Sidebar</span>
                          <button
                            type="button"
                            classList={{ "settings-switch": true, on: sidebarCollapsed() }}
                            onClick={toggleSidebar}
                          />
                        </div>
                        <div class="kv-row">
                          <span>Windows DWM Mica Backdrop</span>
                          <strong>Enabled</strong>
                        </div>
                      </div>
                    </Show>

                    <Show
                      when={
                        sec() === "Listen together" ||
                        sec() === "Cross Control Settings"
                      }
                    >
                      <div class="astra-card">
                        <h3>{sec()}</h3>
                        <p class="secondary" style={{ margin: 0 }}>
                          Planned companion sync feature for FungChord Desktop. Core playback, library, and WASAPI audio engine are active.
                        </p>
                      </div>
                    </Show>

                    <Show when={sec() === "About FungChord"}>
                      <div class="astra-card about-fungchord-card">
                        <div style={{ display: "flex", "align-items": "center", gap: "14px", "margin-bottom": "12px" }}>
                          <FungChordLogoIcon size={44} />
                          <div>
                            <h3 style={{ margin: 0 }}>FungChord Desktop</h3>
                            <div class="secondary" style={{ "font-size": "12.5px" }}>
                              Version {engineStatus()?.version ?? "0.1.0"} · Rust + Tauri v2 + SolidJS
                            </div>
                          </div>
                        </div>
                        <p class="secondary" style={{ "font-size": "13px", "line-height": 1.6, margin: 0 }}>
                          FungChord is a lightweight native Windows rewrite of the open-source{" "}
                          <strong>BitChord Desktop Revived</strong> project, engineered in Rust for
                          low memory usage, compact installer size, and native WASAPI audio.
                        </p>
                      </div>
                    </Show>
                  </div>
                );
              })()}
            </Show>
          </main>

          {/* Right Side Panel (320px Glass Overlay on Home/Explore, Solid on Others) */}
          <Show when={sidePanelOpen()}>
            <aside
              classList={{
                "astra-sidepanel": true,
                "glass-overlay": isOverlayHomePanel(),
              }}
            >
              <div class="sidepanel-header">
                <div class="sidepanel-tabs">
                  <button
                    type="button"
                    classList={{ active: sidePanelTab() === "lyrics" }}
                    onClick={() => setSidePanelTab("lyrics")}
                  >
                    <LyricsIcon size={14} /> Lyrics
                  </button>
                  <button
                    type="button"
                    classList={{ active: sidePanelTab() === "queue" }}
                    onClick={() => setSidePanelTab("queue")}
                  >
                    <QueueIcon size={14} /> Up Next
                  </button>
                </div>
              </div>

              <div class="sidepanel-body">
                <Show when={sidePanelTab() === "queue"}>
                  <Show when={currentTrack()}>
                    <div class="queue-section-label">Now Playing</div>
                    <div class="track-row active">
                      <TrackArt
                        class="row-thumb"
                        url={currentTrack()!.thumbnailUrl}
                        videoId={currentTrack()!.videoId}
                        title={currentTrack()!.title}
                        size={120}
                      />
                      <div class="row-text">
                        <div class="row-title">{currentTrack()!.title}</div>
                        <div class="row-sub">{currentTrack()!.artist}</div>
                      </div>
                    </div>
                  </Show>

                  <div class="queue-section-label">
                    Playing Next ({queue().length})
                  </div>
                  <Show
                    when={queue().length > 0}
                    fallback={
                      <p class="secondary" style={{ "font-size": "12.5px", padding: "6px" }}>
                        Play a track to generate an Up Next YouTube Music radio queue, or click + on any song.
                      </p>
                    }
                  >
                    <div class="track-list">
                      <For each={queue()}>
                        {(item, idx) => (
                          <div
                            class="track-row"
                            onClick={() => {
                              const rest = queue().slice(idx() + 1);
                              setQueue(rest);
                              void playTrack(item, { keepQueue: rest.length > 0 });
                            }}
                          >
                            <TrackArt
                              class="row-thumb"
                              url={item.thumbnailUrl}
                              videoId={item.videoId}
                              title={item.title}
                              size={120}
                            />
                            <div class="row-text">
                              <div class="row-title">{item.title}</div>
                              <div class="row-sub">{item.artist}</div>
                            </div>
                            <span class="row-duration">{item.duration ?? ""}</span>
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>
                </Show>

                <Show when={sidePanelTab() === "lyrics"}>
                  <LyricsView
                    lyrics={lyrics()}
                    loading={lyricsLoading()}
                    positionMs={audioState().positionMs}
                    variant="panel"
                    onSeekMs={(ms) => void audioSeekMs(ms)}
                  />
                </Show>
              </div>
            </aside>
          </Show>
        </div>

        {/* Floating Apple Music Bottom Dock */}
        <div class="floating-dock-anchor">
          <footer class="floating-player-dock">
            <div class="dock-left">
              <button
                type="button"
                class="dock-art-btn"
                onClick={() => setFullscreenOpen(true)}
                title="Open Fullscreen Now Playing (F)"
              >
                <TrackArt
                  url={currentTrack()?.thumbnailUrl}
                  videoId={currentTrack()?.videoId}
                  title={currentTrack()?.title ?? "FungChord"}
                  size={160}
                  loading="eager"
                />
              </button>
              <div class="dock-meta">
                <div class="dock-title">
                  {currentTrack()?.title ?? "Not Playing"}
                </div>
                <div class="dock-sub">
                  {resolvingTrack()
                    ? "Resolving audio stream..."
                    : currentTrack()?.artist ?? "Select any track to start listening"}
                </div>
                <Show when={statusError()}>
                  <div class="dock-error-banner" title={statusError()}>
                    {statusError()}
                  </div>
                </Show>
              </div>
            </div>

            <div class="dock-center">
              <div class="dock-controls">
                <button
                  type="button"
                  class="dock-icon-btn"
                  onClick={() => void playPrevTrack()}
                  title="Previous (Ctrl+Left)"
                >
                  <PrevIcon size={15} />
                </button>
                <button
                  type="button"
                  class="dock-play-btn"
                  onClick={() => void togglePlayPause()}
                  title="Play / Pause (Space)"
                >
                  {audioState().isPlaying && !audioState().isPaused ? (
                    <PauseIcon size={15} />
                  ) : (
                    <PlayIcon size={15} />
                  )}
                </button>
                <button
                  type="button"
                  class="dock-icon-btn"
                  onClick={() => void playNextInQueue()}
                  title="Next (Ctrl+Right)"
                >
                  <NextIcon size={15} />
                </button>
              </div>
              <div class="dock-scrub">
                <span>{formatMs(audioState().positionMs)}</span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, activeDurationMs())}
                  value={Math.min(audioState().positionMs, Math.max(1, activeDurationMs()))}
                  onInput={(e) => void audioSeekMs(Number(e.currentTarget.value))}
                />
                <span>{activeDurationMs() > 0 ? formatMs(activeDurationMs()) : "--:--"}</span>
              </div>
            </div>

            <div class="dock-right">
              <VolumeIcon size={15} />
              <input
                class="dock-volume"
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={dsp().volume}
                onInput={(e) => void applyDsp({ volume: Number(e.currentTarget.value) })}
              />
              <button
                type="button"
                classList={{
                  "dock-icon-btn": true,
                  active: sidePanelOpen() && sidePanelTab() === "lyrics",
                }}
                onClick={() => openPanelTab("lyrics")}
                title="Lyrics (Ctrl+L)"
              >
                <LyricsIcon size={15} />
              </button>
              <button
                type="button"
                classList={{
                  "dock-icon-btn": true,
                  active: sidePanelOpen() && sidePanelTab() === "queue",
                }}
                onClick={() => openPanelTab("queue")}
                title="Up Next Queue (Ctrl+U)"
              >
                <QueueIcon size={15} />
              </button>
              <button
                type="button"
                class="dock-icon-btn"
                onClick={() => setFullscreenOpen(true)}
                title="Fullscreen Now Playing (F)"
              >
                <ExpandIcon size={14} />
              </button>
              <Show when={audioState().isPlaying}>
                <button
                  type="button"
                  class="pill-btn"
                  style={{ padding: "4px 10px", "font-size": "11px" }}
                  onClick={async () => {
                    manualStopLock = true;
                    setAudioState(await audioStop());
                  }}
                >
                  Stop
                </button>
              </Show>
            </div>
          </footer>
        </div>
      </div>

      {/* Fullscreen Now Playing Overlay */}
      <FullscreenPlayer
        open={fullscreenOpen()}
        layout={fullscreenLayout()}
        onChangeLayout={setFullscreenLayout}
        onClose={() => setFullscreenOpen(false)}
        track={currentTrack()}
        audioState={audioState()}
        lyrics={lyrics()}
        lyricsLoading={lyricsLoading()}
        videoUrl={resolvedPlayback()?.proxiedVideoUrl ?? null}
        volume={dsp().volume}
        onTogglePlay={() => void togglePlayPause()}
        onPrev={() => void playPrevTrack()}
        onNext={() => void playNextInQueue()}
        onSeekMs={(ms) => void audioSeekMs(ms)}
        onVolumeChange={(v) => void applyDsp({ volume: v })}
      />

      {/* Quick Search Ctrl+K & Shortcuts Help Ctrl+/ */}
      <QuickSearchModal
        open={quickSearchOpen()}
        query={searchQuery()}
        results={searchResults()}
        loading={searchLoading()}
        onClose={() => setQuickSearchOpen(false)}
        onQueryChange={setSearchQuery}
        onSubmitSearch={() => void runSearch("all")}
        onPlayTrack={(t) => {
          if (t.kind === "artist") {
            navigate("search");
          }
          void openSearchItem(t);
        }}
        onQueueTrack={addToQueue}
      />

      <ShortcutsModal
        open={shortcutsOpen()}
        onClose={() => setShortcutsOpen(false)}
      />

      <NewPlaylistModal
        open={newPlaylistOpen()}
        onClose={() => setNewPlaylistOpen(false)}
        onCreate={(name) => createPlaylist(name, currentTrack() ? [currentTrack()!] : [])}
      />

      <ImportSpotifyModal
        open={importPlaylistOpen()}
        onClose={() => setImportPlaylistOpen(false)}
        onImportByQuery={(name, q) => void importPlaylistByQuery(name, q)}
      />
    </div>
  );
}

export default App;
