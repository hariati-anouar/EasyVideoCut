//! Shared Tauri entry point for desktop and mobile targets.
//! Keep platform-specific setup behind small adapters.

#[tauri::command]
fn get_runtime_platform() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_runtime_platform])
        .run(tauri::generate_context!())
        .expect("error while running EasyVideoCut");
}
