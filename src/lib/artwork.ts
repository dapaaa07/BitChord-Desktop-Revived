export function formatMs(ms?: number | null): string {
  if (!ms || ms < 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function normalizeArtworkUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  return trimmed;
}

export function highResArtwork(url?: string | null, size = 544): string | null {
  const normalized = normalizeArtworkUrl(url);
  if (!normalized) return null;
  if (
    (normalized.includes("lh3.googleusercontent.com") ||
      normalized.includes("yt3.ggpht.com")) &&
    /=w\d+-h\d+/i.test(normalized)
  ) {
    return normalized.replace(/=w\d+-h\d+[^&\s]*/i, `=w${size}-h${size}-l90-rj`);
  }
  return normalized;
}

export function artworkCandidates(
  url?: string | null,
  videoId?: string | null,
  size = 544
): string[] {
  const out: string[] = [];
  const pushUnique = (u?: string | null) => {
    if (u && !out.includes(u)) out.push(u);
  };

  const raw = normalizeArtworkUrl(url);
  const hi = highResArtwork(raw, size);

  if (hi && raw && hi !== raw) {
    // Prefer resized square art first, then exact original signed URL as immediate fallback
    pushUnique(hi);
    pushUnique(raw);
  } else {
    pushUnique(raw);
  }

  if (videoId && !videoId.startsWith("local:") && /^[A-Za-z0-9_-]{8,15}$/.test(videoId)) {
    pushUnique(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
  }

  return out;
}

const ACCENT_PALETTE: [string, string, string][] = [
  ["#FA586A", "#4C1D3D", "#15172E"],
  ["#FF6B4A", "#5C1B28", "#181520"],
  ["#3B82F6", "#1E295E", "#0F172A"],
  ["#10B981", "#134E4A", "#0D1B22"],
  ["#F59E0B", "#5A2914", "#1C1414"],
  ["#EC4899", "#501742", "#171123"],
];

export function artworkAmbientColors(seed: string): [string, string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ACCENT_PALETTE[hash % ACCENT_PALETTE.length];
}
