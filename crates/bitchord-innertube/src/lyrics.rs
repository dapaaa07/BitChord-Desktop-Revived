use serde::{Deserialize, Serialize};
use thiserror::Error;

const LRCLIB_BASE: &str = "https://lrclib.net/api";
const USER_AGENT: &str = "BitChord-Desktop/2.0 (https://github.com/dapaaa07/BitChord-Desktop-Revived)";

#[derive(Debug, Error)]
pub enum LyricsError {
    #[error("HTTP request failed: {0}")]
    Http(#[from] reqwest::Error),
    #[error("failed to parse LrcLib JSON: {0}")]
    Json(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub time_ms: u64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsResult {
    pub found: bool,
    pub source: String,
    pub track_name: String,
    pub artist_name: String,
    pub instrumental: bool,
    pub synced_lyrics: Option<String>,
    pub plain_lyrics: Option<String>,
    pub lines: Vec<LyricLine>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrcLibApiRecord {
    #[serde(default)]
    track_name: Option<String>,
    #[serde(default)]
    artist_name: Option<String>,
    #[serde(default)]
    duration: Option<f64>,
    #[serde(default)]
    instrumental: Option<bool>,
    #[serde(default)]
    plain_lyrics: Option<String>,
    #[serde(default)]
    synced_lyrics: Option<String>,
}

pub fn clean_track_title(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    // Strip common YouTube Music suffixes inside () or []
    for bracket in [('(', ')'), ('[', ']')] {
        let mut out = String::with_capacity(s.len());
        let mut depth = 0usize;
        let mut current = String::new();
        for ch in s.chars() {
            if ch == bracket.0 {
                if depth == 0 {
                    current.clear();
                }
                depth += 1;
                current.push(ch);
            } else if ch == bracket.1 && depth > 0 {
                current.push(ch);
                depth -= 1;
                if depth == 0 {
                    let lower = current.to_ascii_lowercase();
                    let is_noise = [
                        "official",
                        "video",
                        "audio",
                        "lyric",
                        "lyrics",
                        "mv",
                        "hd",
                        "4k",
                        "visualizer",
                        "explicit",
                        "feat.",
                        "ft.",
                        "feat ",
                        "ft ",
                        "remaster",
                        "live",
                    ]
                    .iter()
                    .any(|kw| lower.contains(kw));
                    if !is_noise {
                        out.push_str(&current);
                    }
                    current.clear();
                }
            } else if depth > 0 {
                current.push(ch);
            } else {
                out.push(ch);
            }
        }
        if depth > 0 {
            out.push_str(&current);
        }
        s = out;
    }

    // Strip inline "feat. ..." or "ft. ..."
    let lower = s.to_ascii_lowercase();
    for marker in [" feat. ", " ft. ", " feat ", " ft "] {
        if let Some(idx) = lower.find(marker) {
            s.truncate(idx);
            break;
        }
    }

    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn clean_artist_name(raw: &str) -> String {
    let trimmed = raw.trim();
    let without_topic = trimmed
        .strip_suffix(" - Topic")
        .or_else(|| trimmed.strip_suffix(" - topic"))
        .unwrap_or(trimmed);
    // Use primary artist if separated by comma or bullet or "&"
    let primary = without_topic
        .split(['•', ',', ';'])
        .next()
        .unwrap_or(without_topic);
    primary.trim().to_string()
}

pub fn parse_lrc(lrc: &str) -> Vec<LyricLine> {
    let mut lines = Vec::new();
    for raw_line in lrc.lines() {
        let mut rest = raw_line.trim();
        let mut timestamps = Vec::new();
        while rest.starts_with('[') {
            if let Some(close) = rest.find(']') {
                let tag = &rest[1..close];
                if let Some(ms) = parse_lrc_timestamp(tag) {
                    timestamps.push(ms);
                    rest = rest[close + 1..].trim_start();
                } else {
                    // Metadata tag like [ar:Artist] or [ti:Title] -> ignore line if no timestamps before it
                    if timestamps.is_empty() {
                        rest = "";
                    }
                    break;
                }
            } else {
                break;
            }
        }
        if timestamps.is_empty() {
            continue;
        }
        let text = rest.trim().to_string();
        for time_ms in timestamps {
            lines.push(LyricLine {
                time_ms,
                text: text.clone(),
            });
        }
    }
    lines.sort_by_key(|l| l.time_ms);
    lines
}

fn parse_lrc_timestamp(tag: &str) -> Option<u64> {
    let (min_str, sec_part) = tag.split_once(':')?;
    if min_str.is_empty() || !min_str.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let minutes: u64 = min_str.parse().ok()?;
    let (sec_str, frac_str) = match sec_part.split_once('.') {
        Some((s, f)) => (s, f),
        None => (sec_part, "0"),
    };
    if sec_str.is_empty() || !sec_str.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let seconds: u64 = sec_str.parse().ok()?;
    let frac_ms = match frac_str.len() {
        0 => 0,
        1 => frac_str.parse::<u64>().ok()? * 100,
        2 => frac_str.parse::<u64>().ok()? * 10,
        _ => frac_str[..3].parse::<u64>().ok()?,
    };
    Some(minutes * 60_000 + seconds * 1_000 + frac_ms)
}

fn pick_best_match(records: Vec<LrcLibApiRecord>, duration_secs: Option<f64>) -> Option<LrcLibApiRecord> {
    records.into_iter().max_by_key(|rec| {
        let mut score: i64 = 0;
        let has_synced = rec
            .synced_lyrics
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty());
        let has_plain = rec
            .plain_lyrics
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty());
        if has_synced {
            score += 1000;
        } else if has_plain {
            score += 200;
        }
        if rec.instrumental.unwrap_or(false) && !has_synced && !has_plain {
            score += 50;
        }
        if let (Some(target), Some(actual)) = (duration_secs, rec.duration) {
            let diff = (target - actual).abs();
            if diff <= 3.0 {
                score += 500;
            } else if diff <= 10.0 {
                score += 250;
            } else if diff <= 20.0 {
                score += 50;
            } else {
                score -= (diff as i64).min(500);
            }
        }
        score
    })
}

fn record_to_result(rec: LrcLibApiRecord, fallback_title: &str, fallback_artist: &str) -> LyricsResult {
    let synced = rec.synced_lyrics.filter(|s| !s.trim().is_empty());
    let plain = rec.plain_lyrics.filter(|s| !s.trim().is_empty());
    let lines = synced.as_deref().map(parse_lrc).unwrap_or_default();
    let instrumental = rec.instrumental.unwrap_or(false);
    let found = !lines.is_empty() || plain.is_some() || instrumental;
    LyricsResult {
        found,
        source: "lrclib".to_string(),
        track_name: rec.track_name.unwrap_or_else(|| fallback_title.to_string()),
        artist_name: rec.artist_name.unwrap_or_else(|| fallback_artist.to_string()),
        instrumental,
        synced_lyrics: synced,
        plain_lyrics: plain,
        lines,
    }
}

pub async fn fetch_lrclib_lyrics(
    http: &reqwest::Client,
    title: &str,
    artist: &str,
    duration_ms: Option<u64>,
) -> Result<LyricsResult, LyricsError> {
    let cleaned_title = clean_track_title(title);
    let cleaned_artist = clean_artist_name(artist);
    let query_title = if cleaned_title.is_empty() {
        title.trim().to_string()
    } else {
        cleaned_title
    };
    let query_artist = if cleaned_artist.is_empty() {
        artist.trim().to_string()
    } else {
        cleaned_artist
    };
    let duration_secs = duration_ms.filter(|&d| d > 0).map(|d| (d as f64) / 1000.0);

    // 1. Exact get endpoint
    let mut get_params = vec![
        ("track_name", query_title.clone()),
        ("artist_name", query_artist.clone()),
    ];
    if let Some(secs) = duration_secs {
        get_params.push(("duration", format!("{}", secs.round() as u64)));
    }
    let resp = http
        .get(format!("{LRCLIB_BASE}/get"))
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .query(&get_params)
        .send()
        .await?;

    if resp.status().is_success() {
        if let Ok(rec) = resp.json::<LrcLibApiRecord>().await {
            let result = record_to_result(rec, &query_title, &query_artist);
            if !result.lines.is_empty() || result.instrumental {
                return Ok(result);
            }
            // If exact hit only returned plain lyrics, keep going to search just in case synced exists; otherwise return it if search finds nothing better
            let plain_fallback = result;
            if let Some(better) = search_lrclib(http, &query_title, &query_artist, duration_secs).await? {
                if !better.lines.is_empty() {
                    return Ok(better);
                }
            }
            return Ok(plain_fallback);
        }
    }

    // 2. Search endpoint with track + artist
    if let Some(hit) = search_lrclib(http, &query_title, &query_artist, duration_secs).await? {
        return Ok(hit);
    }

    // 3. Broad query `q = "<title> <artist>"`
    let broad_q = format!("{query_title} {query_artist}").trim().to_string();
    if !broad_q.is_empty() {
        let broad_resp = http
            .get(format!("{LRCLIB_BASE}/search"))
            .header(reqwest::header::USER_AGENT, USER_AGENT)
            .query(&[("q", broad_q.as_str())])
            .send()
            .await?;
        if broad_resp.status().is_success() {
            let records: Vec<LrcLibApiRecord> = broad_resp.json().await.unwrap_or_default();
            if let Some(best) = pick_best_match(records, duration_secs) {
                let res = record_to_result(best, &query_title, &query_artist);
                if res.found {
                    return Ok(res);
                }
            }
        }
    }

    Ok(LyricsResult {
        found: false,
        source: "lrclib".to_string(),
        track_name: query_title,
        artist_name: query_artist,
        instrumental: false,
        synced_lyrics: None,
        plain_lyrics: None,
        lines: Vec::new(),
    })
}

async fn search_lrclib(
    http: &reqwest::Client,
    track_name: &str,
    artist_name: &str,
    duration_secs: Option<f64>,
) -> Result<Option<LyricsResult>, LyricsError> {
    let mut params = vec![("track_name", track_name)];
    if !artist_name.is_empty() {
        params.push(("artist_name", artist_name));
    }
    let resp = http
        .get(format!("{LRCLIB_BASE}/search"))
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .query(&params)
        .send()
        .await?;
    if !resp.status().is_success() {
        return Ok(None);
    }
    let records: Vec<LrcLibApiRecord> = resp.json().await.unwrap_or_default();
    Ok(pick_best_match(records, duration_secs)
        .map(|best| record_to_result(best, track_name, artist_name))
        .filter(|r| r.found))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_title_and_artist_noise() {
        assert_eq!(
            clean_track_title("Sambutlah (Official Music Video) [Lyrics]"),
            "Sambutlah"
        );
        assert_eq!(
            clean_track_title("Starboy (Remix) feat. Daft Punk"),
            "Starboy (Remix)"
        );
        assert_eq!(clean_artist_name("Uprealband - Topic"), "Uprealband");
        assert_eq!(clean_artist_name("Niki, Rich Brian"), "Niki");
    }

    #[test]
    fn parses_synced_lrc_timestamps_and_skips_metadata() {
        let sample = "\
[ar:The Jeblogs]
[ti:Sambutlah]
[00:05.12] First line
[00:10.50][00:40.000] Repeated chorus
[01:02.5] Half second
";
        let lines = parse_lrc(sample);
        assert_eq!(lines.len(), 4);
        assert_eq!(lines[0].time_ms, 5_120);
        assert_eq!(lines[0].text, "First line");
        assert_eq!(lines[1].time_ms, 10_500);
        assert_eq!(lines[1].text, "Repeated chorus");
        assert_eq!(lines[2].time_ms, 40_000);
        assert_eq!(lines[3].time_ms, 62_500);
        assert_eq!(lines[3].text, "Half second");
    }
}
