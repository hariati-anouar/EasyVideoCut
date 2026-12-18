use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{BufRead, BufReader, BufWriter, Read, Stdout, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

pub const DEFAULT_MODEL_ID: &str = "base.en";
pub const TRANSCRIPTION_WORKER_ARGUMENT: &str = "--easyvideocut-transcription-worker";
const MODEL_SOURCE_COMMIT: &str = "5359861c739e955e79d9a303bcbc70fb988958b1";
const MODEL_SOURCE_ROOT: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve";

#[derive(Clone, Copy)]
struct ModelSpec {
    id: &'static str,
    label: &'static str,
    description: &'static str,
    filename: &'static str,
    bytes: u64,
    sha256: &'static str,
    english_only: bool,
}

const MODEL_CATALOG: &[ModelSpec] = &[
    ModelSpec {
        id: "tiny.en",
        label: "Tiny · English",
        description: "Smallest and fastest. Useful for quick drafts; less accurate with names.",
        filename: "ggml-tiny.en.bin",
        bytes: 77_704_715,
        sha256: "921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f",
        english_only: true,
    },
    ModelSpec {
        id: "tiny",
        label: "Tiny · Multilingual",
        description: "Fastest multilingual option for short drafts.",
        filename: "ggml-tiny.bin",
        bytes: 77_691_713,
        sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
        english_only: false,
    },
    ModelSpec {
        id: "base.en",
        label: "Base · English",
        description: "Recommended starting point: a good balance of speed and accuracy.",
        filename: "ggml-base.en.bin",
        bytes: 147_964_211,
        sha256: "a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002",
        english_only: true,
    },
    ModelSpec {
        id: "base",
        label: "Base · Multilingual",
        description: "Balanced multilingual model for common languages.",
        filename: "ggml-base.bin",
        bytes: 147_951_465,
        sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
        english_only: false,
    },
    ModelSpec {
        id: "small.en",
        label: "Small · English",
        description: "Better wording and recognition, with a larger download and slower processing.",
        filename: "ggml-small.en.bin",
        bytes: 487_614_201,
        sha256: "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d",
        english_only: true,
    },
    ModelSpec {
        id: "small",
        label: "Small · Multilingual",
        description: "Higher multilingual accuracy; needs more disk space and processing time.",
        filename: "ggml-small.bin",
        bytes: 487_601_967,
        sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
        english_only: false,
    },
];

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub label: String,
    pub description: String,
    pub size_bytes: u64,
    pub english_only: bool,
    pub downloaded: bool,
    pub active: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionModelsInfo {
    pub models: Vec<ModelInfo>,
    pub active_model_id: String,
    pub models_directory: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ModelDownloadProgress {
    model_id: String,
    received_bytes: u64,
    total_bytes: u64,
    done: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TranscriptionProgress {
    stage: String,
    progress: f32,
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionRequest {
    pub media_path: String,
    pub source_start: f64,
    pub duration_seconds: f64,
    pub model_id: String,
    pub language: Option<String>,
}

#[derive(Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionSegment {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkerRequest {
    request: TranscriptionRequest,
    model_path: String,
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum WorkerMessage {
    Progress { stage: String, progress: f32 },
    Complete { segments: Vec<TranscriptionSegment> },
    Error { message: String },
}

type ProgressReporter = Arc<dyn Fn(String, f32) + Send + Sync>;

#[derive(Clone, Default)]
pub struct TranscriptionState {
    download_cancel: Arc<Mutex<Option<Arc<AtomicBool>>>>,
    transcription_cancel: Arc<Mutex<Option<Arc<AtomicBool>>>>,
}

impl TranscriptionState {
    fn begin_job(
        slot: &Mutex<Option<Arc<AtomicBool>>>,
        label: &str,
    ) -> Result<Arc<AtomicBool>, String> {
        let mut active = slot.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if active.is_some() {
            return Err(format!("A {label} is already running."));
        }
        let cancel = Arc::new(AtomicBool::new(false));
        *active = Some(Arc::clone(&cancel));
        Ok(cancel)
    }

    fn finish_job(
        slot: &Mutex<Option<Arc<AtomicBool>>>,
        completed: &Arc<AtomicBool>,
    ) {
        let mut active = slot.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if active.as_ref().is_some_and(|current| Arc::ptr_eq(current, completed)) {
            *active = None;
        }
    }

    pub fn cancel_download(&self) {
        if let Some(flag) = self.download_cancel.lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .as_ref()
        {
            flag.store(true, Ordering::Relaxed);
        }
    }

    pub fn cancel_transcription(&self) {
        if let Some(flag) = self.transcription_cancel.lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .as_ref()
        {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

fn model_by_id(id: &str) -> Result<&'static ModelSpec, String> {
    MODEL_CATALOG
        .iter()
        .find(|model| model.id == id)
        .ok_or_else(|| format!("Unknown transcription model: {id}"))
}

fn models_directory(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app.path().app_data_dir()
        .map_err(|error| format!("Could not locate application data: {error}"))?
        .join("models")
        .join("whisper");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create model folder {}: {error}", directory.display()))?;
    Ok(directory)
}

fn model_path(app: &AppHandle, model: &ModelSpec) -> Result<PathBuf, String> {
    Ok(models_directory(app)?.join(model.filename))
}

fn active_model_path(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app.path().app_data_dir()
        .map_err(|error| format!("Could not locate application data: {error}"))?
        .join("transcription");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create transcription settings folder: {error}"))?;
    Ok(directory.join("active-model.txt"))
}

fn read_active_model_id(app: &AppHandle) -> String {
    active_model_path(app)
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .map(|value| value.trim().to_owned())
        .filter(|id| MODEL_CATALOG.iter().any(|model| model.id == id))
        .unwrap_or_else(|| DEFAULT_MODEL_ID.to_owned())
}

#[tauri::command]
pub fn get_transcription_models(app: AppHandle) -> Result<TranscriptionModelsInfo, String> {
    let directory = models_directory(&app)?;
    let active_model_id = read_active_model_id(&app);
    let models = MODEL_CATALOG.iter().map(|model| ModelInfo {
        id: model.id.to_owned(),
        label: model.label.to_owned(),
        description: model.description.to_owned(),
        size_bytes: model.bytes,
        english_only: model.english_only,
        downloaded: directory.join(model.filename).is_file(),
        active: model.id == active_model_id && directory.join(model.filename).is_file(),
    }).collect();
    Ok(TranscriptionModelsInfo {
        models,
        active_model_id,
        models_directory: directory.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub fn set_active_transcription_model(app: AppHandle, model_id: String) -> Result<(), String> {
    let model = model_by_id(&model_id)?;
    let path = model_path(&app, model)?;
    if !path.is_file() {
        return Err(format!("Download {} before selecting it.", model.label));
    }
    let settings_path = active_model_path(&app)?;
    fs::write(&settings_path, model.id)
        .map_err(|error| format!("Could not save the active model choice: {error}"))
}

#[tauri::command]
pub fn delete_transcription_model(app: AppHandle, model_id: String) -> Result<(), String> {
    let model = model_by_id(&model_id)?;
    let path = model_path(&app, model)?;
    if path.is_file() {
        fs::remove_file(&path)
            .map_err(|error| format!("Could not remove {}: {error}", model.label))?;
    }
    if read_active_model_id(&app) == model_id {
        let replacement = MODEL_CATALOG.iter().find(|candidate| {
            candidate.id != model_id &&
                model_path(&app, candidate).is_ok_and(|candidate_path| candidate_path.is_file())
        });
        let settings_path = active_model_path(&app)?;
        if let Some(replacement) = replacement {
            fs::write(settings_path, replacement.id)
                .map_err(|error| format!("Could not update the active model: {error}"))?;
        } else {
            let _ = fs::remove_file(settings_path);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn download_transcription_model(
    app: AppHandle,
    state: State<'_, TranscriptionState>,
    model_id: String,
) -> Result<(), String> {
    let state = state.inner().clone();
    let cancel = TranscriptionState::begin_job(&state.download_cancel, "model download")?;
    let worker_state = state.clone();
    let worker_app = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let result = download_model(&worker_app, &model_id, &cancel);
        TranscriptionState::finish_job(&worker_state.download_cancel, &cancel);
        result
    }).await.map_err(|error| format!("Model download task failed: {error}"))?;
    result
}

#[tauri::command]
pub fn cancel_transcription_model_download(state: State<'_, TranscriptionState>) {
    state.cancel_download();
}

fn download_model(app: &AppHandle, model_id: &str, cancel: &Arc<AtomicBool>) -> Result<(), String> {
    let model = model_by_id(model_id)?;
    let destination = model_path(app, model)?;
    if destination.is_file() {
        return Ok(());
    }
    let partial = destination.with_extension("bin.part");
    let _ = fs::remove_file(&partial);

    let source = format!("{MODEL_SOURCE_ROOT}/{MODEL_SOURCE_COMMIT}/{}", model.filename);
    let response = ureq::get(&source)
        .call()
        .map_err(|error| format!("Could not download {}: {error}", model.label))?;
    let total = response.header("Content-Length")
        .and_then(|value| value.parse::<u64>().ok())
        .unwrap_or(model.bytes);
    let mut reader = response.into_reader();
    let mut file = File::create(&partial)
        .map_err(|error| format!("Could not create the model download: {error}"))?;
    let mut hasher = Sha256::new();
    let mut received = 0_u64;
    let mut buffer = [0_u8; 128 * 1024];

    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = fs::remove_file(&partial);
            return Err("Model download cancelled.".to_owned());
        }
        let count = reader.read(&mut buffer)
            .map_err(|error| format!("Model download interrupted: {error}"))?;
        if count == 0 { break; }
        file.write_all(&buffer[..count])
            .map_err(|error| format!("Could not write the model file: {error}"))?;
        hasher.update(&buffer[..count]);
        received += count as u64;
        let _ = app.emit("transcription-model-progress", ModelDownloadProgress {
            model_id: model.id.to_owned(),
            received_bytes: received,
            total_bytes: total,
            done: false,
        });
    }
    file.flush().map_err(|error| format!("Could not finish writing the model: {error}"))?;
    drop(file);

    let digest = format!("{:x}", hasher.finalize());
    if digest != model.sha256 {
        let _ = fs::remove_file(&partial);
        return Err(format!(
            "The downloaded {} file failed its SHA-256 integrity check. Please retry.",
            model.label
        ));
    }
    if cancel.load(Ordering::Relaxed) {
        let _ = fs::remove_file(&partial);
        return Err("Model download cancelled.".to_owned());
    }
    fs::rename(&partial, &destination)
        .map_err(|error| format!("Could not install {}: {error}", model.label))?;
    let _ = app.emit("transcription-model-progress", ModelDownloadProgress {
        model_id: model.id.to_owned(),
        received_bytes: received,
        total_bytes: total,
        done: true,
    });
    Ok(())
}

#[tauri::command]
pub async fn transcribe_audio(
    app: AppHandle,
    state: State<'_, TranscriptionState>,
    request: TranscriptionRequest,
) -> Result<Vec<TranscriptionSegment>, String> {
    let model = model_by_id(&request.model_id)?;
    let model_file = model_path(&app, model)?;
    if !model_file.is_file() {
        return Err(format!("Download {} before generating captions.", model.label));
    }
    let model_path_text = model_file.to_str()
        .ok_or_else(|| "The transcription model path is not valid UTF-8.".to_owned())?
        .to_owned();

    let state = state.inner().clone();
    let cancel = TranscriptionState::begin_job(&state.transcription_cancel, "transcription")?;
    let worker_state = state.clone();
    let worker_app = app.clone();
    let payload = WorkerRequest { request, model_path: model_path_text };
    let result = tauri::async_runtime::spawn_blocking(move || {
        let result = run_transcription_worker(&worker_app, payload, &cancel);
        TranscriptionState::finish_job(&worker_state.transcription_cancel, &cancel);
        result
    }).await.map_err(|error| format!("Transcription worker task failed: {error}"))?;
    result
}

#[tauri::command]
pub fn cancel_transcription(state: State<'_, TranscriptionState>) {
    state.cancel_transcription();
}

fn write_worker_message(
    output: &Arc<Mutex<BufWriter<Stdout>>>,
    message: &WorkerMessage,
) -> Result<(), String> {
    let mut writer = output.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    serde_json::to_writer(&mut *writer, message)
        .map_err(|error| format!("Could not encode worker output: {error}"))?;
    writer.write_all(b"\n")
        .map_err(|error| format!("Could not write worker output: {error}"))?;
    writer.flush()
        .map_err(|error| format!("Could not flush worker output: {error}"))
}

pub fn run_worker_cli() -> i32 {
    let output = Arc::new(Mutex::new(BufWriter::new(std::io::stdout())));
    let payload = match serde_json::from_reader::<_, WorkerRequest>(std::io::stdin().lock()) {
        Ok(payload) => payload,
        Err(error) => {
            let _ = write_worker_message(&output, &WorkerMessage::Error {
                message: format!("Invalid transcription request: {error}"),
            });
            return 2;
        }
    };
    let progress_output = Arc::clone(&output);
    let reporter: ProgressReporter = Arc::new(move |stage, progress| {
        let _ = write_worker_message(&progress_output, &WorkerMessage::Progress { stage, progress });
    });
    let cancel = Arc::new(AtomicBool::new(false));
    let result = run_transcription(
        payload.request,
        Path::new(&payload.model_path),
        &cancel,
        reporter,
    );
    let message = match result {
        Ok(segments) => WorkerMessage::Complete { segments },
        Err(message) => WorkerMessage::Error { message },
    };
    if write_worker_message(&output, &message).is_err() {
        return 1;
    }
    0
}

fn apply_worker_output(
    app: &AppHandle,
    line: &str,
    last_stage: &mut String,
    result: &mut Option<Result<Vec<TranscriptionSegment>, String>>,
) {
    let Ok(message) = serde_json::from_str::<WorkerMessage>(line) else {
        return;
    };
    match message {
        WorkerMessage::Progress { stage, progress } => {
            *last_stage = stage.clone();
            let _ = app.emit("transcription-progress", TranscriptionProgress { stage, progress });
        }
        WorkerMessage::Complete { segments } => *result = Some(Ok(segments)),
        WorkerMessage::Error { message } => *result = Some(Err(message)),
    }
}

fn unexpected_worker_exit_message(stage: &str, exit_code: Option<i32>) -> String {
    if cfg!(target_os = "windows") && exit_code == Some(-1_073_741_795) {
        return format!(
            "Whisper worker hit Windows STATUS_ILLEGAL_INSTRUCTION (0xC000001D) during '{stage}'. The native CPU backend may be using instructions this PC does not support. Rebuild with the portable AVX2 baseline and reinstall."
        );
    }
    format!(
        "Whisper worker exited unexpectedly during '{stage}' (exit code: {exit_code:?}). EasyVideoCut stayed open."
    )
}

fn run_transcription_worker(
    app: &AppHandle,
    payload: WorkerRequest,
    cancel: &Arc<AtomicBool>,
) -> Result<Vec<TranscriptionSegment>, String> {
    let executable = std::env::current_exe()
        .map_err(|error| format!("Could not locate EasyVideoCut executable: {error}"))?;
    let mut command = Command::new(executable);
    command
        .arg(TRANSCRIPTION_WORKER_ARGUMENT)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command.spawn()
        .map_err(|error| format!("Could not start isolated Whisper worker: {error}"))?;
    let mut stdin = child.stdin.take()
        .ok_or_else(|| "Could not open transcription worker input.".to_owned())?;
    let send_result = serde_json::to_writer(&mut stdin, &payload)
        .map_err(|error| error.to_string())
        .and_then(|()| stdin.write_all(b"\n").map_err(|error| error.to_string()))
        .and_then(|()| stdin.flush().map_err(|error| error.to_string()));
    drop(stdin);
    if let Err(error) = send_result {
        let _ = child.kill();
        let _ = child.wait();
        return Err(format!("Could not send transcription request to worker: {error}"));
    }

    let stdout = child.stdout.take()
        .ok_or_else(|| "Could not open transcription worker output.".to_owned())?;
    let (sender, receiver) = mpsc::channel::<String>();
    let _reader = std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            match line {
                Ok(line) => {
                    if sender.send(line).is_err() { break; }
                }
                Err(error) => {
                    let encoded = serde_json::to_string(&WorkerMessage::Error {
                        message: format!("Could not read worker output: {error}"),
                    }).unwrap_or_default();
                    let _ = sender.send(encoded);
                    break;
                }
            }
        }
    });

    let mut last_stage = "Starting isolated Whisper process".to_owned();
    let mut final_result: Option<Result<Vec<TranscriptionSegment>, String>> = None;
    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Transcription cancelled.".to_owned());
        }
        match receiver.recv_timeout(Duration::from_millis(150)) {
            Ok(line) => apply_worker_output(app, &line, &mut last_stage, &mut final_result),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if let Some(status) = child.try_wait()
                    .map_err(|error| format!("Could not monitor transcription worker: {error}"))?
                {
                    // Drain any final messages before reporting that the native worker exited.
                    for _ in 0..10 {
                        match receiver.recv_timeout(Duration::from_millis(100)) {
                            Ok(line) => apply_worker_output(app, &line, &mut last_stage, &mut final_result),
                            Err(_) => break,
                        }
                    }
                    while let Ok(line) = receiver.try_recv() {
                        apply_worker_output(app, &line, &mut last_stage, &mut final_result);
                    }
                    if final_result.is_none() {
                        return Err(unexpected_worker_exit_message(&last_stage, status.code()));
                    }
                    break;
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                let status = child.wait()
                    .map_err(|error| format!("Could not finish transcription worker: {error}"))?;
                if final_result.is_none() {
                    return Err(unexpected_worker_exit_message(&last_stage, status.code()));
                }
                break;
            }
        }
        if final_result.is_some() { break; }
    }

    let status = child.wait()
        .map_err(|error| format!("Could not collect transcription worker result: {error}"))?;
    if !status.success() {
        return Err(unexpected_worker_exit_message(&last_stage, status.code()));
    }
    final_result.unwrap_or_else(|| Err(format!(
        "Transcription worker ended without a result during '{last_stage}'."
    )))
}

// C callback used by whisper-rs 0.16. The user-data pointer is an
// Arc-owned AtomicBool that outlives the inference call.
unsafe extern "C" fn abort_when_set(user_data: *mut std::ffi::c_void) -> bool {
    // SAFETY: run_transcription keeps the pointed-to AtomicBool alive while
    // Whisper can invoke this callback.
    unsafe { (*(user_data as *const AtomicBool)).load(Ordering::Relaxed) }
}

fn run_transcription(
    request: TranscriptionRequest,
    model_path: &Path,
    cancel: &Arc<AtomicBool>,
    report_progress: ProgressReporter,
) -> Result<Vec<TranscriptionSegment>, String> {
    if !request.source_start.is_finite() || request.source_start < 0.0 ||
        !request.duration_seconds.is_finite() || request.duration_seconds <= 0.0 ||
        request.duration_seconds > 6.0 * 60.0 * 60.0
    {
        return Err("Choose a valid clip range to transcribe.".to_owned());
    }
    let model = model_by_id(&request.model_id)?;
    if !model_path.is_file() {
        return Err(format!("Download {} before generating captions.", model.label));
    }
    if cancel.load(Ordering::Relaxed) {
        return Err("Transcription cancelled.".to_owned());
    }

    report_progress("Preparing audio".to_owned(), 0.02);
    let media_path = Path::new(&request.media_path);
    if !media_path.is_file() {
        return Err("The selected source file could not be found.".to_owned());
    }
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?.as_nanos();
    let wav_path = std::env::temp_dir().join(format!(
        "easyvideocut-transcription-{}-{stamp}.wav",
        std::process::id()
    ));
    let extract = Command::new("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-ss"])
        .arg(format!("{:.6}", request.source_start))
        .arg("-i")
        .arg(media_path)
        .arg("-t")
        .arg(format!("{:.6}", request.duration_seconds))
        .args(["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav"])
        .arg(&wav_path)
        .output()
        .map_err(|error| format!("Could not start FFmpeg to prepare audio: {error}"))?;
    if !extract.status.success() {
        let _ = fs::remove_file(&wav_path);
        return Err(format!(
            "Could not read audio from this clip: {}",
            String::from_utf8_lossy(&extract.stderr).lines().rev().take(8).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n")
        ));
    }

    let samples = read_wav_samples(&wav_path);
    let _ = fs::remove_file(&wav_path);
    let samples = samples?;
    if samples.is_empty() {
        return Err("No audio samples were found in the selected clip.".to_owned());
    }
    if cancel.load(Ordering::Relaxed) {
        return Err("Transcription cancelled.".to_owned());
    }

    report_progress("Loading transcription model".to_owned(), 0.08);
    let mut context_params = WhisperContextParameters::default();
    // CPU-only inference avoids platform-specific GPU backend issues in the worker.
    context_params.use_gpu(false);
    let context = WhisperContext::new_with_params(
        model_path.to_str().ok_or_else(|| "The model path is not valid UTF-8.".to_owned())?,
        context_params,
    ).map_err(|error| format!("Could not load {}: {error}", model.label))?;
    let mut whisper_state = context.create_state()
        .map_err(|error| format!("Could not initialize Whisper: {error}"))?;

    let language = if model.english_only {
        Some("en")
    } else {
        request.language.as_deref()
            .filter(|value| !value.is_empty() && *value != "auto")
    };
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    let threads = std::thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(2)
        .clamp(1, 4);
    params.set_n_threads(threads as i32);
    params.set_language(language);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    params.set_suppress_blank(true);
    params.set_suppress_nst(true);
    params.set_temperature(0.0);
    params.set_temperature_inc(0.2);
    // whisper-rs 0.16's safe abort callback passes its closure through
    // an incompatible C callback trampoline and can make every inference
    // abort with error -6. Pass the AtomicBool through whisper's user data
    // pointer instead; abort_flag remains alive until state.full() returns.
    let abort_flag = Arc::clone(cancel);
    // SAFETY: the callback reads only this AtomicBool, and abort_flag is
    // kept in scope for the complete state.full() call below.
    unsafe {
        params.set_abort_callback(Some(abort_when_set));
        params.set_abort_callback_user_data(
            Arc::as_ptr(&abort_flag) as *mut std::ffi::c_void,
        );
    }
    let progress_reporter = Arc::clone(&report_progress);
    params.set_progress_callback_safe(move |percent: i32| {
        let progress = 0.1_f32 + (percent.clamp(0, 100) as f32 / 100.0_f32) * 0.88_f32;
        progress_reporter(
            "Transcribing audio".to_owned(),
            progress.clamp(0.1_f32, 0.98_f32),
        );
    });

    if let Err(error) = whisper_state.full(params, &samples) {
        if cancel.load(Ordering::Relaxed) {
            return Err("Transcription cancelled.".to_owned());
        }
        return Err(format!("Whisper transcription failed: {error}"));
    }
    if cancel.load(Ordering::Relaxed) {
        return Err("Transcription cancelled.".to_owned());
    }

    let mut segments = Vec::new();
    for segment in whisper_state.as_iter() {
        // Keep the engine's no-speech threshold conservative so silence does not
        // produce empty or hallucinated subtitle cues.
        if segment.no_speech_probability() >= 0.6 {
            continue;
        }
        let text = segment.to_str_lossy().unwrap_or_default().trim().to_owned();
        let start = (segment.start_timestamp() as f64 / 100.0).clamp(0.0, request.duration_seconds);
        let end = (segment.end_timestamp() as f64 / 100.0).clamp(start, request.duration_seconds);
        if !text.is_empty() && end > start {
            segments.push(TranscriptionSegment { start, end, text });
        }
    }
    segments.sort_by(|left, right| left.start.total_cmp(&right.start));
    apply_detected_silence_gaps(&mut segments, &samples);
    report_progress("Captions generated".to_owned(), 1.0);
    Ok(segments)
}

const AUDIO_SAMPLE_RATE_HZ: usize = 16_000;
const SILENCE_FRAME_SAMPLES: usize = 320;
const SILENCE_HOP_SAMPLES: usize = 160;
const MIN_DETECTED_SILENCE_SECONDS: f64 = 0.18;
const SILENCE_BOUNDARY_SEARCH_SECONDS: f64 = 0.85;

/// Finds genuine low-energy regions in the prepared audio. The threshold is
/// adaptive to the quietest part of the recording but stays within conservative
/// absolute limits so quiet speech is not treated as silence.
fn detect_audio_silence(samples: &[f32]) -> Vec<(f64, f64)> {
    if samples.len() < SILENCE_FRAME_SAMPLES {
        return Vec::new();
    }

    let mut levels = Vec::new();
    let mut frame_starts = Vec::new();
    for start in (0..samples.len()).step_by(SILENCE_HOP_SAMPLES) {
        let end = (start + SILENCE_FRAME_SAMPLES).min(samples.len());
        if end - start < SILENCE_FRAME_SAMPLES / 2 {
            continue;
        }
        let sum_squares = samples[start..end]
            .iter()
            .map(|sample| {
                let value = *sample as f64;
                value * value
            })
            .sum::<f64>();
        levels.push((sum_squares / (end - start) as f64).sqrt() as f32);
        frame_starts.push(start);
    }
    if levels.is_empty() {
        return Vec::new();
    }

    let mut sorted_levels = levels.clone();
    sorted_levels.sort_by(|left, right| left.total_cmp(right));
    let noise_floor_index = ((sorted_levels.len() - 1) * 20) / 100;
    let noise_floor = sorted_levels[noise_floor_index];
    let silence_threshold = (noise_floor * 2.5).clamp(0.003, 0.012);
    let mut silent_frames: Vec<bool> = levels
        .iter()
        .map(|level| *level < silence_threshold)
        .collect();

    // Ignore tiny active spikes inside an otherwise quiet stretch.
    let mut index = 0;
    while index < silent_frames.len() {
        if silent_frames[index] {
            index += 1;
            continue;
        }
        let run_start = index;
        while index < silent_frames.len() && !silent_frames[index] {
            index += 1;
        }
        let run_len = index - run_start;
        if run_len <= 2 && run_start > 0 && index < silent_frames.len()
            && silent_frames[run_start - 1] && silent_frames[index]
        {
            for frame in &mut silent_frames[run_start..index] {
                *frame = true;
            }
        }
    }

    let mut ranges = Vec::new();
    let mut run_start: Option<usize> = None;
    for frame_index in 0..=silent_frames.len() {
        let is_silent = silent_frames.get(frame_index).copied().unwrap_or(false);
        if is_silent {
            if run_start.is_none() {
                run_start = Some(frame_index);
            }
            continue;
        }
        let Some(first_frame) = run_start.take() else {
            continue;
        };
        let last_frame = frame_index - 1;
        let start_sample = frame_starts[first_frame];
        let end_sample = (frame_starts[last_frame] + SILENCE_FRAME_SAMPLES).min(samples.len());
        let start_seconds = start_sample as f64 / AUDIO_SAMPLE_RATE_HZ as f64;
        let end_seconds = end_sample as f64 / AUDIO_SAMPLE_RATE_HZ as f64;
        if end_seconds - start_seconds >= MIN_DETECTED_SILENCE_SECONDS {
            ranges.push((start_seconds, end_seconds));
        }
    }
    ranges
}

/// Moves neighboring Whisper captions away from audio-confirmed silence.
/// No fixed gap is inserted: captions remain untouched where the audio has
/// continuous energy or where no sufficiently long silent region is present.
fn apply_detected_silence_gaps(segments: &mut [TranscriptionSegment], samples: &[f32]) {
    if segments.len() < 2 {
        return;
    }
    let silence_ranges = detect_audio_silence(samples);
    if silence_ranges.is_empty() {
        return;
    }

    for index in 0..segments.len() - 1 {
        let previous_end = segments[index].end;
        let next_start = segments[index + 1].start;
        let boundary = (previous_end + next_start) * 0.5;
        let candidate = silence_ranges
            .iter()
            .filter(|(start, end)| {
                *start <= next_start + SILENCE_BOUNDARY_SEARCH_SECONDS
                    && *end >= previous_end - SILENCE_BOUNDARY_SEARCH_SECONDS
            })
            .min_by(|(left_start, left_end), (right_start, right_end)| {
                let left_distance = ((left_start + left_end) * 0.5 - boundary).abs();
                let right_distance = ((right_start + right_end) * 0.5 - boundary).abs();
                left_distance.total_cmp(&right_distance)
            });

        let Some((silence_start, silence_end)) = candidate else {
            continue;
        };
        let adjusted_previous_end = previous_end.min(*silence_start);
        let adjusted_next_start = next_start.max(*silence_end);
        let previous_has_text_time = adjusted_previous_end >= segments[index].start + 0.05;
        let next_has_text_time = segments[index + 1].end >= adjusted_next_start + 0.05;
        if previous_has_text_time && next_has_text_time {
            segments[index].end = adjusted_previous_end;
            segments[index + 1].start = adjusted_next_start;
        }
    }
}

fn read_wav_samples(path: &Path) -> Result<Vec<f32>, String> {
    let mut reader = hound::WavReader::open(path)
        .map_err(|error| format!("Could not read the prepared audio: {error}"))?;
    let spec = reader.spec();
    if spec.channels != 1 || spec.sample_rate != 16_000 || spec.bits_per_sample != 16 {
        return Err("The prepared audio did not have the expected 16 kHz mono format.".to_owned());
    }
    reader.samples::<i16>()
        .map(|sample| sample
            .map(|value| value as f32 / 32768.0)
            .map_err(|error| format!("Could not decode the prepared audio: {error}")))
        .collect()
}


#[cfg(test)]
mod silence_detection_tests {
    use super::*;

    fn synthetic_audio(duration: f64, voiced_ranges: &[(f64, f64)]) -> Vec<f32> {
        let sample_count = (duration * AUDIO_SAMPLE_RATE_HZ as f64) as usize;
        (0..sample_count)
            .map(|index| {
                let time = index as f64 / AUDIO_SAMPLE_RATE_HZ as f64;
                if voiced_ranges.iter().any(|(start, end)| time >= *start && time < *end) {
                    (0.18 * (std::f64::consts::TAU * 220.0 * time).sin()) as f32
                } else {
                    0.0
                }
            })
            .collect()
    }

    #[test]
    fn detects_audio_silence_between_voiced_regions() {
        let samples = synthetic_audio(2.2, &[(0.1, 0.8), (1.4, 2.1)]);
        let silence = detect_audio_silence(&samples);
        assert!(silence.iter().any(|(start, end)| *start < 0.9 && *end > 1.3));
    }

    #[test]
    fn creates_a_variable_caption_gap_only_where_the_audio_is_silent() {
        let samples = synthetic_audio(2.2, &[(0.1, 0.8), (1.4, 2.1)]);
        let mut segments = vec![
            TranscriptionSegment { start: 0.1, end: 1.0, text: "First sentence.".to_owned() },
            TranscriptionSegment { start: 1.0, end: 2.1, text: "Second sentence.".to_owned() },
        ];

        apply_detected_silence_gaps(&mut segments, &samples);

        assert!(segments[1].start - segments[0].end >= 0.4);
        assert!(segments[0].end < 1.0);
        assert!(segments[1].start > 1.0);
    }

    #[test]
    fn does_not_insert_a_gap_during_continuous_audio() {
        let samples = synthetic_audio(2.2, &[(0.0, 2.2)]);
        let mut segments = vec![
            TranscriptionSegment { start: 0.1, end: 1.0, text: "First phrase".to_owned() },
            TranscriptionSegment { start: 1.0, end: 2.1, text: "second phrase".to_owned() },
        ];

        apply_detected_silence_gaps(&mut segments, &samples);

        assert_eq!(segments[0].end, 1.0);
        assert_eq!(segments[1].start, 1.0);
    }
}
