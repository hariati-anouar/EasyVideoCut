//! Shared Tauri entry point for desktop and mobile targets.
//! Keep platform-specific setup behind small adapters.

mod media;

#[tauri::command]
fn get_runtime_platform() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}

#[tauri::command]
async fn get_ffmpeg_version() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(media::ffmpeg_version)
        .await
        .map_err(|error| format!("FFmpeg version task failed: {error}"))?
}

#[tauri::command]
async fn export_crop_resize(
    request: media::CropResizeRequest,
) -> Result<media::ExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || media::export_crop_resize(request))
        .await
        .map_err(|error| format!("Video export task failed: {error}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_runtime_platform,
            get_ffmpeg_version,
            export_crop_resize
        ])
        .run(tauri::generate_context!())
        .expect("error while running EasyVideoCut");
}
