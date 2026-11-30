# 2026-11-30 회의 음성 로컬 전사와 Windows 녹음

- Status: Historical
- Date: 2026-11-30 (KST)
- 결론: **미정**
- Scope: Python 없이 Windows에서 실행 가능한 로컬 전사 모델과 Electron의 소리 입력 경로를 비교했다. [스파이크 정책](README.md)을 따른다.

## 목적

회사 밖으로 음성을 보내지 않는 사무용 노트북에서 한국어·영어·한영 혼용을 전사할 수 있는지, Windows Desktop 플러그인 화면에서 마이크와 시스템 출력을 녹음할 수 있는지 확인했다.

## 무엇을 만들었나

공개 말뭉치 가공·품질 및 성능 계측 스크립트와 Windows Electron 캡처 실행기, loopback HTTP 브라우저 확인용 시나리오를 만들었다. 실험 코드와 재현 절차는 [SPIKE.md](https://github.com/litzio/litzio/blob/spike/2026-11-30-meeting-transcription/scripts/spike-meeting-transcription/SPIKE.md)에 둔다.

## 결과·관찰

### 표본

| 표본 | 길이 | 구성·출처 |
| --- | ---: | --- |
| 한국어 | 10:05.72 | KCSC 대화 2인, 215개 발화. 휴대전화 근접 채널의 주석 구간 순서대로 이어 붙이고 0.25초 간격을 넣었다. 두 채널 간 원래 겹침은 보존하지 않았다. 학술 연구용·비상업, 원자료 재배포 제한. [MagicHub KCSC](https://huggingface.co/datasets/MagicHub/korean-conversational-speech-corpus) |
| 영어 | 10:00 | AMI ES2004a 근접 헤드셋 믹스의 처음 10분. 힌디어 모국어 참석자 1명이 포함된다. CC BY 4.0. [AMI 신호와 주석](https://groups.inf.ed.ac.uk/ami/download/), [다운로드 미러](https://huggingface.co/datasets/FluidInference/ami-corpus-mirror) |
| 한영 혼용 | 10:00.92 | HiKE의 첫 82개 클립을 파일 순서대로 잇고 0.5초 간격을 넣었다. 사람이 기술·일상 문장을 읽은 자료이며, 일부 대본은 연구자가 LLM으로 확장했다. 자연스럽게 언어를 바꾸는 다화자 회의는 이 조건으로 구하지 못했다. 데이터 카드 Apache-2.0. [HiKE 자료](https://huggingface.co/datasets/thetaone-ai/HiKE), [논문 §3.2](https://aclanthology.org/2026.findings-eacl.33/) |
| 영어 근접·원거리 | 각각 10:00 | AMI EN2001a 같은 10분. 헤드셋 5채널 평균과 테이블 마이크 Array1-01 1채널을 비교했다. 독일어 모국어 참석자 3명, 겹쳐 말하는 구간 포함. AMI 공식 공개판은 CC BY 4.0, 원거리·개별 헤드셋을 가져온 OpenSLR 배포 페이지의 표기는 수정 CC BY-NC-SA 2.0이다. [AMI 공식 라이선스](https://groups.inf.ed.ac.uk/ami/download/), [OpenSLR 배포](https://www.openslr.org/16/) |
| 긴 영어 | 39:05.49 | AMI ES2004b 근접 헤드셋 믹스 전체. 네 사람의 시나리오 회의, 힌디어 모국어 참석자 1명. CC BY 4.0. [AMI 자료](https://groups.inf.ed.ac.uk/ami/download/), [다운로드 미러](https://huggingface.co/datasets/FluidInference/ami-corpus-mirror) |

AMI 말뭉치 출처는 AMI Consortium 및 University of Edinburgh다. 정답은 AMI manual annotations 1.6.2를 시각순으로 정렬했다. 겹친 음성의 어순이 서로 달라도 WER에 반영된다. KCSC는 주석의 비음성 기호와 겹침 표시를 제거했다. HiKE는 파일의 `text`를 사용했다. NFKC와 Unicode casefold를 적용했다. 한국어 CER은 영숫자 문자만 남기고, 영어 WER은 아포스트로피를 없앤 뒤 영숫자 단어를 세었다. 혼용 MER은 한글 음절과 연속 영문·숫자 토큰을 셌다. 영어 기술어의 한글 음차, 숫자를 읽는 표기와 숫자 자체를 동치로 보정하지 않았다.

### 실행 후보

| 후보 | 파일 크기(MB) | 선택 이유 | 모델 / 실행기 라이선스 | Windows 및 내장 그래픽 |
| --- | ---: | --- | --- | --- |
| Whisper large-v3 Q5_0 | 1,081.1 | 큰 Whisper의 품질과 메모리 기준 | MIT / whisper.cpp MIT | Windows x64 CPU CLI. whisper.cpp는 별도 빌드로 Vulkan과 OpenVINO 인코더 가속을 지원한다. |
| Whisper large-v3-turbo Q5_0 | 574.0 | 디코더가 작아 같은 실행기로 시간·품질 교환을 볼 수 있다. | MIT / whisper.cpp MIT | Windows x64 CPU CLI. 가속 경로는 위와 같다. |
| Whisper base multilingual Q5_1 | 59.7 | 가벼운 모델의 긴 파일 전체·VAD 비교 기준이다. | MIT / whisper.cpp MIT | Windows x64 CPU CLI. Vulkan과 OpenVINO 가속은 별도 빌드가 필요하다. |
| SenseVoiceSmall int8 | 239.2 | 한국어·영어를 지원하는 비 Whisper 모델이며 CPU와 Node로 실행할 수 있다. | 배포 묶음의 LICENSE가 참조하는 FunASR 모델 라이선스 / sherpa-onnx 및 ONNX Runtime Apache-2.0·MIT | Windows x64 Node addon에서 CPU 실행 확인. 실험에 사용한 addon은 내장 GPU 미확인. FunASR에는 별도의 GGUF/Vulkan 경로가 있다. |
| Qwen3-ASR 0.6B int8 | 982.6 | 한국어·영어를 지원하는 다국어 대안의 혼용 품질을 확인한다. | 원본 가중치 Apache-2.0 / sherpa-onnx Apache-2.0 | Windows x64 CPU CLI를 실행했다. 이 배포물의 내장 GPU 경로는 확인하지 않았다. |

[Qwen3-ASR 원본 가중치](https://huggingface.co/Qwen/Qwen3-ASR-0.6B), [sherpa-onnx Qwen 변환본](https://k2-fsa.github.io/sherpa/onnx/qwen3-asr/pretrained.html), [Whisper 모델·MIT](https://github.com/openai/whisper), [whisper.cpp v1.8.6와 가속 설정](https://github.com/ggml-org/whisper.cpp/tree/v1.8.6), [SenseVoice 지원 언어와 실행기](https://k2-fsa.github.io/sherpa/onnx/sense-voice/pretrained.html), [FunASR 모델 라이선스](https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE), [sherpa-onnx 라이선스](https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE), [ONNX Runtime 라이선스](https://github.com/microsoft/onnxruntime/blob/main/LICENSE), [FunASR Vulkan 경로](https://github.com/modelscope/FunASR).

[이전 pi](2026-11-24-ollama-pi-audio.md)와 [Codex](2026-11-24-ollama-codex-audio.md) 스파이크의 Ollama 오디오 경로는 재실행하지 않았다. 그때 Chat Completions는 짧은 WAV를 base64로 받아썼고, Responses는 `input_audio`를 거절했다. 16 kHz mono PCM 한 시간은 115.2 MB, base64로 약 153.6 MB다. 이전 pi 경로는 후속 턴마다 음성 바이트를 재전송했다. 긴 입력의 문맥·분할·타임스탬프·성능 근거가 없어 이 경로는 한 시간 전사의 1차 후보에서 제외했다.

### 정확도와 속도

Windows 11, Ryzen 5 5600X(6코어/12논리), RAM 32 GiB, CPU 전용. 엔진 스레드와 프로세스 affinity를 각각 4·8로 맞췄다. 8에서는 SMT 논리 코어를 포함한다. 개발 PC에는 RTX 3070 Ti가 있으나 사용하지 않았다. 이 데스크톱에는 iGPU가 없으며, 전원과 발열이 다른 그램급 PC의 속도는 미측정이다. 모델·표본·설정당 한 번이며, 앱과 동시 실행이나 반복 시 분산은 재지 않았다.

각 칸은 **오류율 · 음성 1분당 초 · 최대 MiB · 첫 결과 초**다. 오류율 단위는 한국어 CER, 영어 WER, 혼용 MER이다. 시작 시간은 새 프로세스의 모델 로드와 첫 출력을 포함한다. OS 파일 캐시는 비우지 않았다. SenseVoice의 최대 메모리는 Node 추론 프로세스의 working set이며 별도 VAD 전처리 프로세스는 포함하지 않는다. Qwen은 Windows CLI가 배치 종료 시 출력을 내므로 첫 출력이 총 소요 시간에 가깝다.

| 후보 | 표본 | 입력 | CPU 4스레드 | CPU 8스레드 |
| --- | --- | ---: | --- | --- |
| SenseVoice int8 | 한국어 | 10:05.72 | 14.3% · 1.83 · 447 · 2.14 | 14.3% · 1.71 · 471 · 1.56 |
| SenseVoice int8 | 영어 ES2004a | 10:00 | 26.3% · 1.46 · 465 · 1.71 | 26.3% · 1.61 · 471 · 1.59 |
| SenseVoice int8 | 한영 혼용 | 10:00.92 | 58.6% · 4.25 · 464 · 1.75 | 58.6% · 1.53 · 468 · 1.63 |
| SenseVoice int8 | EN2001a 근접 | 10:00 | 15.8% · 2.69 · 468 · 1.74 | 15.8% · 3.79 · 469 · 1.91 |
| SenseVoice int8 | EN2001a 원거리 | 10:00 | 30.3% · 1.63 · 469 · 1.78 | 30.3% · 3.17 · 469 · 3.19 |
| Whisper base Q5_1 | 한국어 | 10:05.72 | 18.2% · — · — · — | — |
| Whisper base Q5_1 | 영어 ES2004a | 10:00 | 34.3% · 24.36 · 221 · 1.36 | — |
| Whisper base Q5_1 | 한영 혼용 | 2:00 | 37.7% · 24.46 · 177 · 26.76 | — |
| Whisper turbo Q5_0 | 한국어 | 2:00 | — | 15.0% · 49.36 · 751 · 22.16 |
| Whisper turbo Q5_0 | 영어 ES2004a | 10:00 | — | 29.0% · 35.00 · 804 · 12.66 |
| Whisper turbo Q5_0 | 한영 혼용 | 2:00 | — | 33.8% · 46.30 · 751 · 35.30 |
| Whisper large-v3 Q5_0 | 영어 ES2004a | 2:00 | — | 21.8% · 108.75 · 1516 · 26.01 |
| Qwen3-ASR 0.6B int8 | 한영 혼용 | 2:00 | — | 36.3% · 95.67 · 2169 · 190.82 |

Whisper는 CPU 1 processor, greedy 1, temperature fallback 비활성, 창 사이 텍스트 문맥 초기화로 돌렸다. 한영 파일의 Whisper `auto`는 입력 초반 언어 감지이며 구간별 재감지는 하지 않았다. SenseVoice는 한국어·영어에 언어 코드를 지정하고 혼용을 auto로 돌렸다. Qwen CLI는 auto다. 표의 2분은 각 파일의 동일한 앞 120초다. 비교용으로 SenseVoice 8스레드의 기존 20초 분할 전사에서 같은 120초를 잘라 계산한 혼용 MER은 55.7%였다. 두 sherpa 경로는 고정 20초 분할을 사용했다. Large-v3의 영어 2분에 217.5초, Qwen3-ASR의 혼용 2분에 191.3초가 걸렸다. 시간 대비 이득을 확인하지 못해 두 후보는 다른 전체 표본과 4스레드로 확대하지 않았다. Turbo도 전체 영어 외에는 표본 앞 2분까지만 비교했다. Base 한국어 4스레드의 JSON에서 깨진 UTF-8 한 곳을 대체해 CER을 복구했다. 계측기가 오류로 종료되어 시간과 메모리 수치는 남지 않았다. 공용 PC의 후반 CPU 경합을 확인해 남은 Base 8스레드 단축 비교와 재측정을 중단했다. 표는 완료한 실행만 포함하며 스레드에 따른 순수 속도 차이는 확정할 수 없다. Turbo의 영어 앞 2분에 인코더 문맥을 512로 제한하면 39.0초가 걸렸으나 WER이 79.5%였다. 이 설정은 제외했다.

| 표본 | 정답과 출력에서 본 오류 |
| --- | --- |
| 한국어 근접 대화 | SenseVoice는 헤드셋을 다른 단어로 바꾸었고, 약 9분 20초 구간에서 2~3년을 23년으로 붙였다. 짧은 긍정·맞장구가 빠지고 문장부호가 거의 없었다. |
| 영어 ES2004a | SenseVoice는 판매가의 25유로를 보존했지만, 직후 환산 논의의 17과 1.4를 일부 빠뜨리거나 순서를 바꿨다. 숫자만 유창하게 보이는 출력도 원래의 결론과 달라질 수 있다. |
| 한영 혼용 | Whisper turbo는 데이터 전처리·이상치 탐지 문장을 두 언어로 보존했지만, 다른 구간의 ‘vital signs’를 ‘바이러스 사인스’로 바꿨다. Qwen은 기술 설명에 원문에 없는 중국어 구절을 삽입했다. SenseVoice는 영어 기술어를 여러 번 생략하거나 한글 소리대로 옮겼다. |
| AMI EN2001a 근접·원거리 | SenseVoice의 같은 10분 WER은 15.8%에서 30.3%로 올랐다. 원거리에서는 `off-line`이 빠지고 겹친 맞장구와 기술 명사가 줄었다. 주석 기준으로 해당 10분에 약 33.5초의 겹친 발화가 있었다. |

### 긴 입력과 구간 지연

같은 AMI 39:05.49 전체를 CPU 8스레드로 처리했다. Whisper base는 전체 WAV를 한 번에 받았다. VAD 모드에서는 내부 Silero가 고른 발화를 이어 처리하고 원래 시간으로 환산한다. SenseVoice는 모델을 한 번 로드하고 고정 길이 또는 Silero 발화 구간을 차례로 처리했다.

| 방식 | WER | 전체 처리 초 | 음성 1분당 초 | 최대 MiB | 첫 결과 초 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Whisper base · 전체 WAV | 30.94% | 383.5 | 9.81 | 482 | 15.24 |
| Whisper base · 내부 VAD | 31.36% | 312.0 | 7.98 | 572 | 18.64 |
| SenseVoice · 고정 20초 | 19.29% | 64.7 | 1.66 | 638 | 2.47 |
| SenseVoice · 발화 VAD | 19.77% | 78.9 | 2.02 | 686 | 6.37 |

Whisper base 내부 VAD는 PCM 샘플의 16.7%를 제외해 처리 시간을 18.6% 줄였다. WER은 0.42%p 올랐다. 아래의 같은 무음 후보 기준에서 짧은 출력 겹침은 22개에서 3개로 줄었다.

SenseVoice는 고정 20초에서 118구간, VAD에서 567구간이었다. VAD는 문장이 끊기는 편집을 줄일 여지가 있었지만 이 표본에서는 WER이 0.48%p 오르고 처리 시간도 14.2초 늘었다. 모델을 미리 로드한 상태의 VAD 구간 추론은 중앙값 75ms, p95 353ms였다. 300ms의 무음 판정이 끝점을 만든다고 놓으면, 발화 종료 뒤 약 0.38초와 0.65초다. 파일을 통째로 읽는 오프라인 계측으로, 실제 장치 수집·대기열·화면 표시 시간은 포함하지 않는다. 긴 발화·겹침에서는 최대 구간 길이 20초도 표시 지연에 영향을 준다.

정답 단어가 없고 RMS가 −45 dBFS 이하인 초가 154개였다. SenseVoice 타임스탬프로 세면 고정 20초는 그 안에 영숫자 토큰이 10개, VAD는 4개였다. 낮은 입력과 타임스탬프 오차가 섞일 수 있는 관측치다. 초기 Whisper turbo 문맥 유지 조건은 `Okay.`가 수백 회 반복되어 약 9분에 중지했다. 남은 표준 출력에서 무음 후보와 0.5초 이상 겹친 짧은 출력이 76개였다. 완주한 전사의 WER이나 처리율은 이 실행에서 계산하지 않았다.

### Windows 녹음

플러그인 React 화면은 main frame 안에서 blob module로 로드된다. Desktop은 `litzio://app`을 secure origin으로 등록하지만 Electron의 permission request와 check는 현재 main frame의 clipboard-sanitized-write만 허용한다. Display media handler도 없다. CSP에는 blob 스크립트 규칙이 있고, blob URL의 미디어 재생을 위한 `media-src`는 없다. 이번에는 저장한 파일을 Web Audio에 직접 디코딩해 동일 CSP에서 재생했다. [화면 코드 계약](../design/plugin-screens-v1.md), [Desktop 권한 계약](../design/desktop-distribution-v1.md), [Electron session API](https://www.electronjs.org/docs/latest/api/session#setdisplaymediarequesthandlerhandler-opts).

| 실험 | 관찰 |
| --- | --- |
| Electron 45.4.1, 현재 정책을 재현한 격리 renderer | secure context와 사용자 제스처가 있었으나 마이크와 디스플레이 요청 모두 `NotAllowedError`. |
| 마이크 허용 + loopback handler, display 권한 미허용 | 마이크 1개를 잡았고 디스플레이 요청은 여전히 `NotAllowedError`. |
| main frame의 마이크·display 권한 허용 + loopback handler | 마이크 1개와 시스템 소리 1개를 동시에 얻었다. 시스템 요청은 video도 받아 그 트랙을 바로 닫았다. PC에서 재생한 440 Hz 테스트 음이 loopback 파일에 있었다. |
| 동시 파일 쓰기와 숨김 | WebM/Opus 64 kbps 설정. 마이크 10.02초·80,840 B·mono, 시스템 9.96초·80,669 B·mono, Web Audio 합산 9.96초·80,509 B·2채널. 모두 실제 디스크 파일을 다시 디코딩했다. 시스템 파일 1초를 출력 장치로 재생했다. DOM을 `hidden/inert`로 바꾼 뒤에도 각 파일에 6회 chunk가 기록됐다. |
| renderer 강제 종료 | 5번째 시스템 chunk를 flush한 뒤 renderer를 종료했다. 새 실행에서 40,738 B를 읽어 5.04초 음성을 디코딩했다. |
| 개발 HTTP 브라우저 | 로컬 Vite Host, persistent Chrome에서 테스트 권한을 부여해 마이크 1개를 열었다. `getDisplayMedia` API가 노출됐다. Chrome의 화면 선택기·시스템 오디오 체크박스로 실제 출력 캡처는 실행하지 않았다. |

제품 Desktop의 권한 정책에서는 플러그인 화면만으로 두 장치를 열 수 없다. 본체 Electron main에서 마이크와 `display-capture` 권한, 사용자 동작에 따른 화면 소스 선택·loopback을 맡아야 했다. 이 스파이크에서는 독립 실행기에 그 변경을 한정했다. 현재 앱은 일반 탭 전환에서 React 화면을 `hidden/inert`로 보존한다. 실험은 같은 가시성 상태를 흉내 냈다. 제품 탭 전환·닫기·reload 중 장치 상태는 실제로 돌려보지 않았다. [화면 코드 계약](../design/plugin-screens-v1.md).

화면 `storage`는 JSON 값당 64 KiB, 전체 1 MiB이고 바이너리 append API가 없다. `saveDocument`는 Markdown 공식 생성 경로다. 공개된 `invoke`로 짧은 chunk를 신뢰된 Node 처리 코드에 보내고, 그 코드가 `node:fs`로 사용자가 선택한 경로에 append·flush하는 방법은 계약상 가능하다. 이번 중간 파일 검증은 실험용 IPC로 수행했다. Host의 invoke 저장과 중단 복구는 별도 확인이 필요하다. 64 kbps Opus는 한 시간에 약 28.8 MB, 두 소스를 개별 파일로 남기면 약 57.6 MB에 컨테이너 오버헤드가 붙는다. 16 kHz/16-bit mono PCM은 시간당 115.2 MB다. [플러그인 실행·저장 계약](../design/plugin-stage1-v1.md).

화자 구분은 재지 않았다. sherpa-onnx의 segmentation 경계와 speaker embedding을 이용한 diarization 경로가 있다. JavaScript Node addon과 Windows native CLI를 제공하며, 정확한 가중치의 모델 라이선스와 화자 겹침 품질은 확인이 필요하다. [sherpa-onnx diarization](https://k2-fsa.github.io/sherpa/onnx/speaker-diarization/index.html).

Whisper의 기본 번역 작업 방향은 입력 언어 → 영어다. turbo는 번역용으로 훈련되지 않았고 영어→한국어 자막은 이번에 재지 않았다. [Whisper 사용법](https://github.com/openai/whisper#command-line-usage).

### 확인 범위

다섯 후보를 한 번씩 탐색했고 SenseVoice의 표본별 4·8스레드 비교를 마쳤다. Whisper base·turbo·large-v3와 Qwen은 표에 있는 분량과 스레드까지만 결과가 있다. 자연 회의의 한영 혼용과 한국어 원거리, 그램급 기기, 내장 GPU, 녹음이 제품 앱의 실제 탭과 Host를 거치는 경로, 실시간 자막 전체 지연 및 비서 요약을 확인하지 않았다. 외부에 공개한 자료는 실험 코드와 집계·관찰이다.

## 현재 결정과 어긋나는 점

격리 캡처 변형은 [Desktop 배포 계약](../design/desktop-distribution-v1.md)의 clipboard-only 권한에 마이크·display-capture를 더하고, loopback과 임시 파일 IPC를 연결했다. [ADR-0022](../adr/0022-plugin-screen-code.md)의 실제 화면 계약과 Desktop, Host 및 SDK 구현에는 변화를 주지 않았다.

## 결론/후속

**미정.** `파일 선택 → 사람이 원음과 대조할 수 있는 회의 초안`을 먼저 검증한다면, 단일언어의 첫 후보는 SenseVoiceSmall int8와 sherpa-onnx Node다. 한국어 CER 14.3%, 영어 근접 WER 15.8~26.3%, 같은 회의 원거리 WER 30.3%였다. 39분 영어 VAD 실측 78.9초는 이 PC에서 1시간당 약 2분이다. 대상 PC가 이 조건보다 1.5~2.5배 느린 경우를 두면 **1시간 약 3~5분**이라는 계획값이 나온다. 그램급 기기의 실측·전원·발열·화상회의 동시 실행은 확인이 필요하다.

발화 분할의 추론 시간은 단일언어 자막을 시험할 여지가 있음을 보였다. 실제 입력부터 화면 표시까지의 지연과 한영 혼용 품질을 통과 기준으로 둔다. 단일언어 파일 선택형을 좁게 먼저 검증하거나, 혼용 회의 확보 후 함께 판단할 수 있다. 추천은 앞의 범위에서 시작하는 것이다. 시스템 소리 녹음 단계에는 Desktop main 권한과 사용자 선택, 화면을 닫거나 앱이 종료되는 조건에서의 저장 검증이 필요하다.

## 코드 위치

- 태그 [`spike/2026-11-30-meeting-transcription`](https://github.com/litzio/litzio/tree/spike/2026-11-30-meeting-transcription) 및 동일 이름의 스파이크 브랜치
- 마지막 커밋 [`a56c28f9a`](https://github.com/litzio/litzio/commit/a56c28f9a075cd233af0c413c3b82d9396da9c47)
- 실행 순서·가중치 출처·조건은 [SPIKE.md](https://github.com/litzio/litzio/blob/spike/2026-11-30-meeting-transcription/scripts/spike-meeting-transcription/SPIKE.md)

## 스크린샷

없음.
