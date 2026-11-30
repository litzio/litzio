# 회의 음성 로컬 전사·녹음 스파이크

## 질문

1. 외장 그래픽과 Python 없이 Windows 사무용 노트북에서 한국어·영어·한영 혼용 회의 녹음을 어느 속도와 정확도로 받아쓸 수 있는가?
2. 현재 Desktop 플러그인 화면의 실행 환경에서 마이크, 시스템 출력, 동시 녹음 및 중간 저장이 가능한가?

## 무엇을 만들었나

- `prepare.py`와 `measure.py`가 공개 말뭉치를 같은 PCM 형식으로 맞추고 로컬 실행의 오류율, 벽시계 시간, 프로세스 최대 working set, 첫 출력 시간을 기록한다. `sense.cjs`는 ONNX Runtime을 쓰는 Node 실행 경로다.
- Electron의 현재 권한 정책과 캡처를 허용한 정책을 비교하는 격리 실행기를 만들었다. 프로젝트 브라우저 runner에도 loopback HTTP 페이지의 마이크 API 확인용 단독 시나리오를 추가했다.

## 실행 방법

Windows x64, Node 24, pnpm, Python 3.13 계측 환경에서 실행한다. 제품 후보는 Windows 네이티브 실행 파일 또는 Node 네이티브 모듈이고 Python은 실험의 자료 가공·계측에만 필요하다. 모든 다운로드·음성·출력은 새 임시 폴더에 둔다. 다운로드 완료 뒤의 추론은 파일만 읽는다.

```powershell
$scratch = Join-Path ([IO.Path]::GetTempPath()) ("meeting-spike-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory $scratch
python -m pip install --target "$scratch/pylib" pyarrow==26.0.1 psutil==7.2.2 rapidfuzz==3.14.6
$env:PYTHONPATH = "$scratch/pylib"
npm install --prefix "$scratch/short" --no-audit --no-fund sherpa-onnx-node@2.0.3
```

아래 파일을 지정된 이름으로 저장한다. Electron과 whisper.cpp ZIP은 해당 폴더에 압축 해제한다. SenseVoice int8 tarball은 `$scratch`에서 최상위 폴더를 유지해 푼다. float 포함 SenseVoice 번들은 최종 재현에 필요하지 않다.

| 임시 파일 | 다운로드 출처 |
| --- | --- |
| `whisper.zip` → `whisper/` | [whisper.cpp v1.8.6 Windows x64 CPU](https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.6/whisper-bin-x64.zip) |
| `turbo.bin` | [Whisper large-v3-turbo Q5_0](https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin) |
| `large.bin` | [Whisper large-v3 Q5_0](https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-q5_0.bin) |
| `base.bin` | [Whisper base multilingual Q5_1](https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin) |
| `vad.bin` | [Silero VAD v6.2.0 GGML](https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin) |
| `sense-int8.tar.bz2` | [sherpa-onnx SenseVoiceSmall int8](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2) |
| `qwen3-int8.tar.bz2` | [sherpa-onnx Qwen3-ASR 0.6B int8](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25.tar.bz2) |
| `sherpa.tar.bz2` | [sherpa-onnx 2.0.3 Windows x64 CPU CLI](https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.3/sherpa-onnx-v2.0.3-win-x64-static-MT-Release-no-tts.tar.bz2) |
| `ami.zip` | [AMI manual annotations 1.6.2 mirror](https://huggingface.co/datasets/FluidInference/ami-corpus-mirror/resolve/main/annotations/ami_public_manual_1.6.2.zip) |
| `ami-mirror.wav` | [AMI ES2004a Mix-Headset](https://huggingface.co/datasets/FluidInference/ami-corpus-mirror/resolve/main/sdm/ES2004a.Mix-Headset.wav) |
| `ami-mirror-long.wav` | [AMI ES2004b Mix-Headset](https://huggingface.co/datasets/FluidInference/ami-corpus-mirror/resolve/main/sdm/ES2004b.Mix-Headset.wav) |
| `ami-array-prefix.tar.gz` | [OpenSLR Array1-01](https://www.openslr.org/resources/16/Array1-01.tar.gz), HTTP Range `0-115343359` |
| `ami-headset-5ch-prefix.tar.gz` | [OpenSLR headset](https://www.openslr.org/resources/16/headset.tar.gz), HTTP Range `0-251658239` |
| `hike.parquet` | [HiKE test, revision 255609b](https://huggingface.co/datasets/thetaone-ai/HiKE/resolve/255609b24005e1fcce3f8b3a452260aaf2872cc9/data/test-00000-of-00001.parquet) |
| `electron.zip` → `electron/` | [Electron v45.4.1 Windows x64](https://github.com/electron/electron/releases/download/v45.4.1/electron-v45.4.1-win32-x64.zip) |

`prepare.py ko`는 KCSC의 고정된 revision에서 필요한 대화 채널과 주석만 직접 내려받는다. OpenSLR 다운로드는 7~24 GB 전체 요청을 피하도록 Range 응답(206)을 사용한다. SenseVoice 모델·토큰은 배포 묶음 그대로 둔다.

```powershell
$probe = 'scripts/spike-meeting-transcription'
foreach ($sample in 'ko','en','mixed','far') { python "$probe/prepare.py" $scratch $sample }
python "$probe/measure.py" $scratch sense:ko:4 sense:mixed:8 turbo:en:8 large:en:8:120s qwen:mixed:8:120s
python "$probe/measure.py" $scratch sense:long:8 sense:long:8:vad base:long:8 base:long:8:vad
python "$probe/inspect_results.py" $scratch long sense-long-8 sense-long-8-vad base-long-8 base-long-8-vad
```

`measure.py`는 실행을 직렬로 돌린다. 규격은 `모델:표본:스레드[:vad][:carry][:120s][:ctx512]`다. `sense`와 `qwen`의 기본 입력은 20초 균등 분할이며 `vad`에서는 Silero가 나눈 구간이다. Whisper CLI는 전체 WAV를 받으며 `vad`에서는 내부 Silero가 발화 구간을 고른다. Whisper의 `carry`는 창 사이 문맥을 유지한다. `120s`는 첫 120초만, `ctx512`는 Whisper 인코더 문맥 512로 제한하는 추가 진단이다. 결과 폴더에는 `result.json`, `segments.json`, `times.json`과 실행 로그가 남는다.

### 녹음

개발용 Electron 실행 파일에 아래 스크립트를 전달한다. 캡처 모드에서 10초 동안 테스트 음이 출력되며 기본 입력 장치도 열린다. 실제 회의와 개인 대화가 없는 조건에서 실행한다.

```powershell
foreach ($mode in 'baseline','mic-only','capture','crash','check-crash') {
  $process = Start-Process "$scratch/electron/electron.exe" -ArgumentList @(
    'scripts/spike-meeting-transcription/capture-main.cjs', ('"' + $scratch + '"'), $mode
  ) -WindowStyle Hidden -PassThru
  $process.WaitForExit()
  "$mode exited with $($process.ExitCode)"
}
```

`crash`는 다섯 번째 system chunk를 flush한 직후 실험 renderer를 종료하고 코드 2로 끝난다. `check-crash`는 뒤이은 실행에서 중간 파일을 읽는다. 나머지는 코드 0 및 모드별 `result.json`을 확인한다.

HTTP 브라우저 확인은 별도의 loopback Vite 서버에 임시 Host 데이터를 지정해 `LITZIO_BROWSER_URL`로 연결한 뒤 `pnpm browser:test meeting-audio-probe`를 실행한다. Vite에 `LITZIO_DATA_DIR`, `LITZIO_DAEMON_DIR`, `LITZIO_RESET_DIR`, `LITZIO_ASSISTANT_CWD`, `LITZIO_ASSISTANT_SETTINGS_FILE`, `LITZIO_PLUGINS_SETTINGS_FILE`을 각각 임시 폴더 내 경로로 설정한다. 테스트 후 자신이 시작한 Vite만 종료한다. 테스트 runner의 checkout별 persistent Chrome profile을 사용한다.

## 결과와 한계

- SenseVoiceSmall int8/Node CPU의 4스레드 측정에서 한국어 CER 14.3%, 영어 WER 26.3%, 한영 혼용 MER 58.6%였다. 영어 같은 구간의 WER은 헤드셋 믹스 15.8%, 테이블 마이크 30.3%였다.
- Whisper turbo는 영어 10분에 350.0초·WER 29.0%, 한영 앞 2분에 92.6초·MER 33.8%였다. 같은 한영 앞 2분에 Qwen3-ASR 0.6B int8 Windows CLI는 191.3초·MER 36.3%였다. Whisper large-v3는 영어 앞 2분에 217.5초·WER 21.8%였다.
- 39:05 영어에서 SenseVoice 8스레드의 고정 20초 분할은 64.7초·WER 19.3%, VAD 분할은 78.9초·WER 19.8%였다. VAD 구간 하나의 추론 중앙값 75 ms·p95 353 ms는 이미 모델이 로드된 상태다. 두 실행 모두 전체 녹음을 읽고 구간별로 전사했다. Whisper turbo의 문맥 유지 실행은 이 녹음에서 반복 삽입을 보여 중단했다.
- 같은 39:05 파일을 Whisper base Q5_1 8스레드에 한 번에 전달한 실행은 383.5초·WER 30.9%였다. 내부 VAD를 켜면 312.0초·WER 31.4%였고, 정답 단어가 없으며 RMS가 낮은 초와 겹친 짧은 출력의 수가 22개에서 3개로 줄었다.
- 독립 Electron 45.4.1에서 기존 권한은 마이크와 display 모두를 거절했다. main frame의 audio 및 display 권한과 loopback을 더하면 마이크와 시스템 소리를 동시에 10초 가까이 저장했다. 각각 약 81 KB의 WebM/Opus를 디스크에서 다시 디코딩했다. 출력 파일의 재생과 실험 renderer 종료 후 중간 파일 5.04초의 디코딩도 확인했다.
- Windows 실제 대상 노트북, 자연 혼용 회의, 생산 Desktop의 장치 동작과 탭 전환, Host invoke 기반 저장과 복구는 미확인이다.

비교 표와 화면 경계는 [회의 음성 로컬 전사와 Windows 녹음](https://github.com/litzio/litzio/blob/master/docs/spikes/2026-11-30-meeting-transcription.md)에 둔다. 음성·가중치·전체 전사문은 실험 파일로만 남긴다.

## 현재 결정과 어긋나는 점

격리 브라우저의 현재 정책은 [Desktop 배포 계약](../../docs/design/desktop-distribution-v1.md)의 clipboard-only 설정을 재현한다. 캡처 변형의 Electron main 권한과 loopback 및 임시 파일 IPC는 실험 전용이다. SDK·제품 코드·기존 계약은 변경하지 않았다.

## 추천

채택 결정은 미정이다. 파일 선택형 시제품에서 Python 없이 SenseVoiceSmall int8로 단일언어 회의 초안을 먼저 검증하는 것을 추천한다. 한영 혼용 품질, 그램급 PC의 속도, 제품 권한과 녹음 수명은 다음 실측에서 결정한다.
