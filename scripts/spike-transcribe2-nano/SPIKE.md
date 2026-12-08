# Cohere Transcribe 2 Nano Windows 전사 스파이크

## 질문

그램급 노트북을 겨냥한 4스레드 CPU 조건에서 Cohere Transcribe 2 Nano가 기존 회의록 플러그인의 Whisper turbo보다 빠르고, 영어·한국어·한영 혼용 전사의 품질과 시간 정보를 유지할 수 있는가? Windows에서 Python을 설치하지 않고 전사할 수 있는가?

## 무엇을 만들었나

- `prepare.ps1`은 실행기·모델을 내려받고 해시를 확인한다. 이전 공개 표본 제작과 오류율 계산 스크립트를 두 스파이크 태그에서 가져온다.
- `measure.py`는 Windows에서 CPU affinity, 실행 시간, maximum working set, 공개 정답 대비 오류율, 타임라인을 집계한다. `turbo.mjs`는 고정한 공개 회의록 플러그인의 분할, 엔진 인자, 시간 복원과 이어붙이기를 그대로 호출한다.

## 실행 방법

저장소 루트에서 실행한다. Python은 계측과 공개 데이터 가공에만 필요하다. Node는 현재 플러그인 경로를 호출한다. CrispASR에서는 실행 파일과 DLL에 경로로 모델 및 음성을 넘긴다. 자산 폴더는 저장소 밖에 둔다.

```powershell
$assets = Join-Path ([IO.Path]::GetTempPath()) ('litzio-transcribe2-spike-' + [guid]::NewGuid().ToString('N').Substring(0,8))
pwsh -File scripts/spike-transcribe2-nano/prepare.ps1 -Assets $assets -Gpu
$env:PYTHONPATH = Join-Path $assets 'pylib'
foreach ($suite in 'public', 'gpu', 'long') {
    python scripts/spike-transcribe2-nano/measure.py $assets $suite > (Join-Path $assets "$suite.jsonl")
}
node scripts/spike-transcribe2-nano/probe.mjs $assets
```

| 자산 | 바이트 | SHA-256 |
| --- | ---: | --- |
| CrispASR v0.8.57 CPU ZIP | 9,898,428 | `08beddf6eb2fed9e4c099211945e0ddb591c16b8825edee46b664a2b2d04807e` |
| CrispASR v0.8.57 CUDA 13 ZIP | 615,068,799 | `9f9f15195794cb9b284bac6d5d0ea7b3e10bcd0d3a8d01d477de0c34625e844c` |
| CrispASR v0.8.57 Vulkan ZIP | 38,090,665 | `71170db79c9d0e42f1d652a98eabca19198e5eaceb517201437c9d28a38db568` |
| Nano q4_k | 283,641,920 | `8371a9b6f043166d2775094de78bf070f949959abb5739be247c5300b8deb3b6` |
| Nano q8_0 | 504,498,240 | `190d17c4cc5eb57cea55d4b8dae41ec1c033c6f7e8a7bd1efcd526d0cc4e9037` |
| whisper.cpp v1.8.6 CPU ZIP | 4,093,849 | `b07ea0b1b4115a38e1a7b07debf581f0b77d999925f8acb8f39d322b0ba0a822` |
| Whisper large-v3-turbo Q5_0 | 574,041,195 | `394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2` |
| Silero VAD v6.2.0 | 885,098 | `2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987` |

CrispASR(MIT)는 `328e046a018610c4ac0354b1cc0d6fe2a9694f8e`, Nano GGUF(Apache 2.0)는 `9a191d6b52e9f34aeb69411cb801c0ec4931f857`, 회의록 플러그인 0.3.0은 `56bc2d422876c9012750d4f1c872fcbb8d15ca2e`다. 플러그인에 기록된 VAD revision 주소는 404를 반환해 배포 저장소의 `main`에서 받았고, 플러그인이 고정한 해시와 일치했다. [CrispASR 릴리스](https://github.com/CrispStrobe/CrispASR/releases/tag/v0.8.57), [Nano GGUF](https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF/tree/9a191d6b52e9f34aeb69411cb801c0ec4931f857), [회의록 플러그인](https://github.com/litzio/plugins/tree/56bc2d422876c9012750d4f1c872fcbb8d15ca2e/plugins/meeting-notes).

### 계측 조건

Windows 11 Pro 빌드 26300, 균형 조정 전원 설정, Ryzen 5 5600X(6코어·12논리), RAM 약 32 GiB, RTX 3070 Ti 8 GiB(드라이버 610.88). 속도 입력은 AMI ES2004a 앞 60초다. 각 프로세스의 CPU affinity는 가능한 논리 CPU에서 짝수 인덱스부터 선택한다. 실행 전 1초 간격 전체 CPU 점유율 세 번과 실행 중 계측 프로세스 트리 외 평균 점유율이 15% 이하여야 속도 반복에 포함한다. 경과 시간은 프로세스 생성부터 종료 확인까지다. 모델 로드를 포함하며 다운로드, 음성 변환, 자르기는 제외한다. 메모리는 트리에서 가장 높은 단일 프로세스 peak working set이다. 트리 전체 working set 합의 관측 최대도 출력한다. 작은 프로세스는 0.2초 샘플링 간격보다 짧을 수 있다.

Nano는 `cohere_v2`, verbatim, greedy, 단어 시각을 위한 `-ojf`를 사용한다. turbo는 Silero VAD, `-vsd 300 -vmsd 25 -vp 100`, beam 1, fallback 끔을 사용한다. 플러그인의 VAD 경계 탐색은 45~90초 구간에서 수행되며 적당한 무음이 없으면 5초 문맥을 양쪽에 둔다. 자동 언어 모드는 플러그인이 첫 유효 Whisper 결과에서 확인된 언어를 다음 파일 구간에 사용한다. Nano는 네이티브 자동 감지를 사용하며 CLI가 감지한 언어를 공개하지 않는다.

공개 품질은 같은 AMI 영어 60초, KCSC 한국어 90초와 HiKE 혼용 90초에서 계산한다. WER은 아포스트로피를 제거한 영숫자 단어, CER은 영숫자 문자, MER은 한글 음절과 연속 영문·숫자 토큰의 편집 거리 비율이다. 각 구간 안에서 끝난 공개 주석으로 정답을 구성했다. KCSC와 HiKE 표본은 발화 클립을 붙여 만든 입력이다. [이전 표본 준비와 조건](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-11-30-whisper-speed/scripts/spike-whisper-speed).

긴 녹음은 AMI TS3003c Mix-Headset 전체 42분 50초다. 이전 ES2004b는 39분 5초라 40분 조건에 맞는 AMI 회의 전체를 선택했다. 두 실행기에 파일 전체를 한 번에 넘긴다. Nano는 모델을 한 번 로드하고 내부에서 분할한다. turbo 직접 호출에는 플러그인의 엔진 인자가 적용되며, 플러그인의 외부 구간 분할은 짧은 공개 입력에서 사용한 별도 경로다. 10초 이상 무출력은 직전 끝 시각과 다음 시작 시각의 차이이며 첫·마지막 간격도 포함한다. Nano의 단어 시각과 JSON 구간 시각은 별도로 센다. 반복은 인접한 표시용 자막 또는 Whisper 구간의 정규화 단어열이 같을 때 센다. 두 엔진의 표시 단위가 달라 반복 횟수는 품질의 직접 순위가 아니다.

## 결과

### 60초 영어 CPU 속도

| 엔진 | 4스레드, 초/음성분 | 6스레드, 초/음성분 | 최대 working set 4 / 6스레드 (MiB) | 4스레드 음성 1시간 환산 (분) | 그램 시나리오 (분) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano q4_k | 2.56 | 2.14 | 574.3 / 574.2 | 2.56 | 3.84~6.40 |
| Nano q8_0 | 3.20 | 2.67 | 995.4 / 995.4 | 3.20 | 4.80~8.00 |
| turbo Q5_0 + Silero | 15.81 | 11.72 | 751.5 / 750.9 | 15.81 | 23.72~39.53 |

각 셀의 시간은 유효 2회 중앙값이다. Nano q8_0 4스레드의 사전 CPU 점유율 69.5% 회차 하나는 실행 전에 제외했다. 같은 4스레드에서 q4_k는 turbo보다 약 6.2배, q8_0은 약 4.9배 빨랐다. 한 시간 환산은 모델 로드를 포함한 60초 실측을 선형으로 늘린 값이다. 그램 시나리오는 여기에 1.5~2.5배를 곱했다.

### 공개 표본 오류율, CPU 4스레드

| 엔진 | AMI WER auto / en | KCSC CER auto / ko | HiKE auto WER / CER / MER | HiKE ko WER / CER / MER | HiKE en WER / CER / MER |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano q4_k | 33.87 / 33.87% | 7.14 / 7.14% | 31.47 / 22.96 / 30.89% | 25.87 / 19.18 / 24.71% | 30.77 / 21.54 / 28.57% |
| Nano q8_0 | 33.87 / 33.87% | 7.14 / 7.14% | 30.77 / 20.60 / 27.41% | 25.17 / 19.18 / 24.71% | 30.77 / 20.44 / 27.41% |
| turbo Q5_0 + Silero | 51.61 / 51.61% | 7.14 / 7.14% | 25.17 / 22.96 / 29.73% | 25.17 / 22.96 / 29.73% | 19.58 / 10.53 / 14.29% |

영어 WER은 Nano 두 조건이 17.74%p 낮았다. 한국어 CER은 같은 값이었다. HiKE 자동 감지에서 q8_0 MER은 turbo보다 2.32%p 낮고 q4_k는 1.16%p 높았다. 영어 고정 HiKE에서 turbo가 가장 낮은 MER을 보였다. 초기 혼용 회차 중 계측 프로세스 목록 조회가 자식 종료와 겹쳐 중단됐다. 종료 처리를 수정하고 누락됐던 q8_0과 turbo의 혼용 조건을 다시 실행했다.

### 한국어 띄어쓰기 후속 확인

공개 KCSC·HiKE 앞 90초를 한국어 고정으로 비교했다. HiKE의 90초 이내 정답 12개 클립은 모두 한국어와 영어가 섞여 있었다. 양쪽 텍스트를 NFKC·casefold 처리하고 구두점을 제거한 후 연속 공백을 한 칸으로 줄였다. 공백을 편집 거리에 포함하고 SRT 큐 사이에는 공백 하나를 넣었다. HiKE 한글 열은 한글 외 문자를 구분자로 바꾼 투영에 같은 방식으로 공백 포함 CER을 계산한 값이다.

| 엔진·출력 | KCSC CER | HiKE 전체 CER | HiKE 한글 CER |
| --- | ---: | ---: | ---: |
| Nano q4_k JSON | 7.97% | 17.65% | 25.98% |
| Nano q4_k 분할 SRT | 34.29% | 26.93% | 38.19% |
| Nano q8_0 JSON | 7.97% | 17.65% | 25.98% |
| Nano q8_0 분할 SRT | 34.29% | 26.68% | 37.80% |
| turbo Q5_0 + Silero JSON | 8.93% | 20.49% | 31.50% |

Nano 두 양자화의 KCSC JSON에는 내부 공백 180개가 있었고 `-osrt --split-on-punct -ml 110` 자막의 각 큐 안에는 공백이 0개였다. HiKE에서도 한글 사이 공백은 JSON에서 60개, 분할 SRT에서 0개였다. 비공개 실제 표본에서도 같은 현상이 관찰됐다.

같은 호출의 `-ojf`에 기록된 토큰 조각을 [공식 Nano tokenizer.json](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano/blob/5c711e69110b7a9759876fe2e1ad4d831ab7bdc8/tokenizer.json)의 ID로 변환해 디코드했다. 공개 입력·양자화 네 조합 모두 미매핑 조각 0개였고 디코드한 문자열은 JSON `transcription[].text`와 일치했다. q8_0 KCSC에서 `-osrt`만 켜고 분할 옵션을 생략하면 SRT도 공백 180개와 CER 7.97%를 유지했다.

재현은 공개 `ko-90.wav`와 `mixed-90.wav`에 `--backend cohere_v2 -m <GGUF> -t 4 -ng -l ko --transcript-mode verbatim -bs 1 -ojf -osrt --split-on-punct -ml 110 -of <출력 경로> -f <WAV>`를 실행하면 된다. 원인은 CrispASR v0.8.57의 `crispasr_make_disp_segments()`다. 이 함수는 단어를 다시 붙일 때 3바이트 이상 UTF-8 문자를 기준으로 한글도 무공백 문자처럼 취급한다. `cohere_v2` 정렬 단어의 `pieces_to_string()`은 앞 공백을 떼므로 생성 토큰에 있던 경계가 자막에서 빠진다. [자막 재조립](https://github.com/CrispStrobe/CrispASR/blob/328e046a018610c4ac0354b1cc0d6fe2a9694f8e/examples/cli/crispasr_output.cpp#L481-L502), [Cohere 단어 정렬](https://github.com/CrispStrobe/CrispASR/blob/328e046a018610c4ac0354b1cc0d6fe2a9694f8e/src/cohere_v2.cpp#L2041-L2123).

우회는 JSON `text`의 공백을 보존하고 `words[].offsets`로 시각을 붙이는 것이다. 이 공개 표본에서는 정렬 단어를 한 칸씩 이어도 정규화한 JSON과 CER이 같았다. 런타임을 고칠 경우 Cohere의 표시용 정렬 단어에 원문의 단어 경계를 넘기고, 자막 재조립에서 그 경계를 보존하는 경로를 검증한다. [상류 #465](https://github.com/CrispStrobe/CrispASR/issues/465)는 유사한 외부 강제 정렬 경로의 수정 기록이다. 상류 `main` `4ea2cfa`의 Cohere 정렬·자막 소스에도 이번 경로의 공백 제거 조건이 있었다.

### GPU 보조 확인

| Nano q4_k, RTX 3070 Ti | 60초 입력 경과 (초) | 프로세스 최대 working set (MiB) | 시각이 있는 단어 수 |
| --- | ---: | ---: | ---: |
| CUDA 13 | 1.95 | 597.4 | 62 |
| Vulkan | 15.74 | 525.1 | 62 |

동일 AMI 입력에서 한 회씩 실행했다. 로그에서 각각 `CUDA0`과 `Vulkan0`이 선택된 것을 확인했다. CUDA 빌드의 13.0과 감지된 런타임 13.3 차이를 알리는 경고가 있었으며 이 호출은 종료 코드 0으로 끝났다. 메모리 표는 CPU 프로세스 working set이며 VRAM 사용량은 미계측이다.

### AMI TS3003c 전체 42분 50초, CPU 4스레드

| 엔진 | 경과 (초) | 초/음성분 | 최대 MiB | WER | 마지막 시각 | 시각 수 | 10초 이상 공백 | 인접 반복 |
| --- | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: |
| Nano q4_k | 106.06 | 2.48 | 972.5 | 12.16% | 42:46.28 | 단어 4,410 · 자막 427 | 10 | 3 |
| Nano q8_0 | 117.06 | 2.73 | 1,182.6 | 11.85% | 42:46.28 | 단어 4,415 · 자막 415 | 10 | 3 |
| turbo Q5_0 + Silero, 전체 파일 직접 입력 | 1,402.95 | 32.75 | 1,184.2 | 77.00% | 42:46.47 | 구간 321 | 6 | 134 |

세 실행 모두 종료 코드 0으로 끝났고 보고한 단어 또는 구간 시작 시각의 역행과 범위 초과는 0건이었다. Nano 단어가 5분 구간 아홉 곳에 모두 있었다. 10초 이상 공백 가운데 영숫자 토큰이 있는 AMI 주석과 시각이 겹친 건수는 q4_k 9, q8_0 9, turbo 6이었다. Nano는 단어, turbo는 구간 경계 기준이라 공백 수의 직접 우열은 판단할 수 없다. Turbo의 WER·반복 수는 전체 WAV를 한 번에 넘긴 호출에서 관찰했다. 현행 플러그인은 외부에서 나눈 구간별로 실행한다.

긴 입력은 조건당 한 회다. 실행 중 계측 대상 외 평균 CPU 점유율이 4스레드 짧은 속도 기준 15%를 넘은 회차는 q4_k 16.3%, turbo 23.9%였다. 표의 시간은 관찰 경과이고, 해당 조건의 유효 반복 속도는 60초 표를 사용한다.

### ONNX

커뮤니티 ONNX 변환본의 53.9 MB 정렬 그래프를 `onnxruntime-node` 1.31.1 CPU에서 로드했다. 합성 인코더 특징을 넣어 단어 시각 및 경계 logits 출력을 확인했다. 전체 전사는 오디오 특징 생성, 분리된 encoder·cache initializer·decoder 호출, 토크나이저와 자동 회귀 디코딩이 필요하다. 이 경로의 음성 전사와 Transformers.js 통합은 미확인이다. [ONNX 변환본과 그래프 입출력](https://huggingface.co/whisperian/cohere-transcribe-2.0-nano-onnx/tree/0f160e8363f4febc59b4d8524a12239995f25b5f).

### 플러그인 연결

- CPU 릴리스의 `crispasr.exe` 20,931,584바이트와 `openblas.dll` 1,778,688바이트를 합치면 q4_k 가중치 포함 306,352,192바이트, q8_0 포함 527,208,512바이트다. 이 실행에서 `MSVCP140.dll`과 `VCRUNTIME140*.dll`도 로드했다. 깨끗한 Windows에서 VC++ 런타임 유무별 설치는 미확인이다.
- 공개 12초 클립을 48 kHz 스테레오 WAV·MP3·M4A로 만든 뒤 각각 CLI에 전달했다. 21·21·20개의 시간값이 있는 단어가 나왔다. WAV와 MP3는 네이티브 디코드 경로를 쓰며 M4A 확인 때는 `ffmpeg.exe`를 PATH에 두었다. 현행 플러그인이 이미 만드는 16 kHz mono PCM WAV도 사용할 수 있다.
- `-ojf` JSON에는 `transcription[].offsets`와 `transcription[].words[].offsets`에 밀리초 값이 있다. `-osrt --split-on-punct -ml 110`은 표시용 자막으로 나눈다. 한 번에 긴 파일을 처리할 때 JSON의 단일 최상위 구간만 사용하면 회의록의 5분 소제목을 채울 수 없다. 단어 시각 또는 자막 구간을 사용해야 한다.
- Node에서 실행 중이던 CrispASR 자식에 `kill()`을 호출하고 종료를 확인했다. 실행 중인 CrispASR를 띄운 실험 Node 부모를 강제 종료한 별도 호출에서도 대기 300ms 뒤 자식이 남지 않았다. 이 Windows 환경에서 공개 로컬 WAV로 확인했으며 플러그인 worker, Host 종료 및 FFmpeg 디코드 중 프로세스 트리는 미확인이다.
- 이 버전의 CLI는 `-pp`를 켜도 `cohere_v2`의 내부 분할 진행률을 출력하지 않는다. 기존 플러그인처럼 입력을 외부에서 나누어 완료된 오디오 시간으로 진행률을 집계하거나, 런타임의 별도 이벤트 경로를 검증할 수 있다. 외부 분할을 택하면 모델 로드 반복과 경계 품질을 다시 측정해야 한다. [CrispASR CLI와 Cohere 어댑터](https://github.com/CrispStrobe/CrispASR/blob/328e046a018610c4ac0354b1cc0d6fe2a9694f8e/examples/cli/crispasr_backend_cohere_v2.cpp).

## 미확인과 한계

- 대상 i7-1260P·Iris Xe·MX570A 노트북, 실제 그램 전력·발열 및 회의 앱과 동시 실행. 1.5~2.5배 환산은 앞 스파이크가 사용한 시나리오다.
- Windows SYCL 공식 ZIP은 해당 릴리스 자산에서 확인하지 못했다.

## 현재 결정과 어긋나는 점

없음. 기존 플러그인 엔진을 읽고 공개 입력으로 독립 실행을 계측했다.

## 추천

결론은 미정이다. Nano q4_k CPU는 JSON 기반 출력으로 한국어 띄어쓰기와 단어 시각을 함께 보존할 때 다음 평가 후보로 둔다. 자연 한영 혼용 회의에서 자동 감지 품질을 확인하고, q8_0의 오류 감소가 메모리·용량 증가를 감수할 만큼 재현되는지 비교한다. 그램급 장치에서 장시간 처리 후 제품 채택을 판단한다.
