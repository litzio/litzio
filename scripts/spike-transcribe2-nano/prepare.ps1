param(
    [Parameter(Mandatory)] [string] $Assets,
    [switch] $Gpu
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$Assets = (New-Item -ItemType Directory -Force -Path $Assets).FullName
$downloads = [ordered]@{
    'cpu.zip' = 'https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.57/crispasr-windows-x86_64-cpu.zip'
    'cuda.zip' = 'https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.57/crispasr-windows-x86_64-cuda13.zip'
    'vulkan.zip' = 'https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.57/crispasr-windows-x86_64-vulkan.zip'
    'whisper.zip' = 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.6/whisper-bin-x64.zip'
    'nano-q4_k.gguf' = 'https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF/resolve/9a191d6b52e9f34aeb69411cb801c0ec4931f857/cohere-transcribe-2-nano-q4_k.gguf'
    'nano-q8_0.gguf' = 'https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF/resolve/9a191d6b52e9f34aeb69411cb801c0ec4931f857/cohere-transcribe-2-nano-q8_0.gguf'
    'turbo.bin' = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/98aa99a0a9db05ae2342309f5096248665f7cba3/ggml-large-v3-turbo-q5_0.bin'
    'vad.bin' = 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin'
    'ami.zip' = 'https://huggingface.co/datasets/FluidInference/ami-corpus-mirror/resolve/722d8891643e1e4dc62cfd0d198fa05a1646c3cc/annotations/ami_public_manual_1.6.2.zip'
    'ami-mirror.wav' = 'https://huggingface.co/datasets/FluidInference/ami-corpus-mirror/resolve/722d8891643e1e4dc62cfd0d198fa05a1646c3cc/sdm/ES2004a.Mix-Headset.wav'
    'ami-mirror-long.wav' = 'https://huggingface.co/datasets/FluidInference/ami-corpus-mirror/resolve/722d8891643e1e4dc62cfd0d198fa05a1646c3cc/sdm/ES2004b.Mix-Headset.wav'
    'hike.parquet' = 'https://huggingface.co/datasets/thetaone-ai/HiKE/resolve/255609b24005e1fcce3f8b3a452260aaf2872cc9/data/test-00000-of-00001.parquet'
    'ffmpeg.zip' = 'https://github.com/GyanD/codexffmpeg/releases/download/8.1.1/ffmpeg-8.1.1-essentials_build.zip'
    'long42.wav' = 'https://huggingface.co/datasets/FluidInference/ami-corpus-mirror/resolve/722d8891643e1e4dc62cfd0d198fa05a1646c3cc/sdm/TS3003c.Mix-Headset.wav'
}
$hashes = @{
    'cpu.zip' = '08beddf6eb2fed9e4c099211945e0ddb591c16b8825edee46b664a2b2d04807e'
    'cuda.zip' = '9f9f15195794cb9b284bac6d5d0ea7b3e10bcd0d3a8d01d477de0c34625e844c'
    'vulkan.zip' = '71170db79c9d0e42f1d652a98eabca19198e5eaceb517201437c9d28a38db568'
    'whisper.zip' = 'b07ea0b1b4115a38e1a7b07debf581f0b77d999925f8acb8f39d322b0ba0a822'
    'nano-q4_k.gguf' = '8371a9b6f043166d2775094de78bf070f949959abb5739be247c5300b8deb3b6'
    'nano-q8_0.gguf' = '190d17c4cc5eb57cea55d4b8dae41ec1c033c6f7e8a7bd1efcd526d0cc4e9037'
    'turbo.bin' = '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2'
    'vad.bin' = '2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987'
}

foreach ($name in $downloads.Keys) {
    if (!$Gpu -and $name -in 'cuda.zip', 'vulkan.zip') { continue }
    $path = Join-Path $Assets $name
    if (!(Test-Path -LiteralPath $path)) {
        curl.exe --fail --silent --show-error --location --retry 2 --output "$path.part" $downloads[$name]
        Move-Item -LiteralPath "$path.part" -Destination $path
    }
    if ($hashes.ContainsKey($name) -and (Get-FileHash -LiteralPath $path).Hash -ne $hashes[$name]) {
        throw "Unexpected SHA-256 for $name"
    }
}

git show 'spike/2026-11-30-meeting-transcription:scripts/spike-meeting-transcription/prepare.py' |
    Set-Content (Join-Path $Assets 'prepare.py') -Encoding utf8
git show 'spike/2026-11-30-whisper-speed:scripts/spike-whisper-speed/measure.py' |
    Set-Content (Join-Path $Assets 'previous_measure.py') -Encoding utf8

$pluginRoot = Join-Path $Assets 'plugins'
if (!(Test-Path -LiteralPath $pluginRoot)) { gh repo clone litzio/plugins $pluginRoot }
git -C $pluginRoot checkout --detach 56bc2d422876c9012750d4f1c872fcbb8d15ca2e
npm --prefix (Join-Path $pluginRoot 'plugins/meeting-notes') ci --no-audit --no-fund

Push-Location $Assets
try {
    tar.exe -xf cpu.zip
    if ($Gpu) {
        tar.exe -xf cuda.zip
        tar.exe -xf vulkan.zip
    }
    New-Item -ItemType Directory -Force whisper | Out-Null
    tar.exe -xf whisper.zip -C whisper
    tar.exe -xf ffmpeg.zip --strip-components 2 ffmpeg-8.1.1-essentials_build/bin/ffmpeg.exe
    python -m pip install --target pylib psutil==7.2.2 rapidfuzz==3.14.6 pyarrow==26.0.1
    $env:PYTHONPATH = Join-Path $Assets 'pylib'
    foreach ($corpus in 'en', 'ko', 'mixed') { python prepare.py . $corpus }
    python -c 'from pathlib import Path; from prepare import ami,read_wave; root=Path.cwd(); ami(root,"long42",read_wave(str(root/"long42.wav")),"TS3003c",3600)'
}
finally { Pop-Location }
