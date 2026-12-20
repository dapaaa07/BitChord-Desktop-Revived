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

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const dominantColorCache = new Map<string, RgbColor>();

function loadImageElement(src: string, crossOrigin?: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.referrerPolicy = "no-referrer";
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function sampleDominantFromImage(img: HTMLImageElement): RgbColor {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { r: 64, g: 64, b: 72 };
  ctx.drawImage(img, 0, 0, 16, 16);
  const data = ctx.getImageData(0, 0, 16, 16).data;

  let weightedR = 0;
  let weightedG = 0;
  let weightedB = 0;
  let totalW = 0;

  let avgR = 0;
  let avgG = 0;
  let avgB = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a < 128) continue;

    avgR += r;
    avgG += g;
    avgB += b;
    count += 1;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lum = (max + min) / 2;
    const sat = max === 0 ? 0 : (max - min) / max;

    // Favor colorful midtones over washed-out white or near-black
    if (lum > 18 && lum < 238) {
      const weight = 0.25 + sat * 3.0;
      weightedR += r * weight;
      weightedG += g * weight;
      weightedB += b * weight;
      totalW += weight;
    }
  }

  if (totalW > 0) {
    return {
      r: Math.round(weightedR / totalW),
      g: Math.round(weightedG / totalW),
      b: Math.round(weightedB / totalW),
    };
  }
  if (count > 0) {
    return {
      r: Math.round(avgR / count),
      g: Math.round(avgG / count),
      b: Math.round(avgB / count),
    };
  }
  return { r: 64, g: 64, b: 72 };
}

export async function extractDominantColor(
  rawUrl?: string | null,
  fetchDataUrl?: (url: string) => Promise<string>
): Promise<RgbColor | null> {
  const smallUrl = highResArtwork(rawUrl, 96);
  if (!smallUrl) return null;
  const cached = dominantColorCache.get(smallUrl);
  if (cached) return cached;

  try {
    const img = await loadImageElement(smallUrl, "anonymous");
    const rgb = sampleDominantFromImage(img);
    dominantColorCache.set(smallUrl, rgb);
    return rgb;
  } catch {
    if (fetchDataUrl) {
      try {
        const dataUrl = await fetchDataUrl(smallUrl);
        const img = await loadImageElement(dataUrl);
        const rgb = sampleDominantFromImage(img);
        dominantColorCache.set(smallUrl, rgb);
        return rgb;
      } catch {
        return null;
      }
    }
    return null;
  }
}
