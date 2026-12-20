export function formatMs(ms?: number | null): string {
  if (!ms || ms < 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function highResArtwork(url?: string | null, size = 544): string | null {
  if (!url) return null;
  if (url.includes("googleusercontent.com") || url.includes("ggpht.com")) {
    const resized = url.replace(/=w\d+-h\d+[^&\s]*/i, `=w${size}-h${size}-l90-rj`);
    if (resized !== url) return resized;
    return url.replace(/=s\d+[^&\s]*/i, `=s${size}-l90-rj`);
  }
  if (url.includes("i.ytimg.com")) {
    return url.replace(/\/(default|mqdefault|hqdefault)\.jpg/i, "/sddefault.jpg");
  }
  return url;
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
