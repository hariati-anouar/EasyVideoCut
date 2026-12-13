//! Shared Tauri entry point for desktop and mobile targets.
//! Keep platform-specific setup behind small adapters.

mod media;

#[tauri::command]
fn get_runtime_platform() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}


#[tauri::command]
async fn get_media_tools_status() -> Result<media::MediaToolsStatus, String> {
    tauri::async_runtime::spawn_blocking(media::media_tools_status)
        .await
        .map_err(|error| format!("Media tools check failed: {error}"))?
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


#[tauri::command]
async fn save_project_file(path: String, contents: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media::save_project_file(&path, &contents))
        .await
        .map_err(|error| format!("Project save task failed: {error}"))?
}

#[tauri::command]
async fn load_project_file(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || media::load_project_file(&path))
        .await
        .map_err(|error| format!("Project load task failed: {error}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_persisted_scope::init())
        .invoke_handler(tauri::generate_handler![
            get_runtime_platform,
            get_ffmpeg_version,
            get_media_tools_status,
            export_crop_resize,
            save_project_file,
            load_project_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running EasyVideoCut");
}
