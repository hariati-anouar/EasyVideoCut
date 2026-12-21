use serde::{Deserialize, Serialize};
use std::collections::{hash_map::DefaultHasher, HashMap, HashSet};
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    pub media: Vec<MediaInput>,
    pub clips: Vec<SegmentExport>,
    #[serde(default)]
    pub captions: Vec<CaptionExport>,
    #[serde(default)]
    pub caption_styles: Vec<CaptionStyleExport>,
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub fps: Option<f64>,
    pub format: String,
    pub mode: String,
    pub audio_format: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaInput {
    pub id: String,
    pub path: String,
    pub kind: String,
    #[serde(default)]
    pub duration_seconds: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentExport {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub transition_to_clip_id: Option<String>,
    #[serde(default)]
    pub transition_type: Option<String>,
    #[serde(default)]
    pub transition_duration_seconds: Option<f64>,
    #[serde(default)]
    pub transition_warmth: Option<f64>,
    pub media_id: String,
    pub track_id: String,
    #[serde(default = "default_video_track_kind")]
    pub track_kind: String,
    pub track_order: u32,
    #[serde(default = "default_video_enabled")]
    pub video_enabled: bool,
    #[serde(default = "default_audio_enabled")]
    pub audio_enabled: bool,
    #[serde(default = "default_audio_volume")]
    pub audio_volume: f64,
    #[serde(default = "default_clip_opacity")]
    pub opacity: f64,
    #[serde(default)]
    pub keyframes: Vec<KeyframeExport>,
    #[serde(default = "default_audio_fade_seconds")]
    pub audio_fade_in_seconds: f64,
    #[serde(default = "default_audio_fade_seconds")]
    pub audio_fade_out_seconds: f64,
    pub source_start: f64,
    pub source_end: f64,
    pub timeline_start: f64,
    pub fit_mode: CropFitMode,
    pub zoom: f64,
    pub rotation_degrees: f64,
    #[serde(default)]
    pub mirror_horizontal: bool,
    pub position_x: f64,
    pub position_y: f64,
    #[serde(default)]
    pub crop_mask: Option<CropMaskExport>,
    pub overlay_scale: f64,
    pub overlay_position_x: f64,
    pub overlay_position_y: f64,
    #[serde(default)]
    pub overlay_offset_x: f64,
    #[serde(default)]
    pub overlay_offset_y: f64,
    #[serde(default)]
    pub effects: Vec<EffectExport>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyframeExport {
    pub property: String,
    pub time: f64,
    pub value: f64,
    #[serde(default = "default_keyframe_interpolation")]
    pub interpolation: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropMaskExport {
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectExport {
    pub effect_type: String,
    pub intensity: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptionExport {
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub style_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptionStyleExport {
    pub id: String,
    pub font_family: String,
    pub font_size: f64,
    pub color: String,
    pub background_color: String,
    pub background_opacity: f64,
    pub outline_color: String,
    pub outline_width: f64,
    pub bold: bool,
    pub italic: bool,
    pub alignment: String,
    pub position_y: f64,
}

fn validate_clip_effects(effects: &[EffectExport]) -> Result<(), String> {
    if effects.len() > MAX_CLIP_EFFECTS_PER_CLIP {
        return Err(format!("A clip cannot contain more than {MAX_CLIP_EFFECTS_PER_CLIP} effects."));
    }
    for effect in effects {
        if !matches!(
            effect.effect_type.as_str(),
            "brightness" | "contrast" | "saturation" | "blur" |
            "grayscale" | "sepia" | "warmth" | "cool"
        ) || !effect.intensity.is_finite() || !(0.0..=100.0).contains(&effect.intensity) {
            return Err("A clip effect has an unsupported type or intensity.".to_string());
        }
    }
    Ok(())
}

fn default_video_track_kind() -> String {
    "video".to_string()
}

fn default_video_enabled() -> bool {
    true
}
fn default_audio_enabled() -> bool {
    true
}
fn default_audio_volume() -> f64 {
    100.0
}
fn default_audio_fade_seconds() -> f64 {
    0.0
}
fn default_clip_opacity() -> f64 {
    1.0
}
fn default_keyframe_interpolation() -> String {
    "linear".to_string()
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CropFitMode {
    Fit,
    Fill,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub output_path: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportProgress {
    pub phase: String,
    pub percent: f64,
    pub elapsed_seconds: f64,
    pub remaining_seconds: Option<f64>,
    pub speed: Option<String>,
}

struct FilterGraph {
    graph: String,
    video_label: Option<String>,
    audio_label: Option<String>,
}

const MAX_PROJECT_FILE_BYTES: usize = 5 * 1024 * 1024;
const MAX_MEDIA_ITEMS: usize = 100;
const MAX_TIMELINE_CLIPS: usize = 500;
const MAX_CAPTION_CUES: usize = 10_000;
const MAX_CAPTION_STYLES: usize = 256;
const MAX_CLIP_EFFECTS_PER_CLIP: usize = 8;

pub fn save_project_file(path: &str, contents: &str) -> Result<(), String> {
    if contents.len() > MAX_PROJECT_FILE_BYTES {
        return Err("The project file is too large (maximum 5 MB).".to_string());
    }
    let output = normalize_project_file_path(path)?;
    fs::write(&output, contents)
        .map_err(|error| format!("Could not save the project file: {error}"))
}

pub fn load_project_file(path: &str) -> Result<String, String> {
    let input = PathBuf::from(path)
        .canonicalize()
        .map_err(|error| format!("Could not open the project file: {error}"))?;
    validate_project_extension(&input)?;
    let metadata = fs::metadata(&input)
        .map_err(|error| format!("Could not inspect the project file: {error}"))?;
    if !metadata.is_file() {
        return Err("The selected project path is not a file.".to_string());
    }
    if metadata.len() > MAX_PROJECT_FILE_BYTES as u64 {
        return Err("The project file is too large (maximum 5 MB).".to_string());
    }
    fs::read_to_string(&input)
        .map_err(|error| format!("Could not read the project file as UTF-8: {error}"))
}

pub fn check_media_paths(paths: &[String]) -> Vec<bool> {
    paths.iter().map(|path| Path::new(path).is_file()).collect()
}

/// Match expected media names against one selected directory. Ambiguous matches stay unresolved.
pub fn find_media_files_in_directory(
    directory: &str,
    file_names: &[String],
) -> Result<Vec<Option<String>>, String> {
    let folder = PathBuf::from(directory)
        .canonicalize()
        .map_err(|error| format!("Could not access the selected media folder: {error}"))?;
    if !folder.is_dir() {
        return Err("The selected media location is not a folder.".to_string());
    }

    let mut matches_by_name: HashMap<String, Vec<PathBuf>> = HashMap::new();
    for entry in fs::read_dir(&folder)
        .map_err(|error| format!("Could not scan the selected media folder: {error}"))?
    {
        let entry = entry.map_err(|error| format!("Could not inspect a file in the media folder: {error}"))?;
        if !entry.metadata().map(|metadata| metadata.is_file()).unwrap_or(false) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_lowercase();
        matches_by_name.entry(name).or_default().push(entry.path());
    }

    Ok(file_names.iter().map(|expected_name| {
        let safe_name = Path::new(expected_name).file_name()?.to_str()?;
        if safe_name != expected_name {
            return None;
        }
        let candidates = matches_by_name.get(&safe_name.to_lowercase())?;
        if candidates.len() != 1 {
            return None;
        }
        candidates.first().map(|path| path.to_string_lossy().to_string())
    }).collect())
}

const MAX_SUBTITLE_FILE_BYTES: usize = 5 * 1024 * 1024;

pub fn save_subtitle_file(path: &str, contents: &str) -> Result<(), String> {
    if contents.len() > MAX_SUBTITLE_FILE_BYTES {
        return Err("The subtitle file is too large (maximum 5 MB).".to_string());
    }
    let output = normalize_subtitle_file_path(path)?;
    fs::write(&output, contents)
        .map_err(|error| format!("Could not save the subtitle file: {error}"))
}

pub fn load_subtitle_file(path: &str) -> Result<String, String> {
    let input = PathBuf::from(path)
        .canonicalize()
        .map_err(|error| format!("Could not open the subtitle file: {error}"))?;
    validate_subtitle_extension(&input)?;
    let metadata = fs::metadata(&input)
        .map_err(|error| format!("Could not inspect the subtitle file: {error}"))?;
    if !metadata.is_file() {
        return Err("The selected subtitle path is not a file.".to_string());
    }
    if metadata.len() > MAX_SUBTITLE_FILE_BYTES as u64 {
        return Err("The subtitle file is too large (maximum 5 MB).".to_string());
    }
    fs::read_to_string(&input)
        .map_err(|error| format!("Could not read the subtitle file as UTF-8: {error}"))
}

fn normalize_subtitle_file_path(path: &str) -> Result<PathBuf, String> {
    let requested = Path::new(path);
    validate_subtitle_extension(requested)?;
    let file_name = requested
        .file_name()
        .ok_or_else(|| "Choose a valid subtitle file name.".to_string())?;
    let parent = requested
        .parent()
        .filter(|value| !value.as_os_str().is_empty())
        .unwrap_or(Path::new("."))
        .canonicalize()
        .map_err(|error| format!("Could not access the subtitle folder: {error}"))?;
    Ok(parent.join(file_name))
}

fn validate_subtitle_extension(path: &Path) -> Result<(), String> {
    let extension = path.extension().and_then(|value| value.to_str()).unwrap_or_default();
    if !extension.eq_ignore_ascii_case("srt") {
        return Err("Subtitle files must use the .srt extension.".to_string());
    }
    Ok(())
}

fn normalize_project_file_path(path: &str) -> Result<PathBuf, String> {
    let requested = Path::new(path);
    validate_project_extension(requested)?;
    let file_name = requested
        .file_name()
        .ok_or_else(|| "Choose a valid project file name.".to_string())?;
    let parent = requested
        .parent()
        .filter(|value| !value.as_os_str().is_empty())
        .unwrap_or(Path::new("."))
        .canonicalize()
        .map_err(|error| format!("Could not access the project folder: {error}"))?;
    Ok(parent.join(file_name))
}

fn validate_project_extension(path: &Path) -> Result<(), String> {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    if !extension.eq_ignore_ascii_case("evc") {
        return Err("EasyVideoCut project files must use the .evc extension.".to_string());
    }
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaToolsStatus {
    pub ffmpeg_version: String,
    pub ffprobe_version: String,
}

fn configure_hidden_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = command;
}

/// Proxy encoding runs below normal priority on Windows so editing and export
/// remain responsive. Other platforms use a conservative FFmpeg thread limit.
fn configure_background_process(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
        command.creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS);
    }
    #[cfg(not(windows))]
    let _ = command;
}

/// Return the app-managed media tools folder only when both executables are present.
pub fn bundled_media_tools_dir(resource_dir: &Path) -> Option<PathBuf> {
    let directory = resource_dir.join("media-tools");
    let suffix = if cfg!(windows) { ".exe" } else { "" };
    let ffmpeg = directory.join(format!("ffmpeg{suffix}"));
    let ffprobe = directory.join(format!("ffprobe{suffix}"));
    (ffmpeg.is_file() && ffprobe.is_file()).then_some(directory)
}

fn executable_version(name: &str) -> Result<String, String> {
    let mut command = Command::new(name);
    configure_hidden_console(&mut command);
    let output = command
        .arg("-version")
        .output()
        .map_err(|error| format!("{name} is unavailable. EasyVideoCut checks its bundled media tools first, then searches PATH. For development, install FFmpeg and FFprobe and make both commands available on PATH. Details: {error}"))?;
    if !output.status.success() {
        return Err(format!("{name} was found but could not report its version."));
    }
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .next()
        .unwrap_or("Version information is unavailable.")
        .to_string())
}

pub fn media_tools_status() -> Result<MediaToolsStatus, String> {
    Ok(MediaToolsStatus {
        ffmpeg_version: executable_version("ffmpeg")?,
        ffprobe_version: executable_version("ffprobe")?,
    })
}

pub fn ffmpeg_version() -> Result<String, String> {
    executable_version("ffmpeg")
}

fn media_thumbnail_cache_key(
    canonical_path: &Path,
    file_size: u64,
    modified_nanos: u128,
    duration_seconds: f64,
) -> String {
    let mut hasher = DefaultHasher::new();
    canonical_path.to_string_lossy().hash(&mut hasher);
    file_size.hash(&mut hasher);
    modified_nanos.hash(&mut hasher);
    duration_seconds.to_bits().hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

fn video_thumbnail_filter() -> &'static str {
    "scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2:color=0x11141b"
}

/// Extract five full-frame thumbnails for the Media Library and timeline.
/// FFmpeg seeks directly to each sample and stores JPEGs in the application cache.
pub fn generate_video_thumbnails(
    path: &str,
    duration_seconds: f64,
    cache_directory: &Path,
) -> Result<Vec<PathBuf>, String> {
    if !duration_seconds.is_finite() || duration_seconds <= 0.0 {
        return Err("The video duration is invalid for thumbnail extraction.".to_string());
    }

    let input = PathBuf::from(path)
        .canonicalize()
        .map_err(|error| format!("Could not access the original video for thumbnails: {error}"))?;
    let metadata = fs::metadata(&input)
        .map_err(|error| format!("Could not inspect the video for thumbnails: {error}"))?;
    if !metadata.is_file() {
        return Err("The selected thumbnail source is not a file.".to_string());
    }
    let modified_nanos = metadata.modified().ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let key = media_thumbnail_cache_key(&input, metadata.len(), modified_nanos, duration_seconds);
    let directory = cache_directory.join("video-thumbnails");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create the video thumbnail cache: {error}"))?;

    let final_paths: Vec<PathBuf> = (0..5)
        .map(|index| directory.join(format!("thumbnail-{key}-{index}.jpg")))
        .collect();
    if final_paths.iter().all(|thumbnail| {
        thumbnail.is_file() && fs::metadata(thumbnail).map(|entry| entry.len() > 0).unwrap_or(false)
    }) {
        return Ok(final_paths);
    }

    let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let filter = video_thumbnail_filter();
    let mut thumbnails = Vec::with_capacity(5);
    for (index, final_path) in final_paths.iter().enumerate() {
        if final_path.is_file() && fs::metadata(final_path).map(|entry| entry.len() > 0).unwrap_or(false) {
            thumbnails.push(final_path.clone());
            continue;
        }

        let sample_time = (duration_seconds * (index as f64 + 0.5) / 5.0)
            .clamp(0.0, (duration_seconds - 0.01).max(0.0));
        let temporary_path = directory.join(format!(
            "thumbnail-{key}-{index}-{}-{nonce}.tmp.jpg",
            std::process::id()
        ));
        let mut command = Command::new("ffmpeg");
        configure_hidden_console(&mut command);
        let output = command
            .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-ss"])
            .arg(format!("{sample_time:.3}"))
            .args(["-i"])
            .arg(&input)
            .args(["-map", "0:v:0", "-frames:v", "1", "-vf", filter, "-q:v", "3"])
            .arg(&temporary_path)
            .output()
            .map_err(|error| format!("FFmpeg could not start video thumbnail extraction: {error}"))?;

        if !output.status.success()
            || !temporary_path.is_file()
            || fs::metadata(&temporary_path).map(|entry| entry.len() == 0).unwrap_or(true)
        {
            let _ = fs::remove_file(&temporary_path);
            continue;
        }

        if let Err(error) = fs::rename(&temporary_path, final_path) {
            if final_path.is_file() && fs::metadata(final_path).map(|entry| entry.len() > 0).unwrap_or(false) {
                let _ = fs::remove_file(&temporary_path);
                thumbnails.push(final_path.clone());
                continue;
            }
            let _ = fs::remove_file(&temporary_path);
            return Err(format!("Could not store the generated video thumbnail: {error}"));
        }
        thumbnails.push(final_path.clone());
    }

    if thumbnails.is_empty() {
        return Err("FFmpeg could not extract a thumbnail from this video.".to_string());
    }
    Ok(thumbnails)
}

fn media_proxy_scale_filter(scale: f64) -> Result<String, String> {
    if (scale - 0.5).abs() > f64::EPSILON && (scale - 0.25).abs() > f64::EPSILON {
        return Err("Proxy size must be either half or quarter resolution.".to_string());
    }
    Ok(format!(
        "scale=w='max(2,trunc(iw*{scale:.2}/2)*2)':h='max(2,trunc(ih*{scale:.2}/2)*2)':flags=fast_bilinear"
    ))
}

fn media_proxy_cache_key(
    canonical_path: &Path,
    file_size: u64,
    modified_nanos: u128,
    scale: f64,
) -> String {
    let mut hasher = DefaultHasher::new();
    canonical_path.to_string_lossy().hash(&mut hasher);
    file_size.hash(&mut hasher);
    modified_nanos.hash(&mut hasher);
    scale.to_bits().hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// Create or reuse a low-resolution preview copy. This cache is never used by export_timeline.
pub fn generate_media_proxy(
    path: &str,
    scale: f64,
    cache_directory: &Path,
) -> Result<PathBuf, String> {
    let filter = media_proxy_scale_filter(scale)?;
    let input = PathBuf::from(path)
        .canonicalize()
        .map_err(|error| format!("Could not access the original video: {error}"))?;
    let metadata = fs::metadata(&input)
        .map_err(|error| format!("Could not inspect the original video: {error}"))?;
    if !metadata.is_file() {
        return Err("The selected proxy source is not a file.".to_string());
    }
    let modified_nanos = metadata.modified().ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let key = media_proxy_cache_key(&input, metadata.len(), modified_nanos, scale);
    let directory = cache_directory.join("media-proxies");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create the preview cache folder: {error}"))?;
    let proxy_path = directory.join(format!("proxy-{key}.mp4"));
    if proxy_path.is_file() && fs::metadata(&proxy_path).map(|entry| entry.len() > 0).unwrap_or(false) {
        return Ok(proxy_path);
    }

    let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let temporary_path = directory.join(format!("proxy-{key}-{}-{nonce}.tmp.mp4", std::process::id()));
    let worker_threads = std::thread::available_parallelism()
        .map(|count| if count.get() >= 12 { "2" } else { "1" })
        .unwrap_or("1");
    let mut command = Command::new("ffmpeg");
    configure_background_process(&mut command);
    let output = command
        .args([
            "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            "-filter_threads", "1", "-threads", worker_threads, "-i",
        ])
        .arg(&input)
        .args(["-map", "0:v:0", "-map", "0:a?", "-vf"])
        .arg(&filter)
        .args([
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-crf", "28",
            "-pix_fmt", "yuv420p",
            "-threads", worker_threads,
            "-c:a", "aac",
            "-b:a", "96k",
            "-movflags", "+faststart",
        ])
        .arg(&temporary_path)
        .output()
        .map_err(|error| format!("FFmpeg could not start proxy generation: {error}"))?;

    if !output.status.success() {
        let _ = fs::remove_file(&temporary_path);
        let detail = String::from_utf8_lossy(&output.stderr);
        let detail = detail.trim();
        return Err(if detail.is_empty() {
            "FFmpeg could not create a preview proxy from this video.".to_string()
        } else {
            format!("FFmpeg could not create the preview proxy: {detail}")
        });
    }

    if let Err(error) = fs::rename(&temporary_path, &proxy_path) {
        if proxy_path.is_file() && fs::metadata(&proxy_path).map(|entry| entry.len() > 0).unwrap_or(false) {
            let _ = fs::remove_file(&temporary_path);
            return Ok(proxy_path);
        }
        let _ = fs::remove_file(&temporary_path);
        return Err(format!("Could not store the generated preview proxy: {error}"));
    }
    Ok(proxy_path)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioWaveformData {
    pub peaks: Vec<f32>,
    /// Actual source peak before display normalisation, from 0.0 to 1.0.
    pub peak_level: f32,
}

pub fn audio_waveform(path: &str, bars: usize) -> Result<AudioWaveformData, String> {
    let input = PathBuf::from(path)
        .canonicalize()
        .map_err(|error| format!("Could not access media for waveform generation: {error}"))?;
    if !input.is_file() {
        return Err("The selected waveform source is not a file.".to_string());
    }
    if !input_has_audio(&input)? {
        return Ok(AudioWaveformData { peaks: Vec::new(), peak_level: 0.0 });
    }

    let mut command = Command::new("ffmpeg");
    configure_hidden_console(&mut command);
    let output = command
        .args(["-v", "error", "-i"])
        .arg(&input)
        .args(["-map", "0:a:0", "-vn", "-ac", "1", "-ar", "1000", "-f", "s16le", "pipe:1"])
        .output()
        .map_err(|error| format!("FFmpeg could not generate the audio waveform: {error}"))?;
    if !output.status.success() {
        return Err("FFmpeg could not decode the audio waveform for this media file.".to_string());
    }

    let samples: Vec<i16> = output.stdout
        .chunks_exact(2)
        .map(|chunk| i16::from_le_bytes([chunk[0], chunk[1]]))
        .collect();
    if samples.is_empty() {
        return Ok(AudioWaveformData { peaks: Vec::new(), peak_level: 0.0 });
    }

    let requested_bars = bars.clamp(64, 1200);
    let samples_per_bar = (samples.len() + requested_bars - 1) / requested_bars;
    let mut peaks: Vec<f32> = samples.chunks(samples_per_bar).map(|chunk| {
        chunk.iter()
            .map(|sample| sample.unsigned_abs())
            .max()
            .unwrap_or(0) as f32 / 32768.0
    }).collect();

    // Normalise each source to its own peak so quiet video audio is still visible.
    // Per-clip gain is applied separately by the timeline's movable volume line.
    let source_peak = peaks.iter().copied().fold(0.0_f32, f32::max);
    if source_peak > 0.001 {
        for peak in &mut peaks {
            *peak = (*peak / source_peak).clamp(0.0, 1.0);
        }
    }
    Ok(AudioWaveformData {
        peaks,
        peak_level: source_peak.clamp(0.0, 1.0),
    })
}

pub fn export_timeline<F>(
    request: ExportRequest,
    mut on_progress: F,
) -> Result<ExportResult, String>
where
    F: FnMut(ExportProgress),
{
    validate_request(&request)?;

    let output = normalized_output_path(&request.output_path)?;
    if output.exists() {
        return Err("The output file already exists. Choose a new file name.".to_string());
    }

    let mut media = Vec::with_capacity(request.media.len());
    for source in &request.media {
        let canonical = PathBuf::from(&source.path)
            .canonicalize()
            .map_err(|error| format!("Could not access {}: {error}", source.path))?;
        if !canonical.is_file() {
            return Err(format!("The selected media is not a file: {}", source.path));
        }
        media.push(MediaInput {
            id: source.id.clone(),
            path: canonical.to_string_lossy().to_string(),
            kind: source.kind.clone(),
            duration_seconds: source.duration_seconds,
        });
    }

    let total_duration = request
        .clips
        .iter()
        .map(|clip| clip.timeline_start + clip.source_end - clip.source_start)
        .chain(request.captions.iter().map(|caption| caption.end))
        .fold(0.0_f64, f64::max);
    if !total_duration.is_finite() || total_duration <= 0.0 {
        return Err("The timeline has no exportable duration.".to_string());
    }

    let mut audio_media_ids = HashSet::new();
    for source in &media {
        if source.kind != "image" && input_has_audio(Path::new(&source.path))? {
            audio_media_ids.insert(source.id.clone());
        }
    }

    let detected_fps = media
        .iter()
        .find(|source| source.kind == "video")
        .map(|source| probe_video_fps(Path::new(&source.path)))
        .transpose()?
        .unwrap_or(30.0);
    let fps = request.fps.unwrap_or(detected_fps);
    if !fps.is_finite() || !(1.0..=240.0).contains(&fps) {
        return Err("Export FPS must be between 1 and 240.".to_string());
    }

    let mut graph = build_filter_graph(
        &media,
        &request.clips,
        request.width,
        request.height,
        fps,
        total_duration,
        &audio_media_ids,
        request.mode == "video",
    )?;
    let _caption_assets = if request.mode == "video" && !request.captions.is_empty() {
        let assets = TemporaryCaptionAssets::new()?;
        append_caption_filters(
            &mut graph,
            &request.captions,
            &request.caption_styles,
            &assets,
        )?;
        Some(assets)
    } else {
        None
    };

    if request.mode == "audio" && graph.audio_label.is_none() {
        return Err("There is no audio in the selected timeline to export.".to_string());
    }

    let mut command = Command::new("ffmpeg");
    configure_hidden_console(&mut command);
    command.args([
        "-hide_banner", "-loglevel", "error", "-nostats", "-nostdin", "-y",
        "-progress", "pipe:1", "-stats_period", "0.25",
    ]);

    let input_offset = 0;
    let input_indices: HashMap<String, usize> = media
        .iter()
        .enumerate()
        .map(|(index, source)| (source.id.clone(), index + input_offset))
        .collect();

    for source in &media {
        if source.kind == "image" {
            command
                .args(["-loop", "1", "-framerate"])
                .arg(format_fps(fps))
                .arg("-t")
                .arg(format!("{total_duration:.6}"))
                .arg("-i")
                .arg(&source.path);
        } else {
            command.arg("-i").arg(&source.path);
        }
    }

    command.arg("-filter_complex").arg(&graph.graph);

    if request.mode == "video" {
        let video_label = graph
            .video_label
            .as_ref()
            .ok_or_else(|| "No video layer is available to export.".to_string())?;
        command.args(["-map", video_label]);
        if let Some(audio_label) = &graph.audio_label {
            command.args(["-map", audio_label]);
        } else {
            command.arg("-an");
        }
        add_video_codec(&mut command, &request.format)?;
        add_video_audio_codec(&mut command, &request.format);
        if request.fps.is_some() {
            command.args(["-fps_mode", "cfr"]);
        }
    } else {
        let audio_label = graph.audio_label.as_ref().unwrap();
        command.args(["-map", audio_label, "-vn"]);
        add_audio_codec(&mut command, &request.audio_format)?;
    }

    command.arg("-t").arg(format!("{total_duration:.6}")).arg(&output);

    let mut child = command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| {
            format!(
                "Could not start FFmpeg. Install FFmpeg and FFprobe and make both available on PATH. Details: {error}"
            )
        })?;
    let stdout = child.stdout.take()
        .ok_or_else(|| "Could not read FFmpeg export progress.".to_string())?;
    let stderr = child.stderr.take()
        .ok_or_else(|| "Could not capture FFmpeg error output.".to_string())?;
    let stderr_reader = std::thread::spawn(move || {
        let mut stderr_text = String::new();
        let mut reader = stderr;
        let _ = reader.read_to_string(&mut stderr_text);
        stderr_text
    });

    let started = Instant::now();
    on_progress(ExportProgress {
        phase: "encoding".to_string(),
        percent: 0.0,
        elapsed_seconds: 0.0,
        remaining_seconds: None,
        speed: None,
    });

    let mut progress_fields = HashMap::new();
    for line in BufReader::new(stdout).lines().flatten() {
        if let Some((key, value)) = line.split_once('=') {
            if key == "progress" {
                let current_seconds = progress_fields
                    .get("out_time_us")
                    .or_else(|| progress_fields.get("out_time_ms"))
                    .and_then(|value: &String| value.parse::<f64>().ok())
                    .map(|microseconds| microseconds / 1_000_000.0)
                    .or_else(|| progress_fields.get("out_time").and_then(|value| parse_ffmpeg_time(value)));

                if let Some(current_seconds) = current_seconds {
                    let percent = (current_seconds / total_duration * 100.0).clamp(0.0, 99.0);
                    let elapsed_seconds = started.elapsed().as_secs_f64();
                    let remaining_seconds = (percent > 0.1)
                        .then(|| elapsed_seconds * (100.0 - percent) / percent);
                    let speed = progress_fields.get("speed")
                        .filter(|value| value.as_str() != "N/A")
                        .cloned();
                    on_progress(ExportProgress {
                        phase: "encoding".to_string(),
                        percent,
                        elapsed_seconds,
                        remaining_seconds,
                        speed,
                    });
                }
                progress_fields.clear();
            } else {
                progress_fields.insert(key.to_string(), value.to_string());
            }
        }
    }

    let status = child.wait()
        .map_err(|error| format!("Could not wait for FFmpeg to finish: {error}"))?;
    let stderr = stderr_reader.join().unwrap_or_default();

    if !status.success() {
        let detail = stderr.lines().rev().take(30).collect::<Vec<_>>();
        let _ = fs::remove_file(&output);
        return Err(format!(
            "FFmpeg export failed:\n{}",
            detail.into_iter().rev().collect::<Vec<_>>().join("\n")
        ));
    }

    let output_metadata = fs::metadata(&output).map_err(|error| {
        format!("FFmpeg finished but the output file could not be verified: {error}")
    })?;
    if !output_metadata.is_file() || output_metadata.len() == 0 {
        let _ = fs::remove_file(&output);
        return Err("FFmpeg finished but produced an empty output file.".to_string());
    }

    Ok(ExportResult {
        output_path: output.to_string_lossy().to_string(),
        message: if request.mode == "audio" {
            "Audio exported successfully.".to_string()
        } else {
            "Video exported successfully.".to_string()
        },
    })
}

fn parse_ffmpeg_time(value: &str) -> Option<f64> {
    let mut parts = value.split(':');
    let hours = parts.next()?.parse::<f64>().ok()?;
    let minutes = parts.next()?.parse::<f64>().ok()?;
    let seconds = parts.next()?.parse::<f64>().ok()?;
    if parts.next().is_some() || !hours.is_finite() || !minutes.is_finite() || !seconds.is_finite() {
        return None;
    }
    Some(hours * 3600.0 + minutes * 60.0 + seconds)
}

struct TemporaryCaptionAssets {
    directory: PathBuf,
}

impl TemporaryCaptionAssets {
    fn new() -> Result<Self, String> {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let directory = std::env::temp_dir().join(format!(
            "easyvideocut-captions-{}-{nonce}",
            std::process::id()
        ));
        fs::create_dir(&directory)
            .map_err(|error| format!("Could not prepare temporary subtitle files: {error}"))?;
        Ok(Self { directory })
    }

    fn write_text(&self, index: usize, text: &str) -> Result<PathBuf, String> {
        let path = self.directory.join(format!("caption-{index:05}.txt"));
        fs::write(&path, text)
            .map_err(|error| format!("Could not prepare subtitle text for export: {error}"))?;
        Ok(path)
    }
}

impl Drop for TemporaryCaptionAssets {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.directory);
    }
}

fn valid_caption_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value[1..].chars().all(|character| character.is_ascii_hexdigit())
}

fn escape_filter_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "\\'")
        .replace(',', "\\,")
}

fn find_caption_font(style: &CaptionStyleExport) -> Result<PathBuf, String> {
    let family = style.font_family
        .chars()
        .filter(|character| character.is_ascii_alphanumeric())
        .collect::<String>();
    let is_bold_italic = style.bold && style.italic;
    let suffixes: Vec<String> = if is_bold_italic {
        vec!["bi".to_string(), "BoldItalic".to_string(), "BoldOblique".to_string()]
    } else if style.bold {
        vec!["bd".to_string(), "Bold".to_string()]
    } else if style.italic {
        vec!["i".to_string(), "Italic".to_string(), "Oblique".to_string()]
    } else {
        vec![String::new()]
    };

    #[cfg(windows)]
    {
        let windows_root = std::env::var_os("WINDIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        let font_dir = windows_root.join("Fonts");
        let mut names = Vec::new();
        for suffix in &suffixes {
            names.push(format!("{}{}.ttf", family, suffix));
        }
        if !names.iter().any(|name| name.eq_ignore_ascii_case("arial.ttf")) {
            names.push("arial.ttf".to_string());
        }
        for name in names {
            let candidate = font_dir.join(name);
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let mut names = Vec::new();
        for suffix in &suffixes {
            let style_name = match suffix.as_str() {
                "bi" | "BoldItalic" | "BoldOblique" => " Bold Italic",
                "bd" | "Bold" => " Bold",
                "i" | "Italic" | "Oblique" => " Italic",
                _ => "",
            };
            names.push(format!("{}{}.ttf", style.font_family.trim(), style_name));
        }
        names.push("Arial.ttf".to_string());
        for directory in [
            PathBuf::from("/System/Library/Fonts/Supplemental"),
            PathBuf::from("/System/Library/Fonts"),
            PathBuf::from("/Library/Fonts"),
        ] {
            for name in &names {
                let candidate = directory.join(name);
                if candidate.is_file() {
                    return Ok(candidate);
                }
            }
        }
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let font_directories = [
            PathBuf::from("/usr/share/fonts/truetype/msttcorefonts"),
            PathBuf::from("/usr/share/fonts/truetype/liberation2"),
            PathBuf::from("/usr/share/fonts/truetype/liberation"),
            PathBuf::from("/usr/share/fonts/truetype/dejavu"),
            PathBuf::from("/usr/share/fonts/truetype/noto"),
            PathBuf::from("/usr/share/fonts/TTF"),
            PathBuf::from("/usr/local/share/fonts"),
        ];
        let mut stems = vec![family, "LiberationSans".to_string(), "DejaVuSans".to_string()];
        stems.dedup();
        let mut names = Vec::new();
        for stem in stems {
            for suffix in &suffixes {
                let mapped_suffix = match suffix.as_str() {
                    "bi" | "BoldItalic" => "-BoldItalic",
                    "BoldOblique" => "-BoldOblique",
                    "bd" | "Bold" => "-Bold",
                    "i" | "Italic" => "-Italic",
                    "Oblique" => "-Oblique",
                    _ => "",
                };
                names.push(format!("{stem}{mapped_suffix}.ttf"));
            }
        }
        names.extend(["LiberationSans-Regular.ttf".to_string(), "DejaVuSans.ttf".to_string()]);
        for directory in font_directories {
            for name in &names {
                let candidate = directory.join(name);
                if candidate.is_file() {
                    return Ok(candidate);
                }
            }
        }
    }

    Err(format!(
        "Could not find a font file for subtitle export ({}). Install Arial or DejaVu Sans and try again.",
        style.font_family
    ))
}

fn build_caption_drawtext_filter(
    caption: &CaptionExport,
    style: &CaptionStyleExport,
    font_path: &Path,
    text_path: &Path,
) -> String {
    let alignment = match style.alignment.as_str() {
        "left" => "left",
        "right" => "right",
        _ => "center",
    };
    format!(
        "drawtext=fontfile='{}':textfile='{}':expansion=none:fontcolor={}:fontsize={:.2}:x=(w-text_w)/2:y=h*{:.5}-text_h/2:borderw={:.0}:bordercolor={}:box=1:boxcolor={}@{:.3}:boxborderw=5|12|5|12:text_align={alignment}:fix_bounds=1:enable='between(t,{:.6},{:.6})'",
        escape_filter_path(font_path),
        escape_filter_path(text_path),
        style.color,
        style.font_size,
        style.position_y / 100.0,
        style.outline_width,
        style.outline_color,
        style.background_color,
        style.background_opacity,
        caption.start,
        caption.end,
    )
}

fn append_caption_filters(
    graph: &mut FilterGraph,
    captions: &[CaptionExport],
    styles: &[CaptionStyleExport],
    assets: &TemporaryCaptionAssets,
) -> Result<(), String> {
    let mut current = match graph.video_label.clone() {
        Some(label) => label,
        None => return Ok(()),
    };
    let mut font_paths: HashMap<&str, PathBuf> = HashMap::new();
    let mut output_index = 0usize;

    for caption in captions.iter().filter(|cue| !cue.text.trim().is_empty() && cue.end > cue.start) {
        let style = styles.iter()
            .find(|style| style.id == caption.style_id)
            .ok_or_else(|| format!("Subtitle style '{}' is missing.", caption.style_id))?;
        let font_path = if let Some(path) = font_paths.get(style.id.as_str()) {
            path.clone()
        } else {
            let path = find_caption_font(style)?;
            font_paths.insert(style.id.as_str(), path.clone());
            path
        };
        let text_path = assets.write_text(output_index, &caption.text)?;
        let next = format!("[burned-caption-{output_index}]");
        let drawtext = build_caption_drawtext_filter(caption, style, &font_path, &text_path);
        graph.graph.push(';');
        graph.graph.push_str(&current);
        graph.graph.push_str(&drawtext);
        graph.graph.push_str(&next);
        current = next;
        output_index += 1;
    }
    graph.video_label = Some(current);
    Ok(())
}

fn validate_request(request: &ExportRequest) -> Result<(), String> {
    if request.width < 2 || request.height < 2 || request.width > 8192 || request.height > 8192 {
        return Err("Export dimensions must be between 2 and 8192 pixels.".to_string());
    }
    if request.width % 2 != 0 || request.height % 2 != 0 {
        return Err("Export width and height must be even numbers.".to_string());
    }
    if request.media.is_empty() || request.media.len() > MAX_MEDIA_ITEMS {
        return Err(format!("The export must reference between 1 and {MAX_MEDIA_ITEMS} media files."));
    }
    if request.clips.is_empty() || request.clips.len() > MAX_TIMELINE_CLIPS {
        return Err(format!("The export must contain between 1 and {MAX_TIMELINE_CLIPS} timeline clips."));
    }
    if request.mode != "video" && request.mode != "audio" {
        return Err("Choose either video or audio-only export.".to_string());
    }
    if request.mode == "video" && !["mp4", "webm", "mkv", "mov"].contains(&request.format.as_str()) {
        return Err("Unsupported video format.".to_string());
    }
    if request.mode == "audio" && !["mp3", "wav", "aac"].contains(&request.audio_format.as_str()) {
        return Err("Unsupported audio format.".to_string());
    }

    let media_ids: HashSet<&str> = request.media.iter().map(|item| item.id.as_str()).collect();
    if media_ids.len() != request.media.len() {
        return Err("The export contains duplicate media identifiers.".to_string());
    }
    for source in &request.media {
        if !["video", "image", "audio"].contains(&source.kind.as_str()) {
            return Err("A media item has an unsupported type.".to_string());
        }
        if !Path::new(&source.path).is_file() {
            return Err(format!("The selected media file does not exist: {}", source.path));
        }
    }

    let mut has_visual = false;
    for clip in &request.clips {
        if !media_ids.contains(clip.media_id.as_str()) {
            return Err("A timeline clip references missing media.".to_string());
        }
        if !["video", "overlay", "audio", "caption"].contains(&clip.track_kind.as_str()) {
            return Err("A timeline clip has an unsupported track type.".to_string());
        }
        if !clip.source_start.is_finite()
            || !clip.source_end.is_finite()
            || !clip.timeline_start.is_finite()
            || clip.source_start < 0.0
            || clip.source_end <= clip.source_start
            || clip.timeline_start < 0.0
        {
            return Err("Every timeline clip must have valid source and timeline time ranges.".to_string());
        }
        if !clip.audio_volume.is_finite() || !(0.0..=200.0).contains(&clip.audio_volume) {
            return Err("Clip audio volume must be between 0 and 200 percent.".to_string());
        }
        if !clip.audio_fade_in_seconds.is_finite()
            || !(0.0..=5.0).contains(&clip.audio_fade_in_seconds)
            || !clip.audio_fade_out_seconds.is_finite()
            || !(0.0..=5.0).contains(&clip.audio_fade_out_seconds)
        {
            return Err("Audio fade durations must be between 0 and 5 seconds.".to_string());
        }
        if !clip.opacity.is_finite() || !(0.0..=1.0).contains(&clip.opacity) {
            return Err("Clip opacity must be between 0 and 100 percent.".to_string());
        }
        if clip.keyframes.len() > 500 {
            return Err("A clip cannot contain more than 500 keyframes.".to_string());
        }
        let clip_duration = clip.source_end - clip.source_start;
        for keyframe in &clip.keyframes {
            if !keyframe.time.is_finite()
                || keyframe.time < 0.0
                || keyframe.time > clip_duration + 0.0001
                || !keyframe.value.is_finite()
                || !matches!(keyframe.property.as_str(), "positionX" | "positionY" | "scale" | "rotation" | "opacity" | "volume")
                || !matches!(keyframe.interpolation.as_str(), "linear" | "ease-in" | "ease-out" | "ease-in-out")
            {
                return Err("A clip contains an invalid keyframe.".to_string());
            }
            let valid_value = match keyframe.property.as_str() {
                "positionX" | "positionY" => (0.0..=100.0).contains(&keyframe.value),
                "scale" => (0.1..=10.0).contains(&keyframe.value),
                "rotation" => (0.0..=360.0).contains(&keyframe.value),
                "opacity" => (0.0..=1.0).contains(&keyframe.value),
                "volume" => (0.0..=200.0).contains(&keyframe.value),
                _ => false,
            };
            if !valid_value {
                return Err("A keyframe value is outside the supported range for its property.".to_string());
            }
        }
        if !clip.zoom.is_finite() || !(0.25..=10.0).contains(&clip.zoom) {
            return Err("Frame resize must be between 25% and 1000%.".to_string());
        }
        if !clip.rotation_degrees.is_finite() || !(0.0..360.0).contains(&clip.rotation_degrees) {
            return Err("Rotation must be between 0 and 359.99 degrees.".to_string());
        }
        if let Some(mask) = &clip.crop_mask {
            if !mask.left.is_finite() || !(0.0..=100.0).contains(&mask.left)
                || !mask.top.is_finite() || !(0.0..=100.0).contains(&mask.top)
                || !mask.width.is_finite() || !(3.0..=100.0).contains(&mask.width)
                || !mask.height.is_finite() || !(3.0..=100.0).contains(&mask.height)
                || mask.left + mask.width > 100.001
                || mask.top + mask.height > 100.001
            {
                return Err("A crop window must remain inside the video frame.".to_string());
            }
        }
        if !clip.position_x.is_finite()
            || !clip.position_y.is_finite()
            || !(0.0..=100.0).contains(&clip.position_x)
            || !(0.0..=100.0).contains(&clip.position_y)
        {
            return Err("Crop positions must be between 0 and 100.".to_string());
        }
        if !clip.overlay_scale.is_finite()
            || !(0.1..=10.0).contains(&clip.overlay_scale)
            || !clip.overlay_position_x.is_finite()
            || !clip.overlay_position_y.is_finite()
            || !(0.0..=100.0).contains(&clip.overlay_position_x)
            || !(0.0..=100.0).contains(&clip.overlay_position_y)
            || !clip.overlay_offset_x.is_finite()
            || !clip.overlay_offset_y.is_finite()
            || clip.overlay_offset_x.abs() > 10000.0
            || clip.overlay_offset_y.abs() > 10000.0
        {
            return Err("Image overlay size, position, or free offset is outside the supported range.".to_string());
        }
        validate_clip_effects(&clip.effects)?;
        if clip.video_enabled && request.media.iter().any(|source| source.id == clip.media_id && source.kind != "audio") {
            has_visual = true;
        }
    }
    if request.mode == "audio" && !request.captions.is_empty() {
        return Err("Audio-only exports cannot include video captions.".to_string());
    }
    if request.captions.len() > MAX_CAPTION_CUES {
        return Err(format!("The export contains more than {MAX_CAPTION_CUES} subtitle cues."));
    }
    if request.caption_styles.len() > MAX_CAPTION_STYLES {
        return Err(format!("The export contains more than {MAX_CAPTION_STYLES} caption styles."));
    }
    let mut caption_style_ids = HashSet::new();
    for style in &request.caption_styles {
        if style.id.trim().is_empty()
            || !caption_style_ids.insert(style.id.as_str())
            || style.font_family.trim().is_empty()
            || style.font_family.len() > 128
            || !style.font_size.is_finite()
            || !(1.0..=8192.0).contains(&style.font_size)
            || !valid_caption_color(&style.color)
            || !valid_caption_color(&style.background_color)
            || !style.background_opacity.is_finite()
            || !(0.0..=1.0).contains(&style.background_opacity)
            || !valid_caption_color(&style.outline_color)
            || !style.outline_width.is_finite()
            || !(0.0..=512.0).contains(&style.outline_width)
            || !matches!(style.alignment.as_str(), "left" | "center" | "right")
            || !style.position_y.is_finite()
            || !(0.0..=100.0).contains(&style.position_y)
        {
            return Err("A subtitle style contains invalid font, colour, size, or positioning values.".to_string());
        }
    }
    for caption in &request.captions {
        if !caption.start.is_finite()
            || !caption.end.is_finite()
            || caption.start < 0.0
            || caption.end <= caption.start
            || caption.text.trim().is_empty()
            || caption.text.len() > 16 * 1024
            || !caption_style_ids.contains(caption.style_id.as_str())
        {
            return Err("A subtitle cue contains invalid timing, text, or a missing style.".to_string());
        }
    }

    let mut incoming_transition_targets = HashSet::new();
    for clip in &request.clips {
        match clip.transition_to_clip_id.as_deref() {
            Some(target_id) => {
                if clip.id.is_empty() || !incoming_transition_targets.insert(target_id.to_string()) {
                    return Err("Every transition must have a unique source and destination clip.".to_string());
                }
                if !matches!(clip.transition_type.as_deref(), Some(
                    "dip-black" | "cross-dissolve" |
                    "wipe-left" | "wipe-right" | "wipe-up" | "wipe-down" |
                    "slide-left" | "slide-right" | "slide-up" | "slide-down" |
                    "circle-open" | "zoom-in" | "light-leak"
                )) {
                    return Err("A transition has an unsupported type.".to_string());
                }
                let duration = clip.transition_duration_seconds
                    .ok_or_else(|| "A transition is missing its duration.".to_string())?;
                if !duration.is_finite() || !(0.1..=4.0).contains(&duration) {
                    return Err("Transition duration must be between 0.1 and 4 seconds.".to_string());
                }
                if clip.transition_type.as_deref() == Some("light-leak") {
                    let warmth = clip.transition_warmth.unwrap_or(70.0);
                    if !warmth.is_finite() || !(0.0..=100.0).contains(&warmth) {
                        return Err("Light Leak warmth must be between 0 and 100.".to_string());
                    }
                }
                let target = request.clips.iter().find(|candidate| candidate.id == target_id)
                    .ok_or_else(|| "A transition references a missing next clip.".to_string())?;
                if target.id.is_empty()
                    || target.track_id != clip.track_id
                    || target.track_kind != clip.track_kind
                    || !["video", "overlay"].contains(&clip.track_kind.as_str())
                    || (clip.source_end - clip.source_start) < duration / 2.0
                    || (target.source_end - target.source_start) < duration / 2.0
                    || (clip.timeline_start + clip.source_end - clip.source_start - target.timeline_start).abs() > 0.025
                {
                    return Err("A transition must connect adjacent visual clips on the same track.".to_string());
                }
                let next_on_track = request.clips.iter()
                    .filter(|candidate| candidate.track_id == clip.track_id && candidate.id != clip.id)
                    .filter(|candidate| candidate.timeline_start >= clip.timeline_start)
                    .min_by(|a, b| a.timeline_start.total_cmp(&b.timeline_start));
                if next_on_track.map(|candidate| candidate.id.as_str()) != Some(target_id) {
                    return Err("A transition must connect neighboring clips on the same track.".to_string());
                }
            }
            None if clip.transition_type.is_some() || clip.transition_duration_seconds.is_some() || clip.transition_warmth.is_some() => {
                return Err("A transition is missing its destination clip.".to_string());
            }
            None => {}
        }
    }
    for clip in &request.clips {
        let incoming_duration = request.clips.iter()
            .find(|candidate| candidate.transition_to_clip_id.as_deref() == Some(clip.id.as_str()))
            .and_then(|candidate| candidate.transition_duration_seconds)
            .unwrap_or_default();
        let outgoing_duration = clip.transition_duration_seconds.unwrap_or_default();
        if (incoming_duration + outgoing_duration) / 2.0 > clip.source_end - clip.source_start + 0.000001 {
            return Err("Incoming and outgoing transitions overlap inside a clip.".to_string());
        }
    }

    if request.mode == "video" && !has_visual {
        return Err("Add at least one video or image clip before exporting a video.".to_string());
    }

    let output = Path::new(&request.output_path);
    let extension = output.extension().and_then(|value| value.to_str()).unwrap_or_default();
    let expected = if request.mode == "audio" {
        request.audio_format.as_str()
    } else {
        request.format.as_str()
    };
    if !extension.eq_ignore_ascii_case(expected) {
        return Err(format!("The output file must use the .{expected} extension."));
    }
    if output.file_name().is_none() {
        return Err("Choose a valid output file path.".to_string());
    }
    let parent = output.parent().filter(|path| !path.as_os_str().is_empty()).unwrap_or(Path::new("."));
    if !parent.is_dir() {
        return Err("The output folder does not exist.".to_string());
    }
    Ok(())
}

fn normalized_output_path(path: &str) -> Result<PathBuf, String> {
    let output = Path::new(path);
    let file_name = output
        .file_name()
        .ok_or_else(|| "Choose a valid output file path.".to_string())?;
    let parent = output.parent().filter(|value| !value.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let parent = parent
        .canonicalize()
        .map_err(|error| format!("Could not access the output folder: {error}"))?;
    Ok(parent.join(file_name))
}

fn input_has_audio(input: &Path) -> Result<bool, String> {
    let mut command = Command::new("ffprobe");
    configure_hidden_console(&mut command);
    let output = command
        .args([
            "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index",
            "-of", "csv=p=0",
        ])
        .arg(input)
        .output()
        .map_err(|error| format!("FFprobe is unavailable. EasyVideoCut checks its bundled media tools first, then searches PATH. Details: {error}"))?;
    if !output.status.success() {
        return Err("FFprobe could not inspect a selected media file.".to_string());
    }
    Ok(!String::from_utf8_lossy(&output.stdout).trim().is_empty())
}

fn probe_video_fps(input: &Path) -> Result<f64, String> {
    let mut command = Command::new("ffprobe");
    configure_hidden_console(&mut command);
    let output = command
        .args([
            "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate,r_frame_rate",
            "-of", "default=noprint_wrappers=1:nokey=1",
        ])
        .arg(input)
        .output()
        .map_err(|error| format!("FFprobe could not read the source frame rate: {error}"))?;
    if !output.status.success() {
        return Err("FFprobe could not read the source frame rate.".to_string());
    }
    let text = String::from_utf8_lossy(&output.stdout);
    for line in text.lines() {
        if let Some(rate) = parse_frame_rate(line.trim()) {
            if (1.0..=240.0).contains(&rate) {
                return Ok(rate);
            }
        }
    }
    Ok(30.0)
}

fn parse_frame_rate(value: &str) -> Option<f64> {
    let (numerator, denominator) = value.split_once('/')?;
    let numerator: f64 = numerator.parse().ok()?;
    let denominator: f64 = denominator.parse().ok()?;
    if denominator == 0.0 { return None; }
    let rate = numerator / denominator;
    rate.is_finite().then_some(rate)
}

fn format_fps(fps: f64) -> String {
    format!("{fps:.3}")
}

// FFmpeg equivalent of the Concat WGSL transition. Intermediate values are
// cached with AVExpr's st()/ld() registers: recalculating the same distance and
// Gaussian terms several times per pixel made exports needlessly expensive.
// The 0.40 feather is intentionally wider than the source shader's 0.24 edge
// for a softer reveal, while the flare colour and motion follow the source.
fn build_light_leak_overlay_filter(
    width: u32,
    height: u32,
    fps: f64,
    duration: f64,
    warmth: f64,
) -> String {
    // Build a small transparent flare texture once per frame, then move it
    // across the image with FFmpeg's fast overlay filter. This avoids running
    // exp()/pow() for every output pixel in a custom xfade expression.
    let overlay_width = (width / 2).max(64).min(width);
    let band_width = ((overlay_width as f64 * 0.30).round() as u32)
        .max(2)
        .min(overlay_width);
    let core_width = ((overlay_width as f64 * 0.055).round() as u32)
        .max(2)
        .min(overlay_width);
    let band_x = (overlay_width - band_width) / 2;
    let core_x = (overlay_width - core_width) / 2;
    let blur_sigma = (f64::from(height) * 0.05).clamp(4.0, 54.0);

    let warmth = warmth.clamp(0.0, 100.0) / 100.0;
    let green = (255.0 * (0.92 - 0.47 * warmth)).round() as u8;
    let blue = (255.0 * (0.80 - 0.68 * warmth)).round() as u8;
    let amber = format!("#ff{green:02x}{blue:02x}");
    let amber_opacity = 0.22 + 0.18 * warmth;
    let core_opacity = 0.10 + 0.14 * warmth;

    format!(
        "color=c=black@0.0:s={overlay_width}x{height}:r={}:d={duration:.6},format=rgba,\
         drawbox=x={band_x}:y=0:w={band_width}:h={height}:color={amber}@{amber_opacity:.3}:t=fill:replace=1,\
         drawbox=x={core_x}:y=0:w={core_width}:h={height}:color=white@{core_opacity:.3}:t=fill:replace=1,\
         gblur=sigma={blur_sigma:.2}:steps=2,format=rgba",
        format_fps(fps)
    )
}

fn ffmpeg_xfade_transition_name(value: &str) -> Option<&'static str> {
    match value {
        "wipe-left" => Some("wipeleft"),
        "wipe-right" => Some("wiperight"),
        "wipe-up" => Some("wipeup"),
        "wipe-down" => Some("wipedown"),
        "slide-left" => Some("slideleft"),
        "slide-right" => Some("slideright"),
        "slide-up" => Some("slideup"),
        "slide-down" => Some("slidedown"),
        "circle-open" => Some("circleopen"),
        "zoom-in" => Some("zoomin"),
        "light-leak" => Some("smoothleft"),
        _ => None,
    }
}

fn append_xfade_clip_overlay(
    filters: &mut Vec<String>,
    base_label: &str,
    clip: &SegmentExport,
    source: &MediaInput,
    input_index: usize,
    layer_index: usize,
    width: u32,
    height: u32,
    trim_start: f64,
    trim_end: f64,
    start_padding: f64,
    stop_padding: f64,
    overlay_start: f64,
    overlay_end: f64,
) -> String {
    let padding = match (start_padding > 0.000001, stop_padding > 0.000001) {
        (true, true) => format!(
            "tpad=start_mode=clone:start_duration={start_padding:.6}:stop_mode=clone:stop_duration={stop_padding:.6},"
        ),
        (true, false) => format!("tpad=start_mode=clone:start_duration={start_padding:.6},"),
        (false, true) => format!("tpad=stop_mode=clone:stop_duration={stop_padding:.6},"),
        (false, false) => String::new(),
    };
    let layer = format!("[xfade-layer{layer_index}]");
    let output = format!("[xfade-composite{layer_index}]");
    let transform = if source.kind == "image" {
        build_image_overlay_filter(clip, width, height)
    } else {
        build_video_filter(clip, width, height)
    };
    filters.push(format!(
        "[{input_index}:v:0]trim=start={trim_start:.6}:end={trim_end:.6},{padding}setpts=PTS-STARTPTS+{overlay_start:.6}/TB,{transform},format=rgba{layer}"
    ));
    if source.kind == "image" {
        if has_image_transform_keyframes(clip) {
            filters.push(format!(
                "{base_label}{layer}overlay=x='main_w*{:.4}':y='main_h*{:.4}':format=auto:eof_action=pass:shortest=0:enable='between(t,{overlay_start:.6},{overlay_end:.6})'{output}",
                clip.overlay_offset_x / 100.0,
                clip.overlay_offset_y / 100.0
            ));
        } else {
            filters.push(format!(
                "{base_label}{layer}overlay=x='(main_w-overlay_w)*{:.4}+main_w*{:.4}':y='(main_h-overlay_h)*{:.4}+main_h*{:.4}':format=auto:eof_action=pass:shortest=0:enable='between(t,{overlay_start:.6},{overlay_end:.6})'{output}",
                clip.overlay_position_x / 100.0,
                clip.overlay_offset_x / 100.0,
                clip.overlay_position_y / 100.0,
                clip.overlay_offset_y / 100.0
            ));
        }
    } else {
        filters.push(format!(
            "{base_label}{layer}overlay=0:0:format=auto:eof_action=pass:shortest=0:enable='between(t,{overlay_start:.6},{overlay_end:.6})'{output}"
        ));
    }
    output
}

fn build_filter_graph(
    media: &[MediaInput],
    clips: &[SegmentExport],
    width: u32,
    height: u32,
    fps: f64,
    total_duration: f64,
    audio_media_ids: &HashSet<String>,
    include_video: bool,
) -> Result<FilterGraph, String> {
    let mut filters = Vec::new();
    let input_indices: HashMap<&str, usize> = media
        .iter()
        .enumerate()
        .map(|(index, source)| (source.id.as_str(), index))
        .collect();
    let mut video_label = None;
    let mut audio_label = None;

    if include_video {
        filters.push(format!(
            "color=c=black:s={}x{}:r={}:d={}[base]",
            width, height, format_fps(fps), total_duration
        ));
        let mut visual_clips: Vec<&SegmentExport> = clips.iter().filter(|clip| {
            clip.video_enabled &&
                clip.track_kind != "audio" &&
                media.iter().any(|source| source.id == clip.media_id && source.kind != "audio")
        }).collect();
        visual_clips.sort_by(|a, b| a.track_order.cmp(&b.track_order).then_with(|| a.timeline_start.total_cmp(&b.timeline_start)));

        let mut current = "[base]".to_string();
        let mut index = 0usize;
        while index < visual_clips.len() {
            let clip = visual_clips[index];
            let source = media.iter().find(|source| source.id == clip.media_id)
                .ok_or_else(|| "A timeline clip references missing media.".to_string())?;
            let input_index = *input_indices.get(source.id.as_str()).unwrap();
            let duration = clip.source_end - clip.source_start;

            if let (Some(target_id), Some(xfade_name)) = (
                clip.transition_to_clip_id.as_deref(),
                clip.transition_type.as_deref().and_then(ffmpeg_xfade_transition_name),
            ) {
                let incoming = visual_clips.get(index + 1).copied()
                    .filter(|candidate| candidate.id == target_id)
                    .ok_or_else(|| "An FFmpeg transition must connect the next visual clip on its track.".to_string())?;
                let incoming_source = media.iter().find(|item| item.id == incoming.media_id)
                    .ok_or_else(|| "An FFmpeg transition references missing media.".to_string())?;
                let incoming_input_index = *input_indices.get(incoming_source.id.as_str()).unwrap();
                let transition_duration = clip.transition_duration_seconds.unwrap_or_default();
                let half = transition_duration / 2.0;
                let cut = incoming.timeline_start;
                let transition_start = cut - half;
                let transition_end = cut + half;

                // A preceding transition may already have composited this clip.
                let outgoing_is_already_composited = clips.iter().any(|candidate|
                    candidate.transition_to_clip_id.as_deref() == Some(clip.id.as_str())
                );
                let base_a = format!("[xfade-base-a{index}]");
                let base_b = format!("[xfade-base-b{index}]");
                filters.push(format!("{current}split=2{base_a}{base_b}"));
                let composite_a = if outgoing_is_already_composited {
                    base_a
                } else {
                    let media_duration = source.duration_seconds
                        .filter(|value| value.is_finite() && *value >= 0.0);
                    let available_after = media_duration
                        .map(|value| (value - clip.source_end).max(0.0))
                        .unwrap_or(0.0);
                    let extension = half.min(available_after);
                    append_xfade_clip_overlay(
                        &mut filters, &base_a, clip, source, input_index, index * 2,
                        width, height, clip.source_start, clip.source_end + extension,
                        0.0, half - extension, clip.timeline_start, transition_end,
                    )
                };
                let incoming_extension = half.min(incoming.source_start.max(0.0));
                let composite_b = append_xfade_clip_overlay(
                    &mut filters, &base_b, incoming, incoming_source, incoming_input_index, index * 2 + 1,
                    width, height,
                    (incoming.source_start - incoming_extension).max(0.0),
                    incoming.source_end,
                    half - incoming_extension, 0.0,
                    transition_start,
                    incoming.timeline_start + (incoming.source_end - incoming.source_start),
                );
                let next = format!("[xfade-output{index}]");
                if clip.transition_type.as_deref() == Some("light-leak") {
                    let light_base = format!("[light-leak-base{index}]");
                    let light_overlay = format!("[light-leak-overlay{index}]");
                    let warmth = clip.transition_warmth.unwrap_or(70.0);
                    filters.push(format!(
                        "{composite_a}{composite_b}xfade=transition=smoothleft:duration={transition_duration:.6}:offset={transition_start:.6}{light_base}"
                    ));
                    filters.push(format!(
                        "{}{light_overlay}",
                        build_light_leak_overlay_filter(
                            width, height, fps, transition_duration, warmth,
                        )
                    ));
                    filters.push(format!(
                        "{light_base}{light_overlay}overlay=x='-overlay_w+(main_w+overlay_w)*clip((t-{transition_start:.6})/{transition_duration:.6},0,1)':y=0:format=auto:eof_action=pass:shortest=0:enable='between(t,{transition_start:.6},{transition_end:.6})'{next}"
                    ));
                } else {
                    filters.push(format!(
                        "{composite_a}{composite_b}xfade=transition={xfade_name}:duration={transition_duration:.6}:offset={transition_start:.6}{next}"
                    ));
                }
                current = next;
                index += 2;
                continue;
            }

            // A dissolve overlaps the two clip layers without moving either edit point.
            // Clone the edge frames only when the source has no extra handles available.
            let incoming_duration = clips.iter()
                .find(|candidate| {
                    candidate.transition_to_clip_id.as_deref() == Some(clip.id.as_str())
                        && candidate.transition_type.as_deref() == Some("cross-dissolve")
                })
                .and_then(|candidate| candidate.transition_duration_seconds)
                .unwrap_or_default();
            let incoming_half = incoming_duration / 2.0;
            let outgoing_half = if clip.transition_type.as_deref() == Some("cross-dissolve") {
                clip.transition_duration_seconds.unwrap_or_default() / 2.0
            } else {
                0.0
            };
            let media_duration = source.duration_seconds
                .filter(|value| value.is_finite() && *value >= 0.0);
            // Real footage from the source handle is always preferred, including for
            // split clips of one source (their handle is the neighbouring footage).
            let incoming_source_extension = incoming_half.min(clip.source_start.max(0.0));
            let incoming_padding = (incoming_half - incoming_source_extension).max(0.0);
            let available_after_source = media_duration
                .map(|value| (value - clip.source_end).max(0.0))
                .unwrap_or(0.0);
            let outgoing_source_extension = outgoing_half.min(available_after_source);
            let outgoing_padding = (outgoing_half - outgoing_source_extension).max(0.0);
            let source_trim_start = (clip.source_start - incoming_source_extension).max(0.0);
            let source_trim_end = clip.source_end + outgoing_source_extension;
            let overlay_start = clip.timeline_start - incoming_half;
            let overlay_end = clip.timeline_start + duration + outgoing_half;
            let padding = match (incoming_padding > 0.0, outgoing_padding > 0.0) {
                (true, true) => format!(
                    "tpad=start_mode=clone:start_duration={incoming_padding:.6}:stop_mode=clone:stop_duration={outgoing_padding:.6},"
                ),
                (true, false) => format!(
                    "tpad=start_mode=clone:start_duration={incoming_padding:.6},"
                ),
                (false, true) => format!(
                    "tpad=stop_mode=clone:stop_duration={outgoing_padding:.6},"
                ),
                (false, false) => String::new(),
            };
            let alpha_fade = if incoming_duration > 0.0 {
                format!(",fade=t=in:st={overlay_start:.6}:d={incoming_duration:.6}:alpha=1")
            } else {
                String::new()
            };
            let next = format!("[composite{index}]");
            if source.kind == "image" {
                let image_filter = build_image_overlay_filter(clip, width, height);
                filters.push(format!(
                    "[{input_index}:v:0]trim=start={source_trim_start:.6}:end={source_trim_end:.6},{padding}setpts=PTS-STARTPTS+{overlay_start:.6}/TB,{image_filter},format=rgba{alpha_fade}[v{index}]"
                ));
                if has_image_transform_keyframes(clip) {
                    filters.push(format!(
                        "{current}[v{index}]overlay=x='main_w*{:.4}':y='main_h*{:.4}':format=auto:eof_action=pass:shortest=0:enable='between(t,{overlay_start:.6},{overlay_end:.6})'{next}",
                        clip.overlay_offset_x / 100.0,
                        clip.overlay_offset_y / 100.0
                    ));
                } else {
                    filters.push(format!(
                        "{current}[v{index}]overlay=x='(main_w-overlay_w)*{:.4}+main_w*{:.4}':y='(main_h-overlay_h)*{:.4}+main_h*{:.4}':format=auto:eof_action=pass:shortest=0:enable='between(t,{overlay_start:.6},{overlay_end:.6})'{next}",
                        clip.overlay_position_x / 100.0,
                        clip.overlay_offset_x / 100.0,
                        clip.overlay_position_y / 100.0,
                        clip.overlay_offset_y / 100.0
                    ));
                }
            } else {
                let crop = build_video_filter(clip, width, height);
                filters.push(format!(
                    "[{input_index}:v:0]trim=start={source_trim_start:.6}:end={source_trim_end:.6},{padding}setpts=PTS-STARTPTS+{overlay_start:.6}/TB,{crop},format=rgba{alpha_fade}[v{index}]"
                ));
                filters.push(format!(
                    "{current}[v{index}]overlay=0:0:format=auto:eof_action=pass:shortest=0:enable='between(t,{overlay_start:.6},{overlay_end:.6})'{next}"
                ));
            }
            current = next;
            index += 1;
        }
        if visual_clips.is_empty() {
            video_label = Some("[base]".to_string());
        } else {
            let mut composite = current;
            let mut transition_sources: Vec<&SegmentExport> = clips.iter()
                .filter(|clip| {
                    clip.video_enabled
                        && clip.transition_to_clip_id.is_some()
                        && clip.transition_type.as_deref() == Some("dip-black")
                })
                .filter(|clip| {
                    match clip.transition_to_clip_id.as_deref() {
                        Some(target_id) => clips.iter().any(|target| target.id == target_id && target.video_enabled),
                        None => false,
                    }
                })
                .collect();
            transition_sources.sort_by(|a, b| a.timeline_start.total_cmp(&b.timeline_start));
            for (index, outgoing) in transition_sources.iter().enumerate() {
                let target_id = outgoing.transition_to_clip_id.as_deref().unwrap();
                let target = clips.iter().find(|clip| clip.id == target_id)
                    .ok_or_else(|| "A transition references a missing next clip.".to_string())?;
                let total = outgoing.transition_duration_seconds.unwrap_or_default();
                let half = total / 2.0;
                let cut = target.timeline_start;
                let start = cut - half;
                let mask = format!("[transition-mask{index}]");
                let next = format!("[transitioned{index}]");
                filters.push(format!(
                    "color=c=black:s={}x{}:r={}:d={total_duration:.6},format=rgba,fade=t=in:st={start:.6}:d={half:.6}:alpha=1,fade=t=out:st={cut:.6}:d={half:.6}:alpha=1{mask}",
                    width, height, format_fps(fps)
                ));
                filters.push(format!(
                    "{composite}{mask}overlay=0:0:format=auto:eof_action=pass:shortest=0{next}"
                ));
                composite = next;
            }
            filters.push(format!("{composite}null[vout]"));
            video_label = Some("[vout]".to_string());
            debug_assert!(visual_clips.len() <= MAX_TIMELINE_CLIPS);
        }
    }

    let mut audio_clips: Vec<(usize, &SegmentExport)> = clips
        .iter()
        .filter(|clip| {
            clip.audio_enabled &&
                (audio_media_ids.contains(&clip.media_id) || clip.track_kind == "audio")
        })
        .enumerate()
        .collect();
    audio_clips.sort_by(|a, b| a.1.track_order.cmp(&b.1.track_order).then_with(|| a.1.timeline_start.total_cmp(&b.1.timeline_start)));
    let mut audio_labels = Vec::new();
    for (index, (_, clip)) in audio_clips.iter().enumerate() {
        let source_index = *input_indices.get(clip.media_id.as_str())
            .ok_or_else(|| "An audio clip references missing media.".to_string())?;
        let delay_ms = (clip.timeline_start * 1000.0).round() as u64;
        let clip_duration = clip.source_end - clip.source_start;
        let fade_in = clip.audio_fade_in_seconds.min(clip_duration);
        let fade_out = clip.audio_fade_out_seconds.min(clip_duration);
        let time_expression = "t";
        let volume_expression = keyframe_expression(clip, "volume", clip.audio_volume, time_expression);
        let mut audio_filter = if let Some(expression) = volume_expression {
            format!(
                "[{source_index}:a:0]atrim=start={:.6}:end={:.6},asetpts=PTS-STARTPTS,volume='({expression})/100':eval=frame",
                clip.source_start, clip.source_end
            )
        } else {
            format!(
                "[{source_index}:a:0]atrim=start={:.6}:end={:.6},asetpts=PTS-STARTPTS,volume={:.4}",
                clip.source_start, clip.source_end, clip.audio_volume / 100.0
            )
        };
        if fade_in > 0.0 {
            audio_filter.push_str(&format!(",afade=t=in:st=0:d={fade_in:.6}"));
        }
        if fade_out > 0.0 {
            let fade_out_start = (clip_duration - fade_out).max(0.0);
            audio_filter.push_str(&format!(",afade=t=out:st={fade_out_start:.6}:d={fade_out:.6}"));
        }
        audio_filter.push_str(&format!(",adelay={delay_ms}:all=1[a{index}]"));
        filters.push(audio_filter);
        audio_labels.push(format!("[a{index}]"));
    }
    if !audio_labels.is_empty() {
        let joined = audio_labels.join("");
        filters.push(format!(
            "{joined}amix=inputs={}:duration=longest:dropout_transition=0:normalize=0,atrim=duration={total_duration:.6}[aout]",
            audio_labels.len()
        ));
        audio_label = Some("[aout]".to_string());
    }

    Ok(FilterGraph {
        graph: filters.join(";"),
        video_label,
        audio_label,
    })
}

fn push_rotation_filter(filters: &mut Vec<String>, rotation_degrees: f64) {
    if (rotation_degrees - 90.0).abs() < 0.01 {
        filters.push("transpose=clock".to_string());
    } else if (rotation_degrees - 180.0).abs() < 0.01 {
        filters.push("hflip".to_string()); filters.push("vflip".to_string());
    } else if (rotation_degrees - 270.0).abs() < 0.01 {
        filters.push("transpose=cclock".to_string());
    } else if rotation_degrees.abs() >= 0.01 {
        let radians = rotation_degrees.to_radians();
        filters.push(format!("rotate={radians:.6}:ow=rotw({radians:.6}):oh=roth({radians:.6}):c=black@0.0"));
    }
}

fn build_clip_effect_filters(effects: &[EffectExport]) -> Vec<String> {
    let mut filters = Vec::new();
    for effect in effects {
        let amount = effect.intensity.clamp(0.0, 100.0) / 100.0;
        if amount <= 0.0 { continue; }
        let filter = match effect.effect_type.as_str() {
            "brightness" => Some(format!("eq=brightness={:.4}", amount * 0.35)),
            "contrast" => Some(format!("eq=contrast={:.4}", 1.0 + amount * 0.8)),
            "saturation" => Some(format!("eq=saturation={:.4}", 1.0 + amount * 2.0)),
            "blur" => {
                let radius = amount * 8.0;
                Some(format!("boxblur=lr={radius:.2}:lp=1:cr={radius:.2}:cp=1"))
            }
            "grayscale" => Some(format!("hue=s={:.4}", 1.0 - amount)),
            "sepia" => {
                let mix = amount;
                Some(format!(
                    "colorchannelmixer=rr={:.4}:rg={:.4}:rb={:.4}:gr={:.4}:gg={:.4}:gb={:.4}:br={:.4}:bg={:.4}:bb={:.4}",
                    1.0 - 0.607 * mix, 0.769 * mix, 0.189 * mix,
                    0.349 * mix, 1.0 - 0.314 * mix, 0.168 * mix,
                    0.272 * mix, 0.534 * mix, 1.0 - 0.869 * mix
                ))
            }
            "warmth" => Some(format!(
                "colorbalance=rs={:.4}:gs=0:bs={:.4}:rm={:.4}:gm=0:bm={:.4}:rh={:.4}:gh=0:bh={:.4}:pl=1",
                amount * 0.18, -amount * 0.18,
                amount * 0.12, -amount * 0.12,
                amount * 0.08, -amount * 0.08
            )),
            "cool" => Some(format!(
                "colorbalance=rs={:.4}:gs=0:bs={:.4}:rm={:.4}:gm=0:bm={:.4}:rh={:.4}:gh=0:bh={:.4}:pl=1",
                -amount * 0.16, amount * 0.18,
                -amount * 0.11, amount * 0.14,
                -amount * 0.07, amount * 0.10
            )),
            _ => None,
        };
        if let Some(filter) = filter { filters.push(filter); }
    }
    filters
}

fn keyframe_expression(
    segment: &SegmentExport,
    property: &str,
    base_value: f64,
    time_expression: &str,
) -> Option<String> {
    let mut frames: Vec<&KeyframeExport> = segment.keyframes.iter()
        .filter(|frame| frame.property == property)
        .collect();
    frames.sort_by(|left, right| left.time.total_cmp(&right.time));
    if frames.is_empty() {
        return None;
    }

    let mut expression = format!("{:.6}", frames.last()?.value);
    for pair in frames.windows(2).rev() {
        let left = pair[0];
        let right = pair[1];
        let duration = (right.time - left.time).max(0.000001);
        let progress = format!("((({time_expression})-{:.6})/{duration:.6})", left.time);
        let eased = match left.interpolation.as_str() {
            "ease-in" => format!("pow({progress},2)"),
            "ease-out" => format!("(1-pow(1-{progress},2))"),
            "ease-in-out" => format!("if(lt({progress},0.5),2*pow({progress},2),1-pow(-2*{progress}+2,2)/2)"),
            _ => progress,
        };
        let interpolated = format!(
            "({:.6}+({:.6})*({eased}))",
            left.value,
            right.value - left.value,
        );
        expression = format!(
            "if(lt(({time_expression}),{:.6}),{interpolated},{expression})",
            right.time,
        );
    }
    expression = format!(
        "if(lt(({time_expression}),{:.6}),{:.6},{expression})",
        frames[0].time, base_value,
    );
    Some(expression)
}

fn keyframe_value_or_base(
    segment: &SegmentExport,
    property: &str,
    base_value: f64,
    time_expression: &str,
) -> String {
    keyframe_expression(segment, property, base_value, time_expression)
        .unwrap_or_else(|| format!("{base_value:.6}"))
}

fn has_keyframe(segment: &SegmentExport, property: &str) -> bool {
    segment.keyframes.iter().any(|frame| frame.property == property)
}

fn append_opacity_filter(filters: &mut Vec<String>, segment: &SegmentExport, time_expression: &str) {
    if has_keyframe(segment, "opacity") {
        // geq uses uppercase T for the current frame timestamp.
        let opacity_time = time_expression.replace('t', "T");
        let expression = keyframe_value_or_base(segment, "opacity", segment.opacity, &opacity_time);
        filters.push(format!(
            "format=rgba,geq=a='alpha(X,Y)*({expression})'"
        ));
    } else if segment.opacity < 0.999999 {
        filters.push(format!("format=rgba,colorchannelmixer=aa={:.6}", segment.opacity));
    }
}

fn build_video_filter(segment: &SegmentExport, width: u32, height: u32) -> String {
    let time_expression = format!("(t-{:.6})", segment.timeline_start);
    let has_transform_keyframes = ["scale", "positionX", "positionY", "rotation"]
        .iter()
        .any(|property| has_keyframe(segment, property));
    let mut filters = Vec::new();

    if has_transform_keyframes {
        let zoom = keyframe_value_or_base(segment, "scale", segment.zoom, &time_expression);
        let position_x = keyframe_value_or_base(segment, "positionX", segment.position_x, &time_expression);
        let position_y = keyframe_value_or_base(segment, "positionY", segment.position_y, &time_expression);
        let rotation = keyframe_value_or_base(segment, "rotation", segment.rotation_degrees, &time_expression);
        let diagonal = ((f64::from(width).powi(2) + f64::from(height).powi(2)).sqrt().ceil()) as u32;

        // Scale the layer for every frame, then pad it to at least the canvas size.
        // The crop dimensions stay fixed; only x/y move per frame, which is supported
        // by FFmpeg's crop filter and avoids trying to animate crop w/h.
        let aspect_mode = if matches!(segment.fit_mode, CropFitMode::Fill) { "increase" } else { "decrease" };
        filters.push(format!(
            "format=rgba,scale=w='max(2,trunc({width}*({zoom})/2)*2)':h='max(2,trunc({height}*({zoom})/2)*2)':force_original_aspect_ratio={aspect_mode}:eval=frame"
        ));
        filters.push(format!(
            "pad=w='max(iw,{width})':h='max(ih,{height})':x='if(lt(iw,{width}),(ow-iw)*({position_x})/100,0)':y='if(lt(ih,{height}),(oh-ih)*({position_y})/100,0)':color=black@0:eval=frame"
        ));
        filters.push(format!(
            "crop={width}:{height}:x='(in_w-out_w)*({position_x})/100':y='(in_h-out_h)*({position_y})/100'"
        ));
        filters.push(format!(
            "rotate=angle='({rotation})*PI/180':ow={diagonal}:oh={diagonal}:c=black@0"
        ));
        filters.push(format!(
            "crop={width}:{height}:x=(in_w-out_w)/2:y=(in_h-out_h)/2"
        ));
    } else {
        let zoom = match segment.fit_mode {
            CropFitMode::Fit => segment.zoom.min(1.0),
            CropFitMode::Fill => segment.zoom.max(1.0),
        };
        push_rotation_filter(&mut filters, segment.rotation_degrees);

        if matches!(segment.fit_mode, CropFitMode::Fill) {
            // Crop the requested viewport in source pixels before scaling it to the
            // canvas. This keeps 1000% zoom from allocating a 10x output-sized frame.
            let aspect = f64::from(width) / f64::from(height);
            let crop_width = format!("trunc(min(iw,ih*{aspect:.6})/{zoom:.6}/2)*2");
            let crop_height = format!("trunc(min(ih,iw/{aspect:.6})/{zoom:.6}/2)*2");
            filters.push(format!(
                "crop=w='{crop_width}':h='{crop_height}':x=(iw-ow)*{:.4}:y=(ih-oh)*{:.4}",
                segment.position_x / 100.0,
                segment.position_y / 100.0
            ));
            filters.push(format!("scale={width}:{height}"));
        } else {
            let scaled_width = even_scaled_dimension(width, zoom);
            let scaled_height = even_scaled_dimension(height, zoom);
            let padded_width = width.saturating_mul(2);
            let padded_height = height.saturating_mul(2);
            filters.push(format!(
                "scale=w={scaled_width}:h={scaled_height}:force_original_aspect_ratio=decrease"
            ));
            filters.push(format!(
                "pad=w='max(iw,{padded_width})':h='max(ih,{padded_height})':x=(ow-iw)/2:y=(oh-ih)/2:color=black"
            ));
            filters.push(format!(
                "crop={width}:{height}:x=(in_w-out_w)*{:.4}:y=(in_h-out_h)*{:.4}",
                segment.position_x / 100.0,
                segment.position_y / 100.0
            ));
        }
    }

    if segment.mirror_horizontal {
        filters.push("hflip".to_string());
    }
    filters.push("setsar=1".to_string());
    filters.extend(build_clip_effect_filters(&segment.effects));
    if let Some(mask) = &segment.crop_mask {
        filters.push(build_crop_mask_filter(mask, width, height));
    }
    append_opacity_filter(&mut filters, segment, &time_expression);
    filters.join(",")
}

fn build_crop_mask_filter(mask: &CropMaskExport, width: u32, height: u32) -> String {
    // Work in final canvas coordinates: crop to the selected viewport, then
    // pad back to the full canvas using transparent pixels for lower tracks.
    let width = width.max(2) & !1;
    let height = height.max(2) & !1;
    let left = mask.left.clamp(0.0, 100.0);
    let top = mask.top.clamp(0.0, 100.0);
    let viewport_width = mask.width.clamp(3.0, 100.0);
    let viewport_height = mask.height.clamp(3.0, 100.0);
    let x = (((f64::from(width) * left / 100.0).floor() as u32) & !1).min(width - 2);
    let y = (((f64::from(height) * top / 100.0).floor() as u32) & !1).min(height - 2);
    let max_width = width - x;
    let max_height = height - y;
    let crop_width = (((f64::from(width) * viewport_width / 100.0).round() as u32).max(2) & !1)
        .min(max_width);
    let crop_height = (((f64::from(height) * viewport_height / 100.0).round() as u32).max(2) & !1)
        .min(max_height);

    format!(
        "format=rgba,crop={crop_width}:{crop_height}:{x}:{y},pad={width}:{height}:{x}:{y}:color=black@0.0,format=rgba"
    )
}

fn has_image_transform_keyframes(segment: &SegmentExport) -> bool {
    ["scale", "positionX", "positionY", "rotation"]
        .iter()
        .any(|property| has_keyframe(segment, property))
}

fn build_image_overlay_filter(segment: &SegmentExport, width: u32, height: u32) -> String {
    let time_expression = format!("(t-{:.6})", segment.timeline_start);
    let animated_transform = has_image_transform_keyframes(segment);
    let mut filters = Vec::new();
    if animated_transform {
        let scale = keyframe_value_or_base(segment, "scale", segment.overlay_scale, &time_expression);
        let position_x = keyframe_value_or_base(segment, "positionX", segment.overlay_position_x, &time_expression);
        let position_y = keyframe_value_or_base(segment, "positionY", segment.overlay_position_y, &time_expression);
        let rotation = keyframe_value_or_base(segment, "rotation", segment.rotation_degrees, &time_expression);
        let diagonal = ((f64::from(width).powi(2) + f64::from(height).powi(2)).sqrt().ceil()) as u32;

        // Build the animated image on a fixed transparent canvas. Only the
        // scale/pad stage changes dimensions; crop returns to a stable canvas
        // before rotation and final compositing.
        filters.push(format!(
            "format=rgba,scale=w='max(2,trunc({width}*({scale})/2)*2)':h='max(2,trunc({height}*({scale})/2)*2)':force_original_aspect_ratio=decrease:eval=frame"
        ));
        filters.push(format!(
            "pad=w='max(iw,{width})':h='max(ih,{height})':x='if(lt(iw,{width}),(ow-iw)*({position_x})/100,0)':y='if(lt(ih,{height}),(oh-ih)*({position_y})/100,0)':color=black@0:eval=frame"
        ));
        filters.push(format!(
            "crop={width}:{height}:x='(in_w-out_w)*({position_x})/100':y='(in_h-out_h)*({position_y})/100'"
        ));
        filters.push(format!(
            "rotate=angle='({rotation})*PI/180':ow={diagonal}:oh={diagonal}:c=black@0"
        ));
        filters.push(format!(
            "crop={width}:{height}:x=(in_w-out_w)/2:y=(in_h-out_h)/2"
        ));
    } else {
        let box_width = even_scaled_dimension(width, segment.overlay_scale);
        let box_height = even_scaled_dimension(height, segment.overlay_scale);
        push_rotation_filter(&mut filters, segment.rotation_degrees);
        filters.push(format!(
            "scale=w={box_width}:h={box_height}:force_original_aspect_ratio=decrease,pad={box_width}:{box_height}:(ow-iw)/2:(oh-ih)/2:color=black@0"
        ));
    }
    if segment.mirror_horizontal {
        filters.push("hflip".to_string());
    }
    filters.extend(build_clip_effect_filters(&segment.effects));
    filters.push("format=rgba".to_string());
    append_opacity_filter(&mut filters, segment, &time_expression);
    filters.join(",")
}

fn even_scaled_dimension(value: u32, zoom: f64) -> u32 {
    let scaled = (f64::from(value) * zoom).ceil() as u32;
    (scaled.saturating_add(1)) & !1
}

fn add_video_codec(command: &mut Command, format: &str) -> Result<(), String> {
    match format {
        "mp4" => { command.args(["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p"]); }
        "webm" => { command.args(["-c:v", "libvpx-vp9", "-crf", "32", "-b:v", "0", "-deadline", "good", "-cpu-used", "4", "-pix_fmt", "yuv420p"]); }
        "mkv" => { command.args(["-c:v", "ffv1", "-level", "3", "-g", "1", "-pix_fmt", "yuv444p"]); }
        "mov" => { command.args(["-c:v", "prores_ks", "-profile:v", "2", "-pix_fmt", "yuv422p10le"]); }
        _ => return Err("Unsupported video format.".to_string()),
    }
    Ok(())
}

fn add_video_audio_codec(command: &mut Command, format: &str) {
    match format {
        "webm" => { command.args(["-c:a", "libopus", "-b:a", "192k"]); }
        "mkv" => { command.args(["-c:a", "flac"]); }
        "mov" => { command.args(["-c:a", "pcm_s16le"]); }
        _ => { command.args(["-c:a", "aac", "-b:a", "192k"]); }
    }
    if format == "mp4" {
        command.args(["-movflags", "+faststart"]);
    }
}

fn add_audio_codec(command: &mut Command, format: &str) -> Result<(), String> {
    match format {
        "mp3" => { command.args(["-c:a", "libmp3lame", "-q:a", "2"]); }
        "wav" => { command.args(["-c:a", "pcm_s16le"]); }
        "aac" => { command.args(["-c:a", "aac", "-b:a", "192k"]); }
        _ => return Err("Unsupported audio format.".to_string()),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn video_thumbnail_filter_contains_full_frame_without_cropping() {
        let filter = video_thumbnail_filter();
        assert!(filter.contains("scale=480:270:force_original_aspect_ratio=decrease"));
        assert!(filter.contains("pad=480:270:(ow-iw)/2:(oh-ih)/2"));
        assert!(!filter.contains("force_original_aspect_ratio=increase"));
    }

    #[test]
    fn video_thumbnail_cache_key_changes_when_source_duration_changes() {
        let path = Path::new("source.mp4");
        let first = media_thumbnail_cache_key(path, 1024, 99, 10.0);
        let second = media_thumbnail_cache_key(path, 1024, 99, 20.0);
        assert_ne!(first, second);
    }

    fn media(kind: &str) -> MediaInput {
        MediaInput {
            id: "source-1".to_string(),
            path: "source.mp4".to_string(),
            kind: kind.to_string(),
            duration_seconds: Some(100.0),
        }
    }

    fn segment() -> SegmentExport {
        SegmentExport {
            id: "test-clip".to_string(),
            transition_to_clip_id: None,
            transition_type: None,
            transition_duration_seconds: None,
            transition_warmth: None,
            media_id: "source-1".to_string(),
            track_id: "video-1".to_string(),
            track_kind: "video".to_string(),
            track_order: 0,
            video_enabled: true,
            audio_enabled: true,
            audio_volume: 100.0,
            opacity: 1.0,
            keyframes: Vec::new(),
            audio_fade_in_seconds: 0.0,
            audio_fade_out_seconds: 0.0,
            source_start: 0.0,
            source_end: 5.0,
            timeline_start: 0.0,
            fit_mode: CropFitMode::Fill,
            zoom: 1.0,
            rotation_degrees: 0.0,
            mirror_horizontal: false,
            position_x: 50.0,
            position_y: 50.0,
            overlay_scale: 0.35,
            overlay_position_x: 50.0,
            overlay_position_y: 50.0,
            overlay_offset_x: 0.0,
            overlay_offset_y: 0.0,
            crop_mask: None,

            effects: Vec::new(),
        }
    }

    #[test]
    fn drawtext_caption_filter_keeps_timing_style_and_alignment() {
        let caption = CaptionExport {
            start: 1.25,
            end: 2.75,
            text: "Hello\nworld".to_string(),
            style_id: "classic".to_string(),
        };
        let style = CaptionStyleExport {
            id: "classic".to_string(),
            font_family: "Arial".to_string(),
            font_size: 96.0,
            color: "#ffffff".to_string(),
            background_color: "#000000".to_string(),
            background_opacity: 0.42,
            outline_color: "#000000".to_string(),
            outline_width: 4.0,
            bold: true,
            italic: false,
            alignment: "center".to_string(),
            position_y: 88.0,
        };
        let filter = build_caption_drawtext_filter(
            &caption,
            &style,
            Path::new(r"C:\Windows\Fonts\arialbd.ttf"),
            Path::new(r"C:\Temp\caption.txt"),
        );
        assert!(filter.contains("drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf'"));
        assert!(filter.contains("textfile='C\\:/Temp/caption.txt'"));
        assert!(filter.contains("fontsize=96.00"));
        assert!(filter.contains("text_align=center"));
        assert!(!filter.contains("text_align=MC"));
        assert!(filter.contains("boxcolor=#000000@0.420"));
        assert!(filter.contains("between(t,1.250000,2.750000)"));
    }

    #[test]
    fn drawtext_uses_supported_alignment_values() {
        let caption = CaptionExport {
            start: 0.0,
            end: 1.0,
            text: "Alignment".to_string(),
            style_id: "style".to_string(),
        };
        let font = Path::new("font.ttf");
        let text = Path::new("caption.txt");
        for (alignment, expected) in [
            ("left", "text_align=left"),
            ("center", "text_align=center"),
            ("right", "text_align=right"),
        ] {
            let style = CaptionStyleExport {
                id: "style".to_string(),
                font_family: "Arial".to_string(),
                font_size: 48.0,
                color: "#ffffff".to_string(),
                background_color: "#000000".to_string(),
                background_opacity: 0.0,
                outline_color: "#000000".to_string(),
                outline_width: 0.0,
                bold: false,
                italic: false,
                alignment: alignment.to_string(),
                position_y: 88.0,
            };
            let filter = build_caption_drawtext_filter(&caption, &style, font, text);
            assert!(filter.contains(expected), "unsupported output for {alignment}");
            assert!(!filter.contains("text_align=M"));
        }
    }

    #[test]
    fn caption_filter_escapes_paths_with_special_characters() {
        assert_eq!(
            escape_filter_path(Path::new(r"C:\Temp\caption's,final.txt")),
            "C\\:/Temp/caption\\'s\\,final.txt"
        );
    }

    #[test]
    fn accepts_the_native_project_extension_case_insensitively() {
        assert!(validate_project_extension(Path::new("edit.evc")).is_ok());
        assert!(validate_project_extension(Path::new("edit.EVC")).is_ok());
    }

    #[test]
    fn rejects_non_project_file_extensions() {
        assert!(validate_project_extension(Path::new("edit.json")).is_err());
        assert!(validate_project_extension(Path::new("edit.mp4")).is_err());
    }

    #[test]
    fn normalizes_project_paths_to_existing_parent_directories() {
        let path = normalize_project_file_path("my-edit.evc").expect("current directory exists");
        assert_eq!(path.extension().and_then(|value| value.to_str()), Some("evc"));
        assert!(path.is_absolute());
    }

    #[test]
    fn crop_filter_preserves_aspect_ratio_and_output_dimensions() {
        let filter = build_video_filter(&segment(), 1920, 1080);
        assert!(filter.contains("crop=w='trunc(min(iw,ih*1.777778)"));
        assert!(filter.contains("x=(iw-ow)*0.5000:y=(ih-oh)*0.5000"));
        assert!(filter.contains("scale=1920:1080"));
        assert!(filter.ends_with("setsar=1"));
    }

    #[test]
    fn full_size_video_frame_can_be_positioned_with_crop_offsets() {
        let mut value = segment();
        value.position_x = 0.0;
        value.position_y = 100.0;
        let filter = build_video_filter(&value, 1920, 1080);
        assert!(filter.contains("x=(iw-ow)*0.0000:y=(ih-oh)*1.0000"));
        assert!(filter.contains("scale=1920:1080"));
        assert!(filter.ends_with("setsar=1"));
    }

    #[test]
    fn fit_filter_adds_padding_without_stretching() {
        let mut value = segment();
        value.fit_mode = CropFitMode::Fit;
        let filter = build_video_filter(&value, 1080, 1920);
        assert!(filter.contains("force_original_aspect_ratio=decrease"));
        assert!(filter.contains("pad=w='max(iw,2160)':h='max(ih,3840)'"));
        assert!(filter.contains("crop=1080:1920"));
    }

    #[test]
    fn image_overlay_preserves_transparency_and_uses_custom_size() {
        let mut value = segment();
        value.overlay_scale = 0.25;
        let filter = build_image_overlay_filter(&value, 1920, 1080);
        assert!(filter.contains("pad=480:270"));
        assert!(filter.contains("color=black@0"));
        assert!(filter.contains("format=rgba"));
    }

    #[test]
    fn image_overlay_can_be_larger_than_the_canvas() {
        let mut value = segment();
        value.overlay_scale = 2.5;
        let filter = build_image_overlay_filter(&value, 1920, 1080);
        assert!(filter.contains("pad=4800:2700"));
    }

    #[test]
    fn image_overlay_offsets_can_place_images_beyond_canvas_edges() {
        let mut overlay = media("image");
        overlay.id = "overlay-1".to_string();
        let mut clip = segment();
        clip.media_id = "overlay-1".to_string();
        clip.track_id = "overlay-1".to_string();
        clip.track_kind = "overlay".to_string();
        clip.overlay_offset_x = -20.0;
        clip.overlay_offset_y = 115.0;
        let audio_ids = HashSet::new();
        let graph = build_filter_graph(
            &[overlay],
            &[clip],
            1920, 1080, 30.0, 5.0, &audio_ids, true
        ).expect("filter graph");
        assert!(graph.graph.contains("+main_w*-0.2000"));
        assert!(graph.graph.contains("+main_h*1.1500"));
    }

    #[test]
    fn filter_graph_builds_two_separate_layers() {
        let mut second_media = media("image");
        second_media.id = "overlay-1".to_string();
        let mut overlay = segment();
        overlay.media_id = "overlay-1".to_string();
        overlay.track_id = "overlay-1".to_string();
        overlay.track_kind = "overlay".to_string();
        overlay.track_order = 1;
        overlay.timeline_start = 1.0;
        let mut audio_ids = HashSet::new();
        audio_ids.insert("source-1".to_string());
        let graph = build_filter_graph(
            &[media("video"), second_media],
            &[segment(), overlay],
            1280, 720, 30.0, 5.0, &audio_ids, true
        ).expect("filter graph");
        assert!(graph.graph.contains("[0:v:0]"));
        assert!(graph.graph.contains("[1:v:0]"));
        assert!(graph.graph.contains("overlay=0:0"));
        assert!(graph.graph.contains("overlay=x='(main_w-overlay_w)*0.5000+main_w*0.0000':y='(main_h-overlay_h)*0.5000+main_h*0.0000':format=auto"));
        assert!(graph.graph.contains("between(t,1.000000,6.000000)"));
        assert_eq!(graph.video_label.as_deref(), Some("[vout]"));
        assert!(graph.audio_label.is_some());
    }


    #[test]
    fn filter_graph_uses_a_fixed_canvas_for_animated_image_layers() {
        let mut second_media = media("image");
        second_media.id = "animated-image".to_string();
        let mut overlay = segment();
        overlay.id = "animated-overlay-clip".to_string();
        overlay.media_id = "animated-image".to_string();
        overlay.track_id = "overlay-1".to_string();
        overlay.track_kind = "overlay".to_string();
        overlay.track_order = 1;
        overlay.timeline_start = 1.0;
        overlay.keyframes = vec![
            keyframe("positionX", 0.0, 15.0, "linear"),
            keyframe("positionX", 5.0, 85.0, "ease-in-out"),
            keyframe("positionY", 0.0, 25.0, "linear"),
            keyframe("positionY", 5.0, 75.0, "linear"),
        ];
        let mut audio_ids = HashSet::new();
        audio_ids.insert("source-1".to_string());
        let graph = build_filter_graph(
            &[media("video"), second_media],
            &[segment(), overlay],
            1280, 720, 30.0, 6.0, &audio_ids, true
        ).expect("animated image filter graph");
        assert!(graph.graph.contains("pad=w='max(iw,1280)'"));
        assert!(graph.graph.contains("crop=1280:720:x='(in_w-out_w)*("));
        assert!(graph.graph.contains("overlay=x='main_w*0.0000':y='main_h*0.0000'"));
        assert!(graph.graph.contains("pow(-2*"));
        assert!(graph.graph.contains("between(t,1.000000,6.000000)"));
    }

    #[test]
    fn filter_graph_mixes_delayed_audio_tracks() {
        let mut audio = media("audio");
        audio.id = "music-1".to_string();
        let mut music_clip = segment();
        music_clip.media_id = "music-1".to_string();
        music_clip.track_id = "audio-1".to_string();
        music_clip.track_kind = "audio".to_string();
        music_clip.timeline_start = 2.5;
        let mut audio_ids = HashSet::new();
        audio_ids.insert("source-1".to_string());
        audio_ids.insert("music-1".to_string());
        let graph = build_filter_graph(
            &[media("video"), audio],
            &[segment(), music_clip],
            1920, 1080, 30.0, 7.5, &audio_ids, true
        ).expect("filter graph");
        assert!(graph.graph.contains("adelay=2500:all=1"));
        assert!(graph.graph.contains("amix=inputs=2"));
    }

    #[test]
    fn audio_clip_fades_are_applied_to_the_trimmed_audio_before_timeline_delay() {
        let mut audio = media("audio");
        audio.id = "music-1".to_string();
        let mut audio_clip = segment();
        audio_clip.id = "music-clip".to_string();
        audio_clip.media_id = "music-1".to_string();
        audio_clip.track_id = "audio-1".to_string();
        audio_clip.track_kind = "audio".to_string();
        audio_clip.timeline_start = 1.0;
        audio_clip.audio_fade_in_seconds = 0.75;
        audio_clip.audio_fade_out_seconds = 1.25;
        let mut audio_ids = HashSet::new();
        audio_ids.insert("source-1".to_string());
        audio_ids.insert("music-1".to_string());

        let graph = build_filter_graph(
            &[media("video"), audio],
            &[segment(), audio_clip],
            1920, 1080, 30.0, 6.0, &audio_ids, true
        ).expect("audio fade filter graph");

        assert!(graph.graph.contains("afade=t=in:st=0:d=0.750000"));
        assert!(graph.graph.contains("afade=t=out:st=3.750000:d=1.250000"));
        assert!(graph.graph.contains("adelay=1000:all=1"));
    }

    #[test]
    fn hidden_video_tracks_keep_their_audio_but_skip_video_rendering() {
        let mut hidden_video = segment();
        hidden_video.video_enabled = false;
        let mut audio_ids = HashSet::new();
        audio_ids.insert("source-1".to_string());

        let graph = build_filter_graph(
            &[media("video")],
            &[hidden_video],
            1920, 1080, 30.0, 5.0, &audio_ids, true
        ).expect("filter graph");

        assert!(!graph.graph.contains("[0:v:0]"));
        assert!(graph.graph.contains("[0:a:0]"));
        assert!(graph.graph.contains("amix=inputs=1"));
    }

    #[test]
    fn extracted_audio_is_mixed_once_without_rendering_a_second_video_layer() {
        let muted_video = SegmentExport {
            audio_enabled: false,
            ..segment()
        };
        let mut extracted_audio = segment();
        extracted_audio.track_id = "audio-1".to_string();
        extracted_audio.track_kind = "audio".to_string();
        extracted_audio.audio_volume = 42.0;
        let mut audio_ids = HashSet::new();
        audio_ids.insert("source-1".to_string());

        let graph = build_filter_graph(
            &[media("video")],
            &[muted_video, extracted_audio],
            1920, 1080, 30.0, 5.0, &audio_ids, true
        ).expect("filter graph");

        assert_eq!(graph.graph.matches("[0:v:0]").count(), 1);
        assert_eq!(graph.graph.matches("[0:a:0]").count(), 1);
        assert!(graph.graph.contains("amix=inputs=1"));
        assert!(graph.graph.contains("volume=0.4200"));
    }


    #[test]
    fn adds_a_full_frame_fade_through_black_between_adjacent_clips() {
        let mut first = segment();
        first.id = "first".to_string();
        first.source_start = 0.0;
        first.source_end = 5.0;
        first.transition_to_clip_id = Some("second".to_string());
        first.transition_type = Some("dip-black".to_string());
        first.transition_duration_seconds = Some(0.6);

        let mut second = segment();
        second.id = "second".to_string();
        second.source_start = 5.0;
        second.source_end = 10.0;
        second.timeline_start = 5.0;

        let graph = build_filter_graph(
            &[media("video")],
            &[first, second],
            1920,
            1080,
            30.0,
            10.0,
            &HashSet::new(),
            true,
        ).expect("transition filter graph");

        assert!(graph.graph.contains("color=c=black:s=1920x1080"));
        assert!(graph.graph.contains("fade=t=in:st=4.700000:d=0.300000:alpha=1"));
        assert!(graph.graph.contains("fade=t=out:st=5.000000:d=0.300000:alpha=1"));
        assert!(graph.graph.contains("overlay=0:0:format=auto"));
    }


    #[test]
    fn adds_a_cross_dissolve_by_blending_the_incoming_clip_layer() {
        let mut first = segment();
        first.id = "first".to_string();
        first.source_start = 0.0;
        first.source_end = 5.0;
        first.transition_to_clip_id = Some("second".to_string());
        first.transition_type = Some("cross-dissolve".to_string());
        first.transition_duration_seconds = Some(0.6);

        let mut second = segment();
        second.id = "second".to_string();
        second.source_start = 0.0;
        second.source_end = 5.0;
        second.timeline_start = 5.0;

        let mut source = media("video");
        source.duration_seconds = Some(5.0);
        let graph = build_filter_graph(
            &[source],
            &[first, second],
            1920,
            1080,
            30.0,
            10.0,
            &HashSet::new(),
            true,
        ).expect("cross dissolve filter graph");

        assert!(graph.graph.contains("tpad=stop_mode=clone:stop_duration=0.300000"));
        assert!(graph.graph.contains("tpad=start_mode=clone:start_duration=0.300000"));
        assert!(graph.graph.contains("fade=t=in:st=4.700000:d=0.600000:alpha=1"));
        assert!(graph.graph.contains("overlay=0:0:format=auto"));
        // The black canvas is the empty-timeline background, not a dip-to-black transition.
        assert!(!graph.graph.contains("transition-mask"));
        assert!(!graph.graph.contains("fade=t=out"));
    }

    #[test]
    fn same_source_split_dissolve_uses_real_source_handles_not_held_frames() {
        let mut first = segment();
        first.id = "first".to_string();
        first.source_start = 0.0;
        first.source_end = 5.0;
        first.transition_to_clip_id = Some("second".to_string());
        first.transition_type = Some("cross-dissolve".to_string());
        first.transition_duration_seconds = Some(1.2);

        let mut second = segment();
        second.id = "second".to_string();
        second.source_start = 5.0;
        second.source_end = 10.0;
        second.timeline_start = 5.0;

        let mut source = media("video");
        source.duration_seconds = Some(10.0);
        let graph = build_filter_graph(
            &[source],
            &[first, second],
            1920,
            1080,
            30.0,
            10.0,
            &HashSet::new(),
            true,
        ).expect("same-source cross dissolve filter graph");

        // Incoming starts 0.6s early and outgoing runs 0.6s late, both on real footage.
        assert!(graph.graph.contains("trim=start=4.400000:end=10.000000"));
        assert!(graph.graph.contains("trim=start=0.000000:end=5.600000"));
        assert!(!graph.graph.contains("tpad"));
        assert!(graph.graph.contains("fade=t=in:st=4.400000:d=1.200000:alpha=1"));
        assert!(!graph.graph.contains("transition-mask"));
        assert!(!graph.graph.contains("fade=t=out"));
    }

    #[test]
    fn parses_common_frame_rate_values() {
        assert_eq!(parse_frame_rate("30000/1001"), Some(30000.0 / 1001.0));
        assert_eq!(parse_frame_rate("60/1"), Some(60.0));
        assert_eq!(parse_frame_rate("0/0"), None);
    }

    #[test]
    fn rejects_invalid_fps_and_accepts_valid_export_request() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("system clock should be after the Unix epoch")
            .as_nanos();
        let directory = std::env::temp_dir().join(format!(
            "easyvideocut-export-test-{}-{unique}", std::process::id()
        ));
        fs::create_dir_all(&directory).expect("test directory should be created");
        let source_path = directory.join("source.mp4");
        fs::write(&source_path, b"test media placeholder").expect("test source should be created");
        let mut source = media("video");
        source.path = source_path.to_string_lossy().to_string();
        let mut request = ExportRequest {
            media: vec![source],
            clips: vec![segment()],
            captions: Vec::new(),
            caption_styles: Vec::new(),
            output_path: directory.join("output.exe").to_string_lossy().to_string(),
            width: 1920,
            height: 1080,
            fps: Some(500.0),
            format: "mp4".to_string(),
            mode: "video".to_string(),
            audio_format: "mp3".to_string(),
        };
        assert!(validate_request(&request).is_err());
        request.fps = Some(60.0);
        request.output_path = directory.join("output.mp4").to_string_lossy().to_string();
        assert!(validate_request(&request).is_ok());
        fs::remove_dir_all(&directory).expect("test directory should be cleaned up");
    }

    #[test]
    fn saves_and_loads_a_project_file() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("system clock should be after the Unix epoch")
            .as_nanos();
        let directory = std::env::temp_dir().join(format!(
            "easyvideocut-project-test-{}-{unique}", std::process::id()
        ));
        fs::create_dir_all(&directory).expect("test directory should be created");
        let path = directory.join("round-trip.evc");
        let path_string = path.to_string_lossy().to_string();
        let contents = r#"{"format":"easyvideocut-project","version":1}"#;
        save_project_file(&path_string, contents).expect("project should be saved");
        let loaded = load_project_file(&path_string).expect("project should be loaded");
        assert_eq!(loaded, contents);
        fs::remove_dir_all(&directory).expect("test directory should be cleaned up");
    }

    #[test]
    fn refuses_to_save_project_files_over_the_size_limit() {
        let contents = "x".repeat(MAX_PROJECT_FILE_BYTES + 1);
        let result = save_project_file("too-large.evc", &contents);
        assert!(result.unwrap_err().contains("maximum 5 MB"));
    }
}


#[cfg(test)]
mod rotation_filter_tests {
    use super::*;

    fn segment() -> SegmentExport {
        SegmentExport {
            id: "test-clip".to_string(),
            transition_to_clip_id: None,
            transition_type: None,
            transition_duration_seconds: None,
            transition_warmth: None,
            media_id: "source-1".to_string(),
            track_id: "video-1".to_string(),
            track_kind: "video".to_string(),
            track_order: 0,
            video_enabled: true,
            audio_enabled: true,
            audio_volume: 100.0,
            opacity: 1.0,
            keyframes: Vec::new(),
            audio_fade_in_seconds: 0.0,
            audio_fade_out_seconds: 0.0,
            source_start: 0.0,
            source_end: 5.0,
            timeline_start: 0.0,
            fit_mode: CropFitMode::Fill,
            zoom: 1.0,
            rotation_degrees: 0.0,
            mirror_horizontal: false,
            position_x: 50.0,
            position_y: 50.0,
            overlay_scale: 0.35,
            overlay_position_x: 50.0,
            overlay_position_y: 50.0,
            overlay_offset_x: 0.0,
            overlay_offset_y: 0.0,
            crop_mask: None,

            effects: Vec::new(),
        }
    }

    #[test]
    fn appends_all_supported_effect_filters_to_video_clips() {
        let mut value = segment();
        value.effects = vec![
            EffectExport { effect_type: "brightness".to_string(), intensity: 40.0 },
            EffectExport { effect_type: "grayscale".to_string(), intensity: 100.0 },
            EffectExport { effect_type: "warmth".to_string(), intensity: 45.0 },
        ];
        let filter = build_video_filter(&value, 1920, 1080);
        assert!(filter.contains("eq=brightness=0.1400"));
        assert!(filter.contains("hue=s=0.0000"));
        assert!(filter.contains("colorbalance=rs=0.0810"));
    }

    #[test]
    fn crops_a_video_layer_to_a_transparent_viewport_for_lower_tracks() {
        let mut value = segment();
        value.crop_mask = Some(CropMaskExport {
            left: 25.0,
            top: 25.0,
            width: 50.0,
            height: 50.0,
        });

        let filter = build_video_filter(&value, 1920, 1080);
        assert!(filter.contains(
            "format=rgba,crop=960:540:480:270,pad=1920:1080:480:270:color=black@0.0,format=rgba"
        ));
    }

    #[test]
    fn adds_effects_to_transparent_image_overlays() {
        let mut value = segment();
        value.effects = vec![EffectExport { effect_type: "sepia".to_string(), intensity: 65.0 }];
        let filter = build_image_overlay_filter(&value, 1920, 1080);
        assert!(filter.contains("colorchannelmixer=rr="));
        assert!(filter.ends_with("format=rgba"));
    }

    #[test]
    fn accepts_valid_effects_and_rejects_invalid_effects() {
        let good = vec![EffectExport { effect_type: "blur".to_string(), intensity: 35.0 }];
        assert!(validate_clip_effects(&good).is_ok());
        let bad_type = vec![EffectExport { effect_type: "arbitrary".to_string(), intensity: 35.0 }];
        assert!(validate_clip_effects(&bad_type).is_err());
        let bad_intensity = vec![EffectExport { effect_type: "blur".to_string(), intensity: 150.0 }];
        assert!(validate_clip_effects(&bad_intensity).is_err());
        let too_many = (0..=MAX_CLIP_EFFECTS_PER_CLIP)
            .map(|_| EffectExport { effect_type: "blur".to_string(), intensity: 20.0 })
            .collect::<Vec<_>>();
        assert!(validate_clip_effects(&too_many).is_err());
    }

    #[test]
    fn applies_horizontal_mirroring_after_video_transform() {
        let mut value = segment();
        value.mirror_horizontal = true;
        let filter = build_video_filter(&value, 1920, 1080);
        assert!(filter.contains(",hflip,setsar=1"));
    }

    #[test]
    fn applies_clockwise_rotation_before_video_scaling() {
        let mut value = SegmentExport {
            id: "test-clip".to_string(),
            transition_to_clip_id: None,
            transition_type: None,
            transition_duration_seconds: None,
            transition_warmth: None,
            media_id: "source-1".to_string(),
            track_id: "video-1".to_string(),
            track_kind: "video".to_string(),
            track_order: 0,
            video_enabled: true,
            audio_enabled: true,
            audio_volume: 100.0,
            opacity: 1.0,
            keyframes: Vec::new(),
            audio_fade_in_seconds: 0.0,
            audio_fade_out_seconds: 0.0,
            source_start: 0.0,
            source_end: 5.0,
            timeline_start: 0.0,
            fit_mode: CropFitMode::Fit,
            zoom: 1.0,
            rotation_degrees: 90.0,
            mirror_horizontal: false,
            position_x: 50.0,
            position_y: 50.0,
            overlay_scale: 0.35,
            overlay_position_x: 50.0,
            overlay_position_y: 50.0,
            overlay_offset_x: 0.0,
            overlay_offset_y: 0.0,
            crop_mask: None,

            effects: Vec::new(),
        };
        let filter = build_video_filter(&value, 1920, 1080);
        assert!(filter.starts_with("transpose=clock,scale="));
        value.rotation_degrees = 270.0;
        assert!(build_video_filter(&value, 1920, 1080).starts_with("transpose=cclock,scale="));
    }

    #[test]
    fn places_reduced_fit_frames_on_the_canvas_without_stretching() {
        let mut value = SegmentExport {
            id: "test-clip".to_string(),
            transition_to_clip_id: None,
            transition_type: None,
            transition_duration_seconds: None,
            transition_warmth: None,
            media_id: "source-1".to_string(),
            track_id: "video-1".to_string(),
            track_kind: "video".to_string(),
            track_order: 0,
            video_enabled: true,
            audio_enabled: true,
            audio_volume: 100.0,
            opacity: 1.0,
            keyframes: Vec::new(),
            audio_fade_in_seconds: 0.0,
            audio_fade_out_seconds: 0.0,
            source_start: 0.0,
            source_end: 5.0,
            timeline_start: 0.0,
            fit_mode: CropFitMode::Fit,
            zoom: 0.5,
            rotation_degrees: 0.0,
            mirror_horizontal: false,
            position_x: 25.0,
            position_y: 75.0,
            overlay_scale: 0.35,
            overlay_position_x: 50.0,
            overlay_position_y: 50.0,
            overlay_offset_x: 0.0,
            overlay_offset_y: 0.0,
            crop_mask: None,

            effects: Vec::new(),
        };
        let filter = build_video_filter(&value, 1920, 1080);
        assert!(filter.contains("scale=w=960:h=540:force_original_aspect_ratio=decrease"));
        assert!(filter.contains("pad=w='max(iw,3840)':h='max(ih,2160)'"));
        assert!(filter.contains("crop=1920:1080:x=(in_w-out_w)*0.2500:y=(in_h-out_h)*0.7500"));
    }

    #[test]
    fn supports_video_and_image_frame_scales_up_to_1000_percent() {
        let mut value = segment();
        value.fit_mode = CropFitMode::Fill;
        value.zoom = 10.0;
        let video_filter = build_video_filter(&value, 1920, 1080);
        assert!(video_filter.contains("crop=w='trunc(min(iw,ih*1.777778)/10.000000/2)*2'"));
        assert!(video_filter.contains("scale=1920:1080"));
        assert!(!video_filter.contains("scale=w=19200:h=10800"));

        value.overlay_scale = 10.0;
        let image_filter = build_image_overlay_filter(&value, 1920, 1080);
        assert!(image_filter.contains("scale=w=19200:h=10800"));
    }

    #[test]
    fn applies_horizontal_mirroring_to_transparent_image_overlays() {
        let mut value = segment();
        value.mirror_horizontal = true;
        let filter = build_image_overlay_filter(&value, 1920, 1080);
        assert!(filter.ends_with(",hflip,format=rgba"));
    }

    #[test]
    fn applies_rotation_to_transparent_image_overlays() {
        let mut value = SegmentExport {
            id: "test-clip".to_string(),
            transition_to_clip_id: None,
            transition_type: None,
            transition_duration_seconds: None,
            transition_warmth: None,
            media_id: "source-1".to_string(),
            track_id: "overlay-1".to_string(),
            track_kind: "overlay".to_string(),
            track_order: 1,
            video_enabled: true,
            audio_enabled: true,
            audio_volume: 100.0,
            opacity: 1.0,
            keyframes: Vec::new(),
            audio_fade_in_seconds: 0.0,
            audio_fade_out_seconds: 0.0,
            source_start: 0.0,
            source_end: 5.0,
            timeline_start: 0.0,
            fit_mode: CropFitMode::Fit,
            zoom: 1.0,
            rotation_degrees: 180.0,
            mirror_horizontal: false,
            position_x: 50.0,
            position_y: 50.0,
            overlay_scale: 0.25,
            overlay_position_x: 50.0,
            overlay_position_y: 50.0,
            overlay_offset_x: 0.0,
            overlay_offset_y: 0.0,
            crop_mask: None,

            effects: Vec::new(),
        };
        let filter = build_image_overlay_filter(&value, 1920, 1080);
        assert!(filter.starts_with("hflip,vflip,scale="));
        assert!(filter.contains("color=black@0"));
    }
}
#[cfg(test)]
mod xfade_transition_tests {
    use super::*;

    fn test_media() -> MediaInput {
        MediaInput {
            id: "source".to_string(),
            path: "source.mp4".to_string(),
            kind: "video".to_string(),
            duration_seconds: Some(10.0),
        }
    }

    fn test_segment(id: &str, source_start: f64, source_end: f64, timeline_start: f64) -> SegmentExport {
        SegmentExport {
            id: id.to_string(),
            transition_to_clip_id: None,
            transition_type: None,
            transition_duration_seconds: None,
            transition_warmth: None,
            media_id: "source".to_string(),
            track_id: "video-1".to_string(),
            track_kind: "video".to_string(),
            track_order: 0,
            video_enabled: true,
            audio_enabled: true,
            audio_volume: 100.0,
            opacity: 1.0,
            keyframes: Vec::new(),
            audio_fade_in_seconds: 0.0,
            audio_fade_out_seconds: 0.0,
            source_start,
            source_end,
            timeline_start,
            fit_mode: CropFitMode::Fill,
            zoom: 1.0,
            rotation_degrees: 0.0,
            mirror_horizontal: false,
            position_x: 50.0,
            position_y: 50.0,
            overlay_scale: 0.35,
            overlay_position_x: 50.0,
            overlay_position_y: 50.0,
            overlay_offset_x: 0.0,
            overlay_offset_y: 0.0,
            crop_mask: None,

            effects: Vec::new(),
        }
    }

    #[test]
    fn uses_bundled_media_tools_only_when_both_executables_are_present() {
        let root = std::env::temp_dir().join(format!("easyvideocut-media-tools-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let tools = root.join("media-tools");
        fs::create_dir_all(&tools).expect("create media tools folder");
        assert_eq!(bundled_media_tools_dir(&root), None);
        let suffix = if cfg!(windows) { ".exe" } else { "" };
        fs::write(tools.join(format!("ffmpeg{suffix}")), b"ffmpeg").expect("write ffmpeg marker");
        assert_eq!(bundled_media_tools_dir(&root), None);
        fs::write(tools.join(format!("ffprobe{suffix}")), b"ffprobe").expect("write ffprobe marker");
        assert_eq!(bundled_media_tools_dir(&root), Some(tools));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn maps_the_added_presets_to_ffmpeg_xfade_modes() {
        let cases = [
            ("wipe-left", "wipeleft"), ("wipe-right", "wiperight"),
            ("wipe-up", "wipeup"), ("wipe-down", "wipedown"),
            ("slide-left", "slideleft"), ("slide-right", "slideright"),
            ("slide-up", "slideup"), ("slide-down", "slidedown"),
            ("circle-open", "circleopen"), ("zoom-in", "zoomin"),
        ];
        for (preset, ffmpeg_name) in cases {
            assert_eq!(ffmpeg_xfade_transition_name(preset), Some(ffmpeg_name));
        }
        assert_eq!(ffmpeg_xfade_transition_name("light-leak"), Some("smoothleft"));
        assert_eq!(ffmpeg_xfade_transition_name("not-a-transition"), None);
    }

    #[test]
    fn light_leak_overlay_uses_a_lightweight_warm_flare() {
        let default = build_light_leak_overlay_filter(1920, 1080, 30.0, 1.2, 70.0);
        let pale = build_light_leak_overlay_filter(1920, 1080, 30.0, 1.2, 0.0);
        let warm = build_light_leak_overlay_filter(1920, 1080, 30.0, 1.2, 100.0);
        assert!(default.contains("color=c=black@0.0:s=960x1080:r=30.000:d=1.200000"));
        assert!(default.contains("drawbox="));
        assert!(default.contains("gblur=sigma=54.00:steps=2"));
        assert!(default.contains("#ff9753"));
        assert!(default.contains("replace=1"));
        assert!(!default.contains("exp("));
        assert!(!default.contains("pow("));
        assert!(pale.contains("#ffebcc"));
        assert!(warm.contains("#ff731f"));
        assert_ne!(pale, warm);
    }

    #[test]
    fn builds_a_warmth_controlled_light_leak_filtergraph() {
        let mut first = test_segment("first", 0.0, 5.0, 0.0);
        first.transition_to_clip_id = Some("second".to_string());
        first.transition_type = Some("light-leak".to_string());
        first.transition_duration_seconds = Some(1.2);
        first.transition_warmth = Some(70.0);
        let second = test_segment("second", 5.0, 10.0, 5.0);
        let graph = build_filter_graph(
            &[test_media()], &[first, second], 1920, 1080, 30.0, 10.0,
            &HashSet::new(), true,
        ).expect("Light Leak filter graph");
        assert!(graph.graph.contains("xfade=transition=smoothleft:duration=1.200000:offset=4.400000"));
        assert!(graph.graph.contains("color=c=black@0.0:s=960x1080:r=30.000:d=1.200000"));
        assert!(graph.graph.contains("gblur=sigma=54.00:steps=2"));
        assert!(graph.graph.contains("overlay=x='-overlay_w+(main_w+overlay_w)*clip((t-4.400000)/1.200000,0,1)'"));
        assert!(!graph.graph.contains("exp("));
        assert!(!graph.graph.contains("pow("));
    }

    #[test]
    fn builds_a_native_xfade_filtergraph_for_adjacent_clips() {
        let mut first = test_segment("first", 0.0, 5.0, 0.0);
        first.transition_to_clip_id = Some("second".to_string());
        first.transition_type = Some("wipe-left".to_string());
        first.transition_duration_seconds = Some(0.8);
        let second = test_segment("second", 5.0, 10.0, 5.0);
        let graph = build_filter_graph(
            &[test_media()], &[first, second], 1920, 1080, 30.0, 10.0,
            &HashSet::new(), true,
        ).expect("native xfade filter graph");
        assert!(graph.graph.contains("xfade=transition=wipeleft:duration=0.800000:offset=4.600000"));
        assert!(graph.graph.contains("split=2"));
        assert!(graph.graph.contains("xfade-layer"));
    }
}


#[cfg(test)]
mod keyframe_export_tests {
    use super::*;

    fn segment() -> SegmentExport {
        SegmentExport {
            id: "keyframed-clip".to_string(),
            transition_to_clip_id: None,
            transition_type: None,
            transition_duration_seconds: None,
            transition_warmth: None,
            media_id: "source".to_string(),
            track_id: "video-1".to_string(),
            track_kind: "video".to_string(),
            track_order: 0,
            video_enabled: true,
            audio_enabled: true,
            audio_volume: 100.0,
            opacity: 1.0,
            keyframes: Vec::new(),
            audio_fade_in_seconds: 0.0,
            audio_fade_out_seconds: 0.0,
            source_start: 0.0,
            source_end: 8.0,
            timeline_start: 2.0,
            fit_mode: CropFitMode::Fit,
            zoom: 1.0,
            rotation_degrees: 0.0,
            mirror_horizontal: false,
            position_x: 50.0,
            position_y: 50.0,
            crop_mask: None,
            overlay_scale: 0.35,
            overlay_position_x: 50.0,
            overlay_position_y: 50.0,
            overlay_offset_x: 0.0,
            overlay_offset_y: 0.0,
            effects: Vec::new(),
        }
    }

    fn keyframe(property: &str, time: f64, value: f64, interpolation: &str) -> KeyframeExport {
        KeyframeExport {
            property: property.to_string(),
            time,
            value,
            interpolation: interpolation.to_string(),
        }
    }

    #[test]
    fn keyframe_expressions_support_linear_and_eased_interpolation() {
        let mut clip = segment();
        clip.keyframes = vec![
            keyframe("scale", 0.0, 1.0, "ease-in"),
            keyframe("scale", 4.0, 2.0, "linear"),
        ];
        let expression = keyframe_expression(&clip, "scale", 1.0, "t-2").unwrap();
        assert!(expression.contains("pow("));
        assert!(expression.contains("if(lt("));
        assert!(expression.contains("2.000000"));

        clip.keyframes = vec![
            keyframe("positionX", 0.0, 0.0, "linear"),
            keyframe("positionX", 4.0, 100.0, "linear"),
        ];
        let linear = keyframe_expression(&clip, "positionX", 50.0, "t-2").unwrap();
        assert!(linear.contains("(100.000000)"));
    }

    #[test]
    fn video_keyframes_generate_frame_evaluated_transform_and_opacity_filters() {
        let mut clip = segment();
        clip.keyframes = vec![
            keyframe("scale", 0.0, 1.0, "linear"),
            keyframe("scale", 6.0, 1.8, "ease-in-out"),
            keyframe("positionX", 0.0, 50.0, "linear"),
            keyframe("positionX", 6.0, 80.0, "linear"),
            keyframe("rotation", 0.0, 0.0, "linear"),
            keyframe("rotation", 6.0, 45.0, "linear"),
            keyframe("opacity", 0.0, 1.0, "linear"),
            keyframe("opacity", 6.0, 0.4, "linear"),
        ];
        let filter = build_video_filter(&clip, 1920, 1080);
        assert!(filter.contains("pad=w='max(iw,1920)'"));
        assert!(filter.contains("crop=1920:1080:x='(in_w-out_w)*("));
        assert!(filter.contains("eval=frame"));
        assert!(!filter.contains("crop=w='if("));
        assert!(filter.contains("rotate=angle="));
        assert!(filter.contains("geq=a='alpha(X,Y)*("));
    }

    #[test]
    fn image_overlay_keyframes_generate_dynamic_size_rotation_and_opacity() {
        let mut clip = segment();
        clip.keyframes = vec![
            keyframe("scale", 0.0, 0.35, "linear"),
            keyframe("scale", 6.0, 0.8, "linear"),
            keyframe("rotation", 0.0, 0.0, "linear"),
            keyframe("rotation", 6.0, 45.0, "ease-out"),
            keyframe("opacity", 0.0, 1.0, "linear"),
            keyframe("opacity", 6.0, 0.5, "linear"),
        ];
        let filter = build_image_overlay_filter(&clip, 1920, 1080);
        assert!(filter.contains("scale=w='max(2,trunc("));
        assert!(filter.contains("pad=w='max(iw,1920)'"));
        assert!(filter.contains("crop=1920:1080:x='(in_w-out_w)*("));
        assert!(filter.contains("rotate=angle="));
        assert!(filter.contains("geq=a='alpha(X,Y)*("));
    }

    #[test]
    fn audio_volume_keyframes_are_exported_as_per_frame_volume_automation() {
        let mut clip = segment();
        clip.track_kind = "audio".to_string();
        clip.keyframes = vec![
            keyframe("volume", 0.0, 100.0, "linear"),
            keyframe("volume", 8.0, 25.0, "ease-in-out"),
        ];
        let source = MediaInput {
            id: "source".to_string(),
            path: "source.wav".to_string(),
            kind: "audio".to_string(),
            duration_seconds: Some(8.0),
        };
        let mut audio_media_ids = HashSet::new();
        audio_media_ids.insert("source".to_string());
        let graph = build_filter_graph(
            &[source],
            &[clip],
            1920,
            1080,
            30.0,
            10.0,
            &audio_media_ids,
            false,
        ).expect("audio filter graph");
        assert!(graph.graph.contains("volume='("));
        assert!(graph.graph.contains("eval=frame"));
        assert!(graph.graph.contains("100.000000"));
        assert!(graph.graph.contains("25.000000"));
    }
}


#[cfg(test)]
mod media_proxy_tests {
    use super::*;

    #[test]
    fn proxy_filter_supports_only_half_and_quarter_resolution() {
        let half = media_proxy_scale_filter(0.5).expect("half-size proxy filter");
        let quarter = media_proxy_scale_filter(0.25).expect("quarter-size proxy filter");
        assert!(half.contains("iw*0.50"));
        assert!(quarter.contains("iw*0.25"));
        assert!(half.contains("flags=fast_bilinear"));
        assert!(media_proxy_scale_filter(0.75).is_err());
        assert!(media_proxy_scale_filter(0.0).is_err());
    }

    #[test]
    fn proxy_cache_key_changes_when_source_or_resolution_changes() {
        let path = Path::new("C:/sample/source.mp4");
        let base = media_proxy_cache_key(path, 1000, 50, 0.5);
        assert_eq!(base, media_proxy_cache_key(path, 1000, 50, 0.5));
        assert_ne!(base, media_proxy_cache_key(path, 1001, 50, 0.5));
        assert_ne!(base, media_proxy_cache_key(path, 1000, 51, 0.5));
        assert_ne!(base, media_proxy_cache_key(path, 1000, 50, 0.25));
    }
}
