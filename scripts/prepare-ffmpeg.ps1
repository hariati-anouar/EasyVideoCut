$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$releaseVersion = "9.1"
$archiveUrls = @(
    # Official release asset for the exact pinned FFmpeg version.
    "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
    # Secondary mirror in case GitHub Releases is temporarily unavailable.
    "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip"
)
$expectedSha256 = "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd"
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$targetDirectory = Join-Path $repositoryRoot "src-tauri\resources\media-tools"
$ffmpegTarget = Join-Path $targetDirectory "ffmpeg.exe"
$ffprobeTarget = Join-Path $targetDirectory "ffprobe.exe"

function Test-FfmpegEncoders([string]$FfmpegPath) {
    $encoderOutput = & $FfmpegPath -hide_banner -encoders 2>&1
    if ($LASTEXITCODE -ne 0) { throw "FFmpeg could not list its encoders." }
    $encoderText = $encoderOutput -join [Environment]::NewLine
    foreach ($encoder in @("libx264", "libvpx-vp9", "ffv1", "prores_ks", "libmp3lame", "libopus")) {
        if ($encoderText -notmatch ("(?m)\b" + [regex]::Escape($encoder) + "\b")) {
            throw "The FFmpeg package is missing required encoder '$encoder'."
        }
    }
}

# Do not download the archive twice when the workflow calls this before tauri:build.
if ((Test-Path $ffmpegTarget) -and (Test-Path $ffprobeTarget)) {
    $existingVersion = (& $ffmpegTarget -hide_banner -version 2>&1 | Out-String)
    $ffmpegExitCode = $LASTEXITCODE
    $existingProbeVersion = (& $ffprobeTarget -hide_banner -version 2>&1 | Out-String)
    $ffprobeExitCode = $LASTEXITCODE
    if (($ffmpegExitCode -eq 0) -and ($ffprobeExitCode -eq 0) -and
        ($existingVersion -match ("ffmpeg version " + [regex]::Escape($releaseVersion))) -and
        ($existingProbeVersion -match ("ffprobe version " + [regex]::Escape($releaseVersion)))) {
        Test-FfmpegEncoders $ffmpegTarget
        Write-Host "FFmpeg $releaseVersion and FFprobe are already staged."
        exit 0
    }
}

$tempDirectory = Join-Path ([System.IO.Path]::GetTempPath()) ("easyvideocut-ffmpeg-" + [guid]::NewGuid().ToString("N"))
$archivePath = Join-Path $tempDirectory "ffmpeg-release-essentials.zip"
$extractDirectory = Join-Path $tempDirectory "extracted"

try {
    New-Item -ItemType Directory -Path $tempDirectory -Force | Out-Null
    New-Item -ItemType Directory -Path $extractDirectory -Force | Out-Null
    # Try the version-pinned GitHub release first, then the secondary Gyan mirror.
    # Each source gets three attempts so transient 5xx/network errors do not fail the build.
    $downloaded = $false
    $downloadErrors = @()
    foreach ($sourceUrl in $archiveUrls) {
        for ($attempt = 1; $attempt -le 3; $attempt++) {
            try {
                if (Test-Path $archivePath) {
                    Remove-Item -LiteralPath $archivePath -Force
                }
                Write-Host "Downloading FFmpeg $releaseVersion Essentials (attempt $attempt/3)..."
                Invoke-WebRequest -Uri $sourceUrl -OutFile $archivePath -UseBasicParsing -TimeoutSec 180
                $downloaded = $true
                break
            } catch {
                if (Test-Path $archivePath) {
                    Remove-Item -LiteralPath $archivePath -Force
                }
                $downloadErrors += "$sourceUrl (attempt $attempt/3): $($_.Exception.Message)"
                if ($attempt -lt 3) {
                    $delaySeconds = 5 * $attempt
                    Write-Warning "FFmpeg download failed. Retrying in $delaySeconds seconds. $($_.Exception.Message)"
                    Start-Sleep -Seconds $delaySeconds
                }
            }
        }
        if ($downloaded) { break }
        Write-Warning "This FFmpeg source is unavailable. Trying the next verified source."
    }

    if (-not $downloaded) {
        throw ("Could not download FFmpeg $releaseVersion from any verified source:" + [Environment]::NewLine + ($downloadErrors -join [Environment]::NewLine))
    }

    $actualSha256 = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualSha256 -ne $expectedSha256) {
        throw "FFmpeg archive SHA-256 mismatch. Expected $expectedSha256 but received $actualSha256."
    }

    Write-Host "Checksum verified. Extracting FFmpeg and FFprobe..."
    Expand-Archive -LiteralPath $archivePath -DestinationPath $extractDirectory -Force
    $ffmpegFile = Get-ChildItem -Path $extractDirectory -Filter "ffmpeg.exe" -File -Recurse | Select-Object -First 1
    $ffprobeFile = Get-ChildItem -Path $extractDirectory -Filter "ffprobe.exe" -File -Recurse | Select-Object -First 1
    if (-not $ffmpegFile -or -not $ffprobeFile) {
        throw "The archive did not contain both ffmpeg.exe and ffprobe.exe."
    }

    $versionOutput = (& $ffmpegFile.FullName -hide_banner -version 2>&1 | Out-String)
    if (($LASTEXITCODE -ne 0) -or ($versionOutput -notmatch ("ffmpeg version " + [regex]::Escape($releaseVersion)))) {
        throw "The downloaded FFmpeg executable is not version $releaseVersion."
    }
    $probeVersion = (& $ffprobeFile.FullName -hide_banner -version 2>&1 | Out-String)
    if (($LASTEXITCODE -ne 0) -or ($probeVersion -notmatch ("ffprobe version " + [regex]::Escape($releaseVersion)))) {
        throw "The downloaded FFprobe executable is not version $releaseVersion."
    }
    Test-FfmpegEncoders $ffmpegFile.FullName

    New-Item -ItemType Directory -Path $targetDirectory -Force | Out-Null
    $vendorNoticeDirectory = Join-Path $targetDirectory "vendor-notices"
    if (Test-Path $vendorNoticeDirectory) {
        Remove-Item -LiteralPath $vendorNoticeDirectory -Recurse -Force
    }
    Copy-Item -LiteralPath $ffmpegFile.FullName -Destination $ffmpegTarget -Force
    Copy-Item -LiteralPath $ffprobeFile.FullName -Destination $ffprobeTarget -Force

    # Preserve upstream build and third-party text notices shipped in the Gyan archive.
    $packageRoot = Split-Path -Parent (Split-Path -Parent $ffmpegFile.FullName)
    $textNotices = Get-ChildItem -Path $packageRoot -Recurse -File |
        Where-Object { (($_.Extension -ieq ".txt") -or ($_.Name -match "^(LICENSE|COPYING)")) -and ($_.Length -le 2MB) }
    foreach ($notice in $textNotices) {
        $relativePath = $notice.FullName.Substring($packageRoot.Length).TrimStart([char[]]@("\", "/"))
        $destination = Join-Path $vendorNoticeDirectory $relativePath
        New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
        Copy-Item -LiteralPath $notice.FullName -Destination $destination -Force
    }

    # Include FFmpeg's license texts for the pinned upstream source revision.
    New-Item -ItemType Directory -Path $vendorNoticeDirectory -Force | Out-Null
    $licenseBase = "https://raw.githubusercontent.com/FFmpeg/FFmpeg/74e4393595"
    foreach ($licenseName in @("COPYING.GPLv3", "COPYING.GPLv2", "COPYING.LGPLv2.1", "LICENSE.md")) {
        try {
            Invoke-WebRequest -Uri "$licenseBase/$licenseName" -OutFile (Join-Path $vendorNoticeDirectory $licenseName) -UseBasicParsing
        } catch {
            if ($licenseName -eq "COPYING.GPLv3") { throw "Could not retrieve FFmpeg's GPLv3 license: $_" }
            Write-Warning "Optional license file $licenseName could not be downloaded."
        }
    }

    Write-Host "Prepared FFmpeg $releaseVersion and FFprobe."
    Write-Host "Verified SHA-256: $actualSha256"
} finally {
    if (Test-Path $tempDirectory) {
        Remove-Item -LiteralPath $tempDirectory -Recurse -Force
    }
}
