//! Shared Tauri entry point for desktop and mobile targets.
//! Keep platform-specific setup behind small adapters.

use tauri::{path::BaseDirectory, Emitter, Manager};

mod media;

#[cfg(any(target_os = "windows", target_os = "macos", target_os = "linux"))]
mod transcription;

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
async fn generate_media_proxy(
    app: tauri::AppHandle,
    path: String,
    scale: f64,
) -> Result<String, String> {
    let cache_directory = app.path().app_cache_dir()
        .map_err(|error| format!("Could not locate the application cache folder: {error}"))?;
    let proxy_path = tauri::async_runtime::spawn_blocking(move || {
        media::generate_media_proxy(&path, scale, &cache_directory)
    })
    .await
    .map_err(|error| format!("Media proxy task failed: {error}"))??;
    app.asset_protocol_scope()
        .allow_file(&proxy_path)
        .map_err(|error| format!("Could not allow the cached preview file: {error}"))?;
    Ok(proxy_path.to_string_lossy().to_string())
}

#[tauri::command]
async fn generate_video_thumbnails(
    app: tauri::AppHandle,
    path: String,
    duration_seconds: f64,
) -> Result<Vec<String>, String> {
    let cache_directory = app.path().app_cache_dir()
        .map_err(|error| format!("Could not locate the application cache folder: {error}"))?;
    let thumbnails = tauri::async_runtime::spawn_blocking(move || {
        media::generate_video_thumbnails(&path, duration_seconds, &cache_directory)
    })
    .await
    .map_err(|error| format!("Video thumbnail task failed: {error}"))??;

    let mut urls = Vec::with_capacity(thumbnails.len());
    for thumbnail in thumbnails {
        app.asset_protocol_scope()
            .allow_file(&thumbnail)
            .map_err(|error| format!("Could not allow the cached video thumbnail: {error}"))?;
        urls.push(thumbnail.to_string_lossy().to_string());
    }
    Ok(urls)
}

#[tauri::command]
async fn get_audio_waveform(path: String, bars: usize) -> Result<media::AudioWaveformData, String> {
    tauri::async_runtime::spawn_blocking(move || media::audio_waveform(&path, bars))
        .await
        .map_err(|error| format!("Audio waveform task failed: {error}"))?
}

#[tauri::command]
async fn export_timeline(
    app: tauri::AppHandle,
    request: media::ExportRequest,
) -> Result<media::ExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        media::export_timeline(request, |progress| {
            let _ = app.emit("export-progress", progress);
        })
    })
    .await
    .map_err(|error| format!("Media export task failed: {error}"))?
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

#[tauri::command]
fn check_media_paths(paths: Vec<String>) -> Vec<bool> {
    media::check_media_paths(&paths)
}

#[tauri::command]
async fn find_media_files_in_directory(
    directory: String,
    file_names: Vec<String>,
) -> Result<Vec<Option<String>>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        media::find_media_files_in_directory(&directory, &file_names)
    })
    .await
    .map_err(|error| format!("Media folder scan task failed: {error}"))?
}

#[tauri::command]
async fn save_subtitle_file(path: String, contents: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media::save_subtitle_file(&path, &contents))
        .await
        .map_err(|error| format!("Subtitle save task failed: {error}"))?
}

#[tauri::command]
async fn load_subtitle_file(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || media::load_subtitle_file(&path))
        .await
        .map_err(|error| format!("Subtitle load task failed: {error}"))?
}

#[tauri::command]
fn exit_application(app: tauri::AppHandle) {
    app.exit(0);
}

#[cfg(any(target_os = "windows", target_os = "macos", target_os = "linux"))]
pub fn run_transcription_worker_if_requested() {
    if std::env::args_os().nth(1).is_some_and(|argument| {
        argument == std::ffi::OsStr::new(transcription::TRANSCRIPTION_WORKER_ARGUMENT)
    }) {
        std::process::exit(transcription::run_worker_cli());
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub fn run_transcription_worker_if_requested() {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_persisted_scope::init())
        .setup(|app| {
            // Prefer app-managed copies without changing the user's system PATH.
            if let Ok(resource_dir) = app.path().resolve(".", BaseDirectory::Resource) {
                if let Some(tools_directory) = media::bundled_media_tools_dir(&resource_dir) {
                    let mut paths = vec![tools_directory];
                    if let Some(existing_path) = std::env::var_os("PATH") {
                        paths.extend(std::env::split_paths(&existing_path));
                    }
                    if let Ok(prepared_path) = std::env::join_paths(paths) {
                        std::env::set_var("PATH", prepared_path);
                    }
                }
            }
            Ok(())
        });

    #[cfg(any(target_os = "windows", target_os = "macos", target_os = "linux"))]
    let builder = builder
        .manage(transcription::TranscriptionState::default())
        .invoke_handler(tauri::generate_handler![
            get_runtime_platform,
            get_ffmpeg_version,
            get_audio_waveform,
            get_media_tools_status,
            generate_media_proxy,
            generate_video_thumbnails,
            export_timeline,
            save_project_file,
            load_project_file,
            check_media_paths,
            find_media_files_in_directory,
            save_subtitle_file,
            load_subtitle_file,
            exit_application,
            transcription::get_transcription_models,
            transcription::set_active_transcription_model,
            transcription::delete_transcription_model,
            transcription::download_transcription_model,
            transcription::cancel_transcription_model_download,
            transcription::transcribe_audio,
            transcription::cancel_transcription
        ]);

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        get_runtime_platform,
        get_ffmpeg_version,
        get_audio_waveform,
        get_media_tools_status,
        generate_media_proxy,
        generate_video_thumbnails,
        export_timeline,
        save_project_file,
        load_project_file,
        check_media_paths,
        find_media_files_in_directory,
        save_subtitle_file,
        load_subtitle_file,
        exit_application
    ]);

    builder
        .run(tauri::generate_context!())
        .expect("error while running EasyVideoCut");
}
