use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropResizeRequest {
    pub input_path: String,
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub segments: Vec<SegmentExport>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentExport {
    pub source_start: f64,
    pub source_end: f64,
    pub fit_mode: CropFitMode,
    pub zoom: f64,
    pub position_x: f64,
    pub position_y: f64,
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

struct FilterGraph {
    graph: String,
    video_label: String,
    audio_label: Option<String>,
}

const MAX_PROJECT_FILE_BYTES: usize = 5 * 1024 * 1024;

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

fn executable_version(name: &str) -> Result<String, String> {
    let output = Command::new(name)
        .arg("-version")
        .output()
        .map_err(|error| format!("{name} was not found. Install FFmpeg and FFprobe and ensure both are available on PATH. Details: {error}"))?;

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
    let output = Command::new("ffmpeg")
        .arg("-version")
        .output()
        .map_err(|error| {
            format!(
                "FFmpeg was not found. Install FFmpeg or bundle its executable with EasyVideoCut. Details: {error}"
            )
        })?;

    if !output.status.success() {
        return Err("FFmpeg was found but could not report its version.".to_string());
    }

    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .next()
        .unwrap_or("FFmpeg version information is unavailable.")
        .to_string())
}

pub fn export_crop_resize(request: CropResizeRequest) -> Result<ExportResult, String> {
    validate_request(&request)?;

    let input = PathBuf::from(&request.input_path)
        .canonicalize()
        .map_err(|error| format!("Could not access the input video: {error}"))?;

    let output = normalized_output_path(&request.output_path)?;
    if input == output {
        return Err("The output file must be different from the source video.".to_string());
    }
    if output.exists() {
        return Err("The output file already exists. Choose a new file name.".to_string());
    }

    let has_audio = input_has_audio(&input)?;
    let filter = build_filter_graph(&request.segments, request.width, request.height, has_audio);

    let mut command = Command::new("ffmpeg");
    command
        .args(["-hide_banner", "-nostdin", "-n", "-i"])
        .arg(&input)
        .arg("-filter_complex")
        .arg(&filter.graph)
        .arg("-map")
        .arg(&filter.video_label);

    if let Some(audio_label) = &filter.audio_label {
        command.arg("-map").arg(audio_label);
    } else {
        command.arg("-an");
    }

    let result = command
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
        ])
        .arg(&output)
        .output()
        .map_err(|error| {
            format!(
                "Could not start FFmpeg. Install FFmpeg or bundle its executable with EasyVideoCut. Details: {error}"
            )
        })?;

    if !result.status.success() {
        let stderr = String::from_utf8_lossy(&result.stderr);
        let detail = stderr.lines().rev().take(25).collect::<Vec<_>>();
        return Err(format!(
            "FFmpeg export failed:\n{}",
            detail.into_iter().rev().collect::<Vec<_>>().join("\n")
        ));
    }

    Ok(ExportResult {
        output_path: output.to_string_lossy().to_string(),
        message: "Video exported successfully.".to_string(),
    })
}

fn validate_request(request: &CropResizeRequest) -> Result<(), String> {
    if request.width < 2 || request.height < 2 || request.width > 8192 || request.height > 8192 {
        return Err("Export dimensions must be between 2 and 8192 pixels.".to_string());
    }
    if request.width % 2 != 0 || request.height % 2 != 0 {
        return Err("Export width and height must be even numbers for MP4 compatibility.".to_string());
    }
    if request.segments.is_empty() || request.segments.len() > 200 {
        return Err("The export must contain between 1 and 200 timeline segments.".to_string());
    }
    for segment in &request.segments {
        if !segment.source_start.is_finite()
            || !segment.source_end.is_finite()
            || segment.source_start < 0.0
            || segment.source_end <= segment.source_start
        {
            return Err("Every timeline segment must have a valid source time range.".to_string());
        }
        if !segment.zoom.is_finite() || !(1.0..=3.0).contains(&segment.zoom) {
            return Err("Crop zoom must be between 1.0 and 3.0.".to_string());
        }
        if !segment.position_x.is_finite()
            || !segment.position_y.is_finite()
            || !(0.0..=100.0).contains(&segment.position_x)
            || !(0.0..=100.0).contains(&segment.position_y)
        {
            return Err("Crop positions must be between 0 and 100.".to_string());
        }
    }

    if !Path::new(&request.input_path).is_file() {
        return Err("The selected input video does not exist or is not a file.".to_string());
    }

    let output = Path::new(&request.output_path);
    let extension = output
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default();

    if !extension.eq_ignore_ascii_case("mp4") {
        return Err("The output file must use the .mp4 extension.".to_string());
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
    let output = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=index",
            "-of",
            "csv=p=0",
        ])
        .arg(input)
        .output()
        .map_err(|error| {
            format!(
                "FFprobe was not found. Install the full FFmpeg package (including ffprobe). Details: {error}"
            )
        })?;

    if !output.status.success() {
        return Err("FFprobe could not inspect the selected video.".to_string());
    }

    Ok(!String::from_utf8_lossy(&output.stdout).trim().is_empty())
}

fn build_filter_graph(
    segments: &[SegmentExport],
    width: u32,
    height: u32,
    has_audio: bool,
) -> FilterGraph {
    let mut filters = Vec::new();

    for (index, segment) in segments.iter().enumerate() {
        let crop_filter = build_video_filter(segment, width, height);
        filters.push(format!(
            "[0:v:0]trim=start={:.6}:end={:.6},setpts=PTS-STARTPTS,{}[v{index}]",
            segment.source_start, segment.source_end, crop_filter
        ));

        if has_audio {
            filters.push(format!(
                "[0:a:0]atrim=start={:.6}:end={:.6},asetpts=PTS-STARTPTS[a{index}]",
                segment.source_start, segment.source_end
            ));
        }
    }

    if segments.len() == 1 {
        return FilterGraph {
            graph: filters.join(";"),
            video_label: "[v0]".to_string(),
            audio_label: has_audio.then(|| "[a0]".to_string()),
        };
    }

    let mut concat_inputs = String::new();
    for index in 0..segments.len() {
        concat_inputs.push_str(&format!("[v{index}]"));
        if has_audio {
            concat_inputs.push_str(&format!("[a{index}]"));
        }
    }

    if has_audio {
        filters.push(format!(
            "{concat_inputs}concat=n={}:v=1:a=1[vout][aout]",
            segments.len()
        ));
        FilterGraph {
            graph: filters.join(";"),
            video_label: "[vout]".to_string(),
            audio_label: Some("[aout]".to_string()),
        }
    } else {
        filters.push(format!(
            "{concat_inputs}concat=n={}:v=1:a=0[vout]",
            segments.len()
        ));
        FilterGraph {
            graph: filters.join(";"),
            video_label: "[vout]".to_string(),
            audio_label: None,
        }
    }
}

fn build_video_filter(segment: &SegmentExport, width: u32, height: u32) -> String {
    let scaled_width = even_scaled_dimension(width, segment.zoom);
    let scaled_height = even_scaled_dimension(height, segment.zoom);
    let aspect_rule = match segment.fit_mode {
        CropFitMode::Fit => "decrease",
        CropFitMode::Fill => "increase",
    };

    let mut filters = vec![format!(
        "scale=w={scaled_width}:h={scaled_height}:force_original_aspect_ratio={aspect_rule}"
    )];

    if matches!(segment.fit_mode, CropFitMode::Fit) {
        filters.push(format!(
            "pad={scaled_width}:{scaled_height}:(ow-iw)/2:(oh-ih)/2:color=black"
        ));
    }

    filters.push(format!(
        "crop={width}:{height}:(in_w-out_w)*{:.4}:(in_h-out_h)*{:.4}",
        segment.position_x / 100.0,
        segment.position_y / 100.0
    ));
    filters.push("setsar=1".to_string());

    filters.join(",")
}

fn even_scaled_dimension(value: u32, zoom: f64) -> u32 {
    let scaled = (f64::from(value) * zoom).ceil() as u32;
    (scaled.saturating_add(1)) & !1
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segment() -> SegmentExport {
        SegmentExport {
            source_start: 0.0,
            source_end: 5.0,
            fit_mode: CropFitMode::Fill,
            zoom: 1.0,
            position_x: 50.0,
            position_y: 50.0,
        }
    }

    fn request() -> CropResizeRequest {
        CropResizeRequest {
            input_path: "input.mp4".to_string(),
            output_path: "output.mp4".to_string(),
            width: 1080,
            height: 1920,
            segments: vec![segment()],
        }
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
    fn fill_filter_scales_up_and_crops_to_requested_size() {
        let filter = build_video_filter(&segment(), 1080, 1920);
        assert!(filter.contains("force_original_aspect_ratio=increase"));
        assert!(filter.contains("crop=1080:1920"));
        assert!(filter.ends_with("setsar=1"));
    }

    #[test]
    fn fit_filter_adds_padding_before_crop() {
        let mut value = segment();
        value.fit_mode = CropFitMode::Fit;
        let filter = build_video_filter(&value, 1080, 1920);
        assert!(filter.contains("force_original_aspect_ratio=decrease"));
        assert!(filter.contains("pad=1080:1920"));
    }

    #[test]
    fn zoom_expands_the_crop_canvas() {
        let mut value = segment();
        value.zoom = 1.5;
        let filter = build_video_filter(&value, 1080, 1920);
        assert!(filter.contains("scale=w=1620:h=2880"));
    }

    #[test]
    fn concatenates_multiple_video_segments_and_audio() {
        let mut second = segment();
        second.source_start = 8.0;
        second.source_end = 12.0;

        let graph = build_filter_graph(&[segment(), second], 1920, 1080, true);
        assert!(graph.graph.contains("concat=n=2:v=1:a=1[vout][aout]"));
        assert!(graph.graph.contains("[0:a:0]atrim=start=8.000000:end=12.000000"));
        assert_eq!(graph.video_label, "[vout]");
        assert_eq!(graph.audio_label.as_deref(), Some("[aout]"));
    }

    #[test]
    fn concatenates_video_only_segments_when_source_has_no_audio() {
        let graph = build_filter_graph(&[segment(), segment()], 1920, 1080, false);
        assert!(graph.graph.contains("concat=n=2:v=1:a=0[vout]"));
        assert_eq!(graph.audio_label, None);
    }

    #[test]
    fn rejects_empty_or_reversed_source_ranges() {
        let mut value = request();
        value.segments[0].source_start = 5.0;
        value.segments[0].source_end = 5.0;
        assert!(validate_request(&value).is_err());

        value.segments[0].source_start = 6.0;
        value.segments[0].source_end = 5.0;
        assert!(validate_request(&value).is_err());
    }

    #[test]
    fn rejects_crop_positions_outside_the_frame() {
        let mut value = request();
        value.segments[0].position_x = 101.0;
        assert!(validate_request(&value).is_err());

        value.segments[0].position_x = 50.0;
        value.segments[0].position_y = -1.0;
        assert!(validate_request(&value).is_err());
    }

    #[test]
    fn rejects_odd_output_dimensions() {
        let mut value = request();
        value.width = 1081;
        assert!(validate_request(&value).is_err());
    }
    #[test]
    fn saves_and_loads_a_project_file() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("system clock should be after the Unix epoch")
            .as_nanos();
        let directory = std::env::temp_dir().join(format!(
            "easyvideocut-project-test-{}-{unique}",
            std::process::id()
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
