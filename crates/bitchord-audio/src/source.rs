use reqwest::header::{CONTENT_LENGTH, CONTENT_RANGE, RANGE};
use std::{
    io::{self, Read, Seek, SeekFrom},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex,
    },
    time::Duration,
};
use symphonia::core::io::MediaSource;
use tokio::runtime::Handle;

struct BufferState {
    base_offset: u64,
    data: Vec<u8>,
    total_len: Option<u64>,
    finished: bool,
    error: Option<String>,
    generation: u64,
}

/// Progressive HTTP `MediaSource` that streams from `StreamProxy` in a single request
/// and satisfies `symphonia` reads and seeks from an in-memory buffer, reopening with
/// `Range: bytes=<target>-` only when seeking far ahead of the download cursor.
pub struct HttpProgressiveSource {
    rt: Handle,
    client: reqwest::Client,
    url: String,
    pos: u64,
    shared: Arc<(Mutex<BufferState>, Condvar)>,
    cancelled: Arc<AtomicBool>,
}

impl HttpProgressiveSource {
    pub fn open(rt: Handle, url: String, cancelled: Arc<AtomicBool>) -> io::Result<Self> {
        let client = reqwest::Client::builder()
            .tcp_nodelay(true)
            .build()
            .map_err(|e| io::Error::new(io::ErrorKind::Other, e))?;

        let shared = Arc::new((
            Mutex::new(BufferState {
                base_offset: 0,
                data: Vec::with_capacity(256 * 1024),
                total_len: None,
                finished: false,
                error: None,
                generation: 1,
            }),
            Condvar::new(),
        ));

        let src = Self {
            rt,
            client,
            url,
            pos: 0,
            shared,
            cancelled,
        };

        src.spawn_stream_from(0, 1);
        src.wait_for_headers()?;
        Ok(src)
    }

    fn spawn_stream_from(&self, offset: u64, generation: u64) {
        let client = self.client.clone();
        let url = self.url.clone();
        let shared = Arc::clone(&self.shared);
        let cancelled = Arc::clone(&self.cancelled);

        self.rt.spawn(async move {
            let range_hdr = format!("bytes={offset}-");
            let resp = match client.get(&url).header(RANGE, range_hdr).send().await {
                Ok(r) => r,
                Err(err) => {
                    let (lock, cv) = &*shared;
                    let mut st = lock.lock().unwrap();
                    if st.generation == generation {
                        st.error = Some(err.to_string());
                        st.finished = true;
                        cv.notify_all();
                    }
                    return;
                }
            };

            if !resp.status().is_success() {
                let status = resp.status();
                let (lock, cv) = &*shared;
                let mut st = lock.lock().unwrap();
                if st.generation == generation {
                    st.error = Some(format!("HTTP {status}"));
                    st.finished = true;
                    cv.notify_all();
                }
                return;
            }

            let parsed_total = resp
                .headers()
                .get(CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.rsplit_once('/'))
                .and_then(|(_, tot)| tot.parse::<u64>().ok())
                .or_else(|| {
                    resp.headers()
                        .get(CONTENT_LENGTH)
                        .and_then(|v| v.to_str().ok())
                        .and_then(|s| s.parse::<u64>().ok())
                        .map(|len| offset + len)
                });

            {
                let (lock, cv) = &*shared;
                let mut st = lock.lock().unwrap();
                if st.generation != generation {
                    return;
                }
                if st.total_len.is_none() {
                    st.total_len = parsed_total;
                }
                cv.notify_all();
            }

            let mut resp = resp;
            while !cancelled.load(Ordering::Relaxed) {
                match resp.chunk().await {
                    Ok(Some(chunk)) => {
                        let (lock, cv) = &*shared;
                        let mut st = lock.lock().unwrap();
                        if st.generation != generation {
                            return;
                        }
                        st.data.extend_from_slice(&chunk);
                        cv.notify_all();
                    }
                    Ok(None) => {
                        let (lock, cv) = &*shared;
                        let mut st = lock.lock().unwrap();
                        if st.generation == generation {
                            if st.total_len.is_none() {
                                st.total_len = Some(st.base_offset + st.data.len() as u64);
                            }
                            st.finished = true;
                            cv.notify_all();
                        }
                        return;
                    }
                    Err(err) => {
                        let (lock, cv) = &*shared;
                        let mut st = lock.lock().unwrap();
                        if st.generation == generation {
                            st.error = Some(err.to_string());
                            st.finished = true;
                            cv.notify_all();
                        }
                        return;
                    }
                }
            }
        });
    }

    fn wait_for_headers(&self) -> io::Result<()> {
        let (lock, cv) = &*self.shared;
        let mut st = lock.lock().unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(15);
        while st.total_len.is_none() && st.data.is_empty() && !st.finished {
            if self.cancelled.load(Ordering::Relaxed) {
                return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelled"));
            }
            let remaining = deadline.saturating_duration_since(std::time::Instant::now());
            if remaining.is_zero() {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "timed out waiting for HTTP audio headers",
                ));
            }
            let (guard, _) = cv.wait_timeout(st, remaining.min(Duration::from_millis(200))).unwrap();
            st = guard;
        }
        if let Some(err) = &st.error {
            return Err(io::Error::new(io::ErrorKind::Other, err.clone()));
        }
        Ok(())
    }

    fn total_len(&self) -> Option<u64> {
        let (lock, _) = &*self.shared;
        lock.lock().unwrap().total_len
    }
}

impl Drop for HttpProgressiveSource {
    fn drop(&mut self) {
        let (lock, cv) = &*self.shared;
        let mut st = lock.lock().unwrap();
        st.generation += 1;
        st.finished = true;
        cv.notify_all();
    }
}

impl Read for HttpProgressiveSource {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() {
            return Ok(0);
        }

        let reopen_offset = {
            let (lock, cv) = &*self.shared;
            let mut st = lock.lock().unwrap();

            if let Some(tot) = st.total_len {
                if self.pos >= tot {
                    return Ok(0);
                }
            }

            let far_ahead = self.pos > st.base_offset + st.data.len() as u64 + 512 * 1024;
            if self.pos < st.base_offset || far_ahead {
                st.generation += 1;
                st.base_offset = self.pos;
                st.data.clear();
                st.finished = false;
                st.error = None;
                Some((self.pos, st.generation))
            } else {
                while self.pos >= st.base_offset + st.data.len() as u64 && !st.finished {
                    if self.cancelled.load(Ordering::Relaxed) {
                        return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelled"));
                    }
                    let (guard, _) = cv
                        .wait_timeout(st, Duration::from_millis(100))
                        .unwrap();
                    st = guard;
                }
                if let Some(err) = &st.error {
                    if self.pos >= st.base_offset + st.data.len() as u64 {
                        return Err(io::Error::new(io::ErrorKind::Other, err.clone()));
                    }
                }
                let avail_start = (self.pos - st.base_offset) as usize;
                if avail_start >= st.data.len() {
                    return Ok(0);
                }
                let count = buf.len().min(st.data.len() - avail_start);
                buf[..count].copy_from_slice(&st.data[avail_start..avail_start + count]);
                self.pos += count as u64;
                return Ok(count);
            }
        };

        if let Some((offset, generation_id)) = reopen_offset {
            self.spawn_stream_from(offset, generation_id);
            return self.read(buf);
        }
        Ok(0)
    }
}

impl Seek for HttpProgressiveSource {
    fn seek(&mut self, style: SeekFrom) -> io::Result<u64> {
        let len = {
            let (lock, _) = &*self.shared;
            let st = lock.lock().unwrap();
            st.total_len
                .unwrap_or_else(|| st.base_offset + st.data.len() as u64)
        };
        let target: i64 = match style {
            SeekFrom::Start(p) => p as i64,
            SeekFrom::Current(d) => self.pos as i64 + d,
            SeekFrom::End(d) => len as i64 + d,
        };
        if target < 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "invalid seek before start",
            ));
        }
        self.pos = target as u64;
        Ok(self.pos)
    }
}

impl MediaSource for HttpProgressiveSource {
    fn is_seekable(&self) -> bool {
        self.total_len().is_some()
    }

    fn byte_len(&self) -> Option<u64> {
        self.total_len()
    }
}
