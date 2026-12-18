#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    easyvideocut_lib::run_transcription_worker_if_requested();
    easyvideocut_lib::run();
}
