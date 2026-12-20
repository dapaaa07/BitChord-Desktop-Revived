import type { Component } from "solid-js";

type IconProps = { size?: number; class?: string };

export const BitChordLogoIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 24} height={p.size ?? 24} viewBox="0 0 28 24" fill="none" class={p.class}>
    <path
      d="M2.5 5.2C9.5 8.6 18.5 8.6 25.5 5.2"
      stroke="currentColor"
      stroke-width="2.6"
      stroke-linecap="round"
    />
    <path
      d="M4.2 11.4C10.2 14.3 17.8 14.3 23.8 11.4"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
    />
    <path
      d="M6.4 17.4C11.2 19.7 16.8 19.7 21.6 17.4"
      stroke="currentColor"
      stroke-width="2.4"
      stroke-linecap="round"
    />
  </svg>
);

export const FungChordLogoIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 26} height={p.size ?? 26} viewBox="0 0 28 28" fill="none" class={p.class}>
    <rect x="0.5" y="0.5" width="27" height="27" rx="7" fill="#FACC15" />
    <path
      d="M5.2 8.8C10.8 12.1 17.2 12.1 22.8 8.8"
      stroke="#09090B"
      stroke-width="2.5"
      stroke-linecap="round"
    />
    <path
      d="M6.7 14.3C11.3 17.0 16.7 17.0 21.3 14.3"
      stroke="#09090B"
      stroke-width="2.4"
      stroke-linecap="round"
    />
    <path
      d="M8.5 19.7C11.9 21.7 16.1 21.7 19.5 19.7"
      stroke="#09090B"
      stroke-width="2.3"
      stroke-linecap="round"
    />
  </svg>
);

export const HomeIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="currentColor" class={p.class}>
    <path d="M11.37 2.27a1 1 0 0 1 1.26 0l8 6.5A1 1 0 0 1 21 9.55V20a1.5 1.5 0 0 1-1.5 1.5h-4.75a.75.75 0 0 1-.75-.75V15a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v5.75a.75.75 0 0 1-.75.75H4.5A1.5 1.5 0 0 1 3 20V9.55a1 1 0 0 1 .37-.78l8-6.5Z" />
  </svg>
);

export const NewGridIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="currentColor" class={p.class}>
    <rect x="3.5" y="3.5" width="7.2" height="7.2" rx="1.6" />
    <rect x="13.3" y="3.5" width="7.2" height="7.2" rx="1.6" />
    <rect x="3.5" y="13.3" width="7.2" height="7.2" rx="1.6" />
    <rect x="13.3" y="13.3" width="7.2" height="7.2" rx="1.6" />
  </svg>
);

export const SearchIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.8-3.8" />
  </svg>
);

export const RadioIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class={p.class}>
    <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
    <path d="M8.5 8.5a5 5 0 0 0 0 7" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
    <path d="M5.6 5.6a9 9 0 0 0 0 12.8" />
    <path d="M18.4 5.6a9 9 0 0 1 0 12.8" />
  </svg>
);

export const LibraryStackIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="currentColor" class={p.class}>
    <rect x="7" y="3" width="10" height="1.8" rx="0.9" opacity="0.55" />
    <rect x="5.5" y="6" width="13" height="2" rx="1" opacity="0.8" />
    <rect x="4.5" y="9.2" width="15" height="11.8" rx="2.4" />
  </svg>
);

export const HistoryIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);

export const DownloadIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <path d="M12 4v11" />
    <polyline points="7.5 11.5 12 16 16.5 11.5" />
    <path d="M5 19.5h14" />
  </svg>
);

export const LocalShelfIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class={p.class}>
    <line x1="5" y1="5" x2="5" y2="19" />
    <line x1="9" y1="5" x2="9" y2="19" />
    <line x1="13" y1="5" x2="13" y2="19" />
    <line x1="16.5" y1="5.2" x2="19.5" y2="18.8" />
  </svg>
);

export const SlidersIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <line x1="4" y1="21" x2="4" y2="14" />
    <line x1="4" y1="10" x2="4" y2="3" />
    <line x1="12" y1="21" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12" y2="3" />
    <line x1="20" y1="21" x2="20" y2="16" />
    <line x1="20" y1="12" x2="20" y2="3" />
    <line x1="2" y1="14" x2="6" y2="14" />
    <line x1="10" y1="8" x2="14" y2="8" />
    <line x1="18" y1="16" x2="22" y2="16" />
  </svg>
);

export const SettingsIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.4 1.13H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

export const PlayIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="currentColor" class={p.class}>
    <path d="M6.5 4.8c0-.9 1-1.4 1.7-.9l11.2 7.2c.7.4.7 1.4 0 1.8L8.2 20.1c-.7.5-1.7 0-1.7-.9V4.8Z" />
  </svg>
);

export const PauseIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="currentColor" class={p.class}>
    <rect x="6" y="4.5" width="4" height="15" rx="1.4" />
    <rect x="14" y="4.5" width="4" height="15" rx="1.4" />
  </svg>
);

export const PrevIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="currentColor" class={p.class}>
    <rect x="4" y="5" width="2.4" height="14" rx="1" />
    <path d="M18.8 5.2c.7-.4 1.5.1 1.5.9v11.8c0 .8-.8 1.3-1.5.9L8.4 12.9a1 1 0 0 1 0-1.8l10.4-5.9Z" />
  </svg>
);

export const NextIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="currentColor" class={p.class}>
    <rect x="17.6" y="5" width="2.4" height="14" rx="1" />
    <path d="M5.2 5.2C4.5 4.8 3.7 5.3 3.7 6.1v11.8c0 .8.8 1.3 1.5.9l10.4-5.9a1 1 0 0 0 0-1.8L5.2 5.2Z" />
  </svg>
);

export const QueueIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class={p.class}>
    <line x1="4" y1="6" x2="20" y2="6" />
    <line x1="4" y1="12" x2="16" y2="12" />
    <line x1="4" y1="18" x2="13" y2="18" />
    <polygon points="18 14 22 16.5 18 19 18 14" fill="currentColor" stroke="none" />
  </svg>
);

export const LyricsIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <path d="M5 7h10a4 4 0 0 1 4 4v1a4 4 0 0 1-4 4H9l-4 3v-3a4 4 0 0 1-4-4v-1a4 4 0 0 1 4-4Z" />
    <path d="M8 11h6" />
    <path d="M8 13.5h4" />
  </svg>
);

export const ExpandIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 15} height={p.size ?? 15} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);

export const ChevronDownIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <polyline points="6 9 12 15 18 9" />
  </svg>
);

export const ChevronLeftIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <polyline points="15 18 9 12 15 6" />
  </svg>
);

export const ChevronRightIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

export const VolumeIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 15} height={p.size ?? 15} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
);

export const PlusIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 15} height={p.size ?? 15} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" class={p.class}>
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);

export const RefreshIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 15} height={p.size ?? 15} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <polyline points="23 4 23 10 17 10" />
    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
  </svg>
);

export const SidebarIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <line x1="9" y1="4" x2="9" y2="20" />
  </svg>
);

export const SpotifyIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 38} height={p.size ?? 38} viewBox="0 0 24 24" fill="currentColor" class={p.class}>
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Zm4.58 14.42c-.18.3-.57.39-.86.21-2.36-1.44-5.34-1.77-8.85-.97-.34.08-.68-.13-.76-.47-.08-.34.13-.68.47-.76 3.84-.88 7.13-.5 9.79 1.13.3.18.39.57.21.86Zm1.22-2.72c-.23.37-.71.49-1.08.26-2.7-1.66-6.82-2.14-10.01-1.17-.42.13-.86-.11-.99-.52-.13-.42.11-.86.52-.99 3.65-1.11 8.18-.57 11.3 1.34.37.23.49.71.26 1.08Zm.11-2.83C14.67 8.95 9.33 8.77 6.24 9.71c-.5.15-1.03-.13-1.18-.63-.15-.5.13-1.03.63-1.18 3.55-1.08 9.45-.87 13.18 1.35.45.27.6.85.33 1.3-.27.45-.85.6-1.29.32Z" />
  </svg>
);

export const MoodEnergyIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 92} height={p.size ?? 92} viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" class={p.class}>
    <polygon points="56,14 24,54 48,54 42,86 76,46 52,46" />
  </svg>
);

export const MoodRelaxIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 92} height={p.size ?? 92} viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="1.8" class={p.class}>
    <ellipse cx="50" cy="70" rx="28" ry="12" />
    <ellipse cx="50" cy="49" rx="21" ry="9.5" />
    <ellipse cx="50" cy="31" rx="14" ry="7.5" />
  </svg>
);

export const MoodBlueIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 92} height={p.size ?? 92} viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" class={p.class}>
    <path d="M26 30 C52 18, 76 28, 72 40 C68 50, 32 48, 34 58 C36 68, 66 64, 64 74 C62 82, 42 82, 44 88" />
  </svg>
);

export const MoodSparkleIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 92} height={p.size ?? 92} viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" class={p.class}>
    <path d="M50 12 Q55 45 88 50 Q55 55 50 88 Q45 55 12 50 Q45 45 50 12 Z" />
  </svg>
);

export const MoodFocusIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 92} height={p.size ?? 92} viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="1.8" class={p.class}>
    <circle cx="50" cy="50" r="34" />
    <circle cx="50" cy="50" r="22" />
    <circle cx="50" cy="50" r="10" />
  </svg>
);

export const StarIcon: Component<IconProps & { filled?: boolean }> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill={p.filled ? "currentColor" : "none"} stroke="currentColor" stroke-width="2" stroke-linejoin="round" class={p.class}>
    <polygon points="12 2.8 14.9 8.7 21.4 9.6 16.7 14.2 17.8 20.7 12 17.6 6.2 20.7 7.3 14.2 2.6 9.6 9.1 8.7 12 2.8" />
  </svg>
);

export const ShuffleIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <polyline points="16 3 21 3 21 8" />
    <line x1="4" y1="20" x2="21" y2="3" />
    <polyline points="21 16 21 21 16 21" />
    <line x1="15" y1="15" x2="21" y2="21" />
    <line x1="4" y1="4" x2="9" y2="9" />
  </svg>
);

export const UserIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <circle cx="12" cy="8.5" r="3.5" />
    <path d="M5 19.5c1.5-3.4 4.2-5 7-5s5.5 1.6 7 5" />
  </svg>
);

export const UsersGroupIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <circle cx="9" cy="8" r="3" />
    <path d="M3.5 19c1-3 3.2-4.5 5.5-4.5s4.5 1.5 5.5 4.5" />
    <circle cx="16.5" cy="9.5" r="2.2" />
    <path d="M16.5 14.5c2 0 3.7 1.2 4.5 3.5" />
  </svg>
);

export const SmartphoneIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
    <line x1="10.5" y1="18.5" x2="13.5" y2="18.5" />
  </svg>
);

export const PuzzleIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <path d="M19 10h-1.2a2.2 2.2 0 0 1 0-4.4H19a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1h-3.6a2.2 2.2 0 0 0-4.4 0H7a1 1 0 0 0-1 1v3.6a2.2 2.2 0 0 0 0 4.4V16a1 1 0 0 0 1 1h3.6a2.2 2.2 0 0 1 4.4 0H19a1 1 0 0 0 1-1v-5a1 1 0 0 0-1-1Z" />
  </svg>
);

export const WifiWaveIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" class={p.class}>
    <circle cx="12" cy="18.5" r="1.3" fill="currentColor" stroke="none" />
    <path d="M8.5 15a5 5 0 0 1 7 0" />
    <path d="M5.2 11.5a9.6 9.6 0 0 1 13.6 0" />
    <path d="M2.2 8a14 14 0 0 1 19.6 0" />
  </svg>
);

export const SpeakerIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <rect x="5" y="3" width="14" height="18" rx="2.5" />
    <circle cx="12" cy="14" r="3.5" />
    <circle cx="12" cy="7" r="1" fill="currentColor" stroke="none" />
  </svg>
);

export const PlayCircleIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <circle cx="12" cy="12" r="9" />
    <polygon points="10 8.5 16 12 10 15.5 10 8.5" fill="currentColor" stroke="none" />
  </svg>
);

export const PaletteBrushIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <path d="m18.5 3.5-8.2 8.2a3 3 0 0 0-.8 1.5l-.4 1.9 1.9-.4a3 3 0 0 0 1.5-.8l8.2-8.2a1.5 1.5 0 0 0-2.2-2.2Z" />
    <path d="M8.5 15.5c-2 .5-3.5 2-4 4 2.2 0 4.3-.8 5.2-2.6" />
  </svg>
);

export const GaugeIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" class={p.class}>
    <path d="M12 14l3.8-3.8" />
    <path d="M4.6 17a8.5 8.5 0 1 1 14.8 0" />
  </svg>
);

export const DatabaseIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class={p.class}>
    <rect x="4" y="5" width="16" height="14" rx="2.5" />
    <line x1="4" y1="11" x2="20" y2="11" />
    <circle cx="8" cy="15" r="1" fill="currentColor" stroke="none" />
  </svg>
);

export const GlobeIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" class={p.class}>
    <circle cx="12" cy="12" r="9" />
    <ellipse cx="12" cy="12" rx="4" ry="9" />
    <line x1="3.5" y1="12" x2="20.5" y2="12" />
  </svg>
);

export const InfoCircleIcon: Component<IconProps> = (p) => (
  <svg width={p.size ?? 17} height={p.size ?? 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" class={p.class}>
    <circle cx="12" cy="12" r="9" />
    <line x1="12" y1="11" x2="12" y2="16.5" />
    <circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none" />
  </svg>
);
