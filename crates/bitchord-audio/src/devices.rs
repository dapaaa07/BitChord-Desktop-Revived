use bitchord_core::AudioOutputMode;
use cpal::traits::{DeviceTrait, HostTrait};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AudioDeviceError {
    #[error("failed to enumerate audio output devices: {0}")]
    Devices(#[from] cpal::DevicesError),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub default_sample_rate_hz: Option<u32>,
    pub default_channels: Option<u16>,
    pub supported_modes: Vec<AudioOutputMode>,
}

/// Enumerates Windows WASAPI audio output devices via `cpal`.
/// In Phase 1, `WasapiExclusive` and `Asio` backends will bind directly to these endpoints.
pub fn list_output_devices() -> Result<Vec<AudioDeviceInfo>, AudioDeviceError> {
    let host = cpal::default_host();
    let default_name = host
        .default_output_device()
        .and_then(|d| d.name().ok());

    let mut result = Vec::new();
    for (idx, device) in host.output_devices()?.enumerate() {
        let name = device.name().unwrap_or_else(|_| format!("Output Device {}", idx + 1));
        let is_default = default_name.as_deref() == Some(name.as_str());
        let config = device.default_output_config().ok();

        let supported_modes = if cfg!(target_os = "windows") {
            vec![
                AudioOutputMode::Shared,
                AudioOutputMode::WasapiExclusive,
                AudioOutputMode::Asio,
            ]
        } else {
            vec![AudioOutputMode::Shared]
        };

        result.push(AudioDeviceInfo {
            id: format!("wasapi:{idx}:{name}"),
            name,
            is_default,
            default_sample_rate_hz: config.as_ref().map(|c| c.sample_rate().0),
            default_channels: config.as_ref().map(|c| c.channels()),
            supported_modes,
        });
    }

    Ok(result)
}
