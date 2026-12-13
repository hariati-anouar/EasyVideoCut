use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropResizeRequest {
    pub input_path: String,
    pub output_path: String,
    pub source_start: f64,
    pub source_end: f64,
    pub width: u32,
    pub height: u32,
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

    let version = String::from_utf8_lossy(&output.stdout)
        .lines()
        .next()
        .unwrap_or("FFmpeg version information is unavailable.")
        .to_string();

    Ok(version)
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

    let filter = build_video_filter(&request);
    let result = Command::new("ffmpeg")
        .args(["-hide_banner", "-nostdin", "-n", "-i"])
        .arg(&input)
        .arg("-ss")
        .arg(format!("{:.6}", request.source_start))
        .arg("-t")
        .arg(format!("{:.6}", request.source_end - request.source_start))
        .args(["-map", "0:v:0", "-map", "0:a?", "-vf", filter.as_str()])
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
    if !request.source_start.is_finite()
        || !request.source_end.is_finite()
        || request.source_start < 0.0
        || request.source_end <= request.source_start
    {
        return Err("The selected clip must have a valid source time range.".to_string());
    }
    if !request.zoom.is_finite() || !(1.0..=3.0).contains(&request.zoom) {
        return Err("Crop zoom must be between 1.0 and 3.0.".to_string());
    }
    if !request.position_x.is_finite()
        || !request.position_y.is_finite()
        || !(0.0..=100.0).contains(&request.position_x)
        || !(0.0..=100.0).contains(&request.position_y)
    {
        return Err("Crop positions must be between 0 and 100.".to_string());
    }

    let input = Path::new(&request.input_path);
    if !input.is_file() {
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

fn build_video_filter(request: &CropResizeRequest) -> String {
    let scaled_width = even_scaled_dimension(request.width, request.zoom);
    let scaled_height = even_scaled_dimension(request.height, request.zoom);
    let aspect_rule = match request.fit_mode {
        CropFitMode::Fit => "decrease",
        CropFitMode::Fill => "increase",
    };

    let mut filters = vec![format!(
        "scale=w={scaled_width}:h={scaled_height}:force_original_aspect_ratio={aspect_rule}"
    )];

    if matches!(request.fit_mode, CropFitMode::Fit) {
        filters.push(format!(
            "pad={scaled_width}:{scaled_height}:(ow-iw)/2:(oh-ih)/2:color=black"
        ));
    }

    filters.push(format!(
        "crop={}:{}:(in_w-out_w)*{:.4}:(in_h-out_h)*{:.4}",
        request.width,
        request.height,
        request.position_x / 100.0,
        request.position_y / 100.0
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

    fn request() -> CropResizeRequest {
        CropResizeRequest {
            input_path: "input.mp4".to_string(),
            output_path: "output.mp4".to_string(),
            source_start: 0.0,
            source_end: 5.0,
            width: 1080,
            height: 1920,
            fit_mode: CropFitMode::Fill,
            zoom: 1.0,
            position_x: 50.0,
            position_y: 50.0,
        }
    }

    #[test]
    fn fill_filter_scales_up_and_crops_to_requested_size() {
        let filter = build_video_filter(&request());
        assert!(filter.contains("force_original_aspect_ratio=increase"));
        assert!(filter.contains("crop=1080:1920"));
        assert!(filter.ends_with("setsar=1"));
    }

    #[test]
    fn fit_filter_adds_padding_before_crop() {
        let mut value = request();
        value.fit_mode = CropFitMode::Fit;
        let filter = build_video_filter(&value);
        assert!(filter.contains("force_original_aspect_ratio=decrease"));
        assert!(filter.contains("pad=1080:1920"));
    }

    #[test]
    fn zoom_expands_the_crop_canvas() {
        let mut value = request();
        value.zoom = 1.5;
        let filter = build_video_filter(&value);
        assert!(filter.contains("scale=w=1620:h=2880"));
    }


    #[test]
    fn rejects_empty_or_reversed_source_ranges() {
        let mut value = request();
        value.source_start = 5.0;
        value.source_end = 5.0;
        assert!(validate_request(&value).is_err());

        value.source_start = 6.0;
        value.source_end = 5.0;
        assert!(validate_request(&value).is_err());
    }

    #[test]
    fn rejects_crop_positions_outside_the_frame() {
        let mut value = request();
        value.position_x = 101.0;
        assert!(validate_request(&value).is_err());

        value.position_x = 50.0;
        value.position_y = -1.0;
        assert!(validate_request(&value).is_err());
    }

    #[test]
    fn rejects_odd_output_dimensions() {
        let mut value = request();
        value.width = 1081;
        assert!(validate_request(&value).is_err());
    }
}
