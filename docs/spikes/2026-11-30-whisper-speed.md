# 2026-11-30 Whisper turbo 전사 속도와 VAD

- Status: Historical
- Date: 2026-11-30 (KST)
- 결론: **미정**
- Scope: 오프라인 Windows 음성 전사 실행기 비교와 Silero VAD 검증. [스파이크 정책](README.md)을 따른다.

## 목적

Python이 없는 인텔 내장 그래픽 노트북에서 Whisper large-v3-turbo 수준으로 한 시간 회의를 전사하는 데 걸릴 시간을 추정했다. [앞 스파이크](2026-11-30-meeting-transcription.md)의 세 공개 표본과 VAD 전후를 비교했다.

## 무엇을 만들었나

Windows 실행기를 반복 호출해 경과 시간·메모리·CPU 점유와 전사 오류율을 집계하는 스크립트를 만들었다. 비공개 실제 회의 표본 2개(영어 온라인, 한국어 회의실)는 로컬에서 처리했다. 재현 절차와 가중치 출처는 [스파이크 실행 안내](https://github.com/litzio/litzio/blob/refs/tags/spike/2026-11-30-whisper-speed/scripts/spike-whisper-speed/SPIKE.md)에 둔다.

## 결과·관찰

### 환경과 집계

Windows 11 Pro 빌드 26200, 균형 조정 전원 구성, AMD Ryzen 5 5600X(6코어·12논리), RAM 32 GiB, RTX 3070 Ti. 인텔 내장 그래픽은 없다. CPU 계측은 엔진 스레드와 프로세스 affinity를 4·8개 논리 CPU로 맞췄다. 사전 전체 CPU 이용률 1초 관측 3회와 실행 중 대상 프로세스 외 평균 CPU가 각각 15% 이하여야 속도 회차로 채택했다. GPU는 공개 음성으로 실행 경로만 확인했다.

같은 AMI 영어 첫 60초로 조합마다 4·8스레드에서 유효 회차 두 번을 목표로 했다. 시간은 Windows 실행기 시작부터 종료까지며 모델 로드를 포함한다. OS 파일 캐시는 그대로 두었고 WAV 변환은 계측 구간 밖이다. 정확도는 한국어 KCSC·한영 혼용 HiKE 각각 첫 90초와 영어 성능 측정 입력에서 확인했다. CER은 영숫자 문자, WER은 아포스트로피를 뺀 영숫자 단어, MER은 한글 음절과 연속 영문·숫자 토큰의 편집 거리 비율이다. 정답은 자른 구간 안에서 끝난 주석을 사용했다. 입력 절단점과 주석 경계의 차이는 오류율에 포함될 수 있다. 출처와 라이선스는 [앞 스파이크의 표본 설명](2026-11-30-meeting-transcription.md#표본)을 따른다.

whisper.cpp v1.8.6은 greedy 1, fallback 끔, 창 사이 텍스트 문맥 초기화, flash attention 기본값으로 실행했다. VAD는 Silero v6.2.0, 무음 300 ms, 음성 최대 25초, padding 100 ms를 사용했다. whisper.cpp 혼용 `auto`는 구간별 언어 전환을 지시하지 않는다. sherpa-onnx는 25초 고정 구간을 한 프로세스에서 순서대로 받았다. CTranslate2는 Faster-Whisper-XXL Windows 실행기를 CPU int8, beam 1, VAD 끔으로 호출했다. 엔진 간 분할과 디코딩 차이가 결과에 함께 반영된다.

### 공개 표본 실측

| 조합 | 모델 MB | 영어 4스레드 초/분 (회차) | 영어 8스레드 초/분 (회차) | 최대 working set MiB | 영어 속도 회차 4스레드 CPU 점유 |
| --- | ---: | ---: | ---: | ---: | ---: |
| turbo Q5_0 | 574.0 | 45.87 / 44.63 | 34.86 / 33.64 | 747.4 | 32.0~32.1% |
| turbo Q5_0 + Silero | 574.9 | 15.54 / 15.29 | 11.54 / 11.54 | 758.9 | 31.1~31.5% |
| turbo Q8_0 | 874.2 | 34.59 / 33.84 | 25.09 / 25.34 | 1033.6 | 31.6~31.8% |
| turbo f16 | 1,624.6 | 37.85 / 37.85 | 28.86 / 28.59 | 1756.2 | 31.7~31.8% |
| medium Q5_0 | 539.2 | 19.30 / 19.05 | 14.30 / 14.30 | 841.8 | 31.5~31.9% |
| small Q5_1 | 190.1 | 11.79 / 11.03 | 8.53 / 8.78 | 367.8 | 30.3~31.9% |
| distil-large-v3 f16 | 1,519.5 | 37.09 / 38.10 | 28.35 / 28.60 | 1632.9 | 31.5~31.6% |
| sherpa-onnx turbo int8 | 약 1,036 | 16.31 / 16.07 | 16.59 / 16.33 | 2200.4 | 28.6~28.7% |
| CTranslate2 turbo int8 | 약 1,622 | 유효 측정 없음 | 27.86 (1회) | 2236.5 | — |

| 조합 | 영어 WER | 한국어 CER | 혼용 CER / WER / MER |
| --- | ---: | ---: | ---: |
| turbo Q5_0 | 38.71% | 12.21% | 35.85% / 38.46% / 50.19% |
| turbo Q5_0 + Silero | 51.61% | 14.06% | 22.64% / 26.57% / 29.73% |
| turbo Q8_0 | 38.71% | 16.36% | 36.01% / 38.46% / 49.81% |
| turbo f16 | 38.71% | 16.36% | 36.32% / 38.46% / 50.19% |
| medium Q5_0 | 95.16% | 11.06% | 32.55% / 38.46% / 46.72% |
| small Q5_1 | 66.13% | 11.98% | 37.42% / 49.65% / 49.81% |
| distil-large-v3 f16 | 46.77% | — | — |
| sherpa-onnx turbo int8 | 69.35% | 56.91% | 82.23% / 86.71% / 109.27% |
| CTranslate2 turbo int8 | 40.32% | 15.90% | 38.05% / 39.86% / 56.76% |

CTranslate2를 제외한 8개 조합은 스레드별로 유효 2회였다. CTranslate2 속도는 4스레드 유효 회차 없음, 8스레드 유효 1회다. 한국어와 혼용은 각 1회 품질 확인이며 이 표에서는 해당 입력의 속도를 비교하지 않았다. CPU 부하로 제외된 시도는 79건이며, 시작 전 부하 초과로 미실행한 시도도 포함한다. 오류율은 삽입까지 포함해 100%를 넘을 수 있다.

Q8_0은 여기서 Q5_0보다 영어 속도가 약 25% 빠르고 영어 WER은 같았다. 한국어 CER은 4.15%p 올랐다. small과 medium은 짧은 한국어 표본에서 Q5_0과 비슷한 CER을 보였으나, 이 영어 표본에서는 각각 WER 66.13%, 95.16%였다. distil-large-v3는 영어 모델이다. ONNX 결과는 25초 고정 분할을 포함한 조합의 품질이다. [distil-large-v3 모델 카드](https://huggingface.co/distil-whisper/distil-large-v3).

### VAD와 긴 입력

비교 기준은 기존 Q5_0 출력과 같은 첫 20분이다. 기준 출력은 초 단위 시작 시각만 있어서 이 비교에는 세그먼트 시작 시각을 사용했다. 10초 이상 시작 시각 간격에는 긴 정상 발화가 포함될 수 있다. 새 출력의 전체 무출력 간격은 직전 세그먼트 끝부터 다음 시작까지다. 반복 수는 인접한 정규화 세그먼트가 같을 때만 센다.

| 표본 | 기존 Q5 대비 첫 20분 불일치 | 첫 20분의 10초 이상 시작 간격 | 첫 20분 인접 반복 | 19:30~20:00 한 단어 세그먼트 | VAD 전체 세그먼트 / 10초 이상 무출력 / 인접 반복 |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | WER 10.84% | 46 → 52 | 1 → 1 | 10 → 0 | 359 / 9 / 3 |
| B | CER 20.08% | 24 → 14 | 0 → 0 | 1 → 0 | 583 / 0 / 0 |

A의 10:26~10:54 구간은 기존 Q5에서 해당 범위에 시작한 세그먼트 기준 **0자·0단어**였고, VAD 적용 후 **152자·38단어**가 시간 범위 안에 완전히 들어왔다. 시작 시각만으로 세면 **276자·65단어**이며 경계를 걸치는 텍스트가 포함될 수 있다. 글자 수는 영숫자 문자만 세었다. 참고 전사 대비 A의 첫 20분 WER은 Q5 17.40%, VAD 16.38%였고, VAD 전체 WER은 17.52%였다. B는 Q5와의 불일치만 계산했다.

A 전체 전사에서 가장 긴 무출력은 15.52초였고 B에서는 5.06초였다. 첫 20분의 시작 간격 수는 VAD에서 늘었으므로 이 집계로 전체 누락 감소를 판단하기 어렵다. A의 지정 구간은 문자·단어 수로만 확인했다. 종료 경계의 짧은 세그먼트 변화에는 입력을 20분에서 자른 기준과 전체 파일을 사용한 새 실행의 차이도 반영된다.

전체 전사의 4스레드 프로세스가 사용한 CPU는 전체 12개 논리 CPU 용량의 25.5~31.5%, 최대 working set은 약 1.08~1.15 GiB였다. 이 두 실행에는 동시 작업 부하가 있었고 경과 시간은 음성 1분당 29.36~35.32초였다. 노트북에서 화상회의·편집 동시 사용의 응답성은 따로 재야 한다. B 출력에는 UTF-8 대체 문자 1개가 있었다.

### 실행 파일과 자원

whisper.cpp CPU Windows 릴리스 ZIP 4.1 MB, CLI와 DLL 네 개 합계 2.46 MB다. Q5_0 모델 574.0 MB와 Silero 0.89 MB를 함께 풀면 약 577.4 MB다. MP3·M4A 입력용으로 검증한 별도 FFmpeg 실행 파일을 더하면 약 665 MB다. 이미 로컬 WAV를 공급할 수 있다면 FFmpeg 크기는 제외된다. 사용자 PC에 Python은 필요 없다.

sherpa-onnx turbo int8 가중치 합계는 약 1.04 GB다. 실험에 사용한 Windows x64 static no-tts 배포본은 압축 250.9 MB이며 여러 도구를 포함한다. 단독 오프라인 실행 파일은 19.9 MB다. Faster-Whisper-XXL r245.4는 압축 1.42 GB, 풀면 4.71 GB다. 실험에 쓴 CTranslate2 모델과 토크나이저는 약 1.62 GB를 추가한다. XXL은 Python 런타임을 묶어 별도 설치 없이 실행했다. CTranslate2는 C++ Whisper 모델 API도 제공한다. 재배포 권리와 더 작은 C++ 패키지는 확인이 필요하다. [sherpa-onnx 모델](https://huggingface.co/csukuangfj/sherpa-onnx-whisper-turbo), [Faster-Whisper-XXL](https://github.com/Purfview/whisper-standalone-win/releases/tag/Faster-Whisper-XXL), [CTranslate2 C++](https://opennmt.net/CTranslate2/installation.html#c).

RTX 3070 Ti에서는 whisper.cpp v1.8.4 Windows Vulkan CLI가 `Vulkan0` 백엔드를 선택하고 공개 영어 15초의 JSON 결과를 생성했다. 재현에 사용한 ZIP은 37.8 MB이며 ZIP을 풀면 CLI 단독 61.9 MB, 서버를 포함해 123.9 MB다. 같은 Q5_0·VAD 파일을 사용할 때 CLI와 모델 합계는 약 637 MB다. 대상 인텔 GPU의 호환성·속도에는 외부 근거만 사용했다. [Vulkan 빌드](https://github.com/jiang1997/whisper.cpp-release/releases/tag/v1.8.4.1).

### 공개된 인텔 가속 측정

| 출처의 장치와 실행기 | 출처의 실측 | 60분으로 단순 환산 |
| --- | --- | ---: |
| Core Ultra 7 265U 내장 GPU, OpenVINO GenAI turbo int8 | 포르투갈어 다화자 회의 7분 26초 → 54초. 첫 GPU 컴파일 약 40초, 캐시 로드 약 4초를 별도 보고. | 약 7.3분 |
| 같은 Core Ultra 7 265U CPU, faster-whisper turbo int8 | 같은 입력 → 약 7.7분 | 약 62분 |
| Intel Core Ultra 계열, OpenVINO turbo GPU | LibriSpeech 평균 RTF 0.110. 공개 표에 세부 SKU가 없다. | 약 6.6분 |
| Core i7-13700H Iris Xe, Windows whisper.cpp Vulkan turbo f16 | 포르투갈어 11분 → 145초 | 약 13.2분 |
| Iris Xe TGL GT2, Linux whisper.cpp Vulkan turbo f16 | 독일어 5분 → 111초. CPU 4스레드는 408초. | Vulkan 약 22.2분, CPU 약 81.6분 |
| Intel Iris Xe, whisper.cpp Vulkan, large-v3 Q5_0 | JFK 11초 → 12.7초. CPU 8스레드는 40.6초. | 모델과 입력이 달라 turbo 회의 환산 보류 |
| UHD 630, Linux whisper.cpp OpenVINO 인코더, small.en | JFK 11초 → 전체 4.00초·인코더 1.96초. 기본 CPU는 전체 4.68초·인코더 3.41초. | 모델과 입력이 달라 turbo 회의 환산 보류 |

[Core Ultra 7 265U 측정 원문](https://github.com/ObscureAintSecure/TalkTrack/issues/131), [Core Ultra LibriSpeech 측정](https://github.com/mazzonelorenzo1/audio-models-testbench#-speech-to-text-stt-benchmark), [Windows Iris Xe turbo 측정](https://github.com/abajur-ai/whisper-fogo#o-motor-15), [Linux Iris Xe turbo 측정](https://qed.informatom.com/blog/2026-10-28-interlude-whisper/#measured-on-the-laptop), [Iris Xe large-v3 Vulkan 측정](https://github.com/giobatt/whisper-gpu-benchmarks#benchmark-results), [UHD 630 OpenVINO 인코더 측정](https://github.com/Blissful/whisper-turbo#benchmarks).

whisper.cpp의 `WHISPER_OPENVINO`는 인코더 경로다. 265U 결과의 OpenVINO GenAI `WhisperPipeline`은 별도 실행기이며 결과를 whisper.cpp 인코더 가속의 성능으로 환산할 수 없다. Iris Xe 보고의 OpenVINO 실패는 `GGML_OPENVINO` 구성에서 관찰됐다. OpenVINO GenAI는 Python 설치 없이 Node 또는 C++로 배포할 수 있다. Windows에서 `openvino-genai-node` 2026.4.1의 `ASRPipeline` import를 확인했다. 해당 npm 설치의 의존성 합계 268.1 MB와 Intel turbo INT8 가중치 828 MB를 합치면 약 1.10 GB다. 모델의 GPU 로딩·실행과 장치별 캐시 크기는 미확인이다. [whisper.cpp 인코더 API](https://github.com/ggml-org/whisper.cpp/blob/v1.8.6/include/whisper.h), [OpenVINO GenAI Node ASR 예제](https://github.com/openvinotoolkit/openvino.genai/blob/master/samples/js/automatic_speech_recognition/README.md), [Intel INT8 모델](https://huggingface.co/OpenVINO/whisper-large-v3-turbo-int8-ov/tree/main).

## 현재 결정과 어긋나는 점

없음. 독립 실행기로 전사 추론을 계측했다.

## 결론/후속

**미정.** 첫 배포 후보는 Windows용 whisper.cpp와 turbo Q5_0이다. Vulkan을 사용할 수 있는 장치에서 가속하고, CPU 경로를 함께 제공하는 구성이 같은 모델 파일을 쓸 수 있다. VAD는 긴 간격의 보조 재전사 후보로 둔다. 이 스파이크는 Q5_0+VAD 전체 실행을 검증했다. 보조 재전사 결과를 기존 전사에 합치는 흐름은 확인하지 않았다. 공개 영어 WER은 VAD에서 12.90%p 올랐고 혼용 MER은 20.46%p 내려갔다.

- **Iris Xe Vulkan.** 공개 turbo f16 결과를 1시간으로 환산하면 약 **13~22분**이다. Windows 11분 입력과 Linux 5분 입력 두 건에 근거한다. 대상 노트북의 Q5_0·한국어 회의·1시간 연속 실행은 실측 범위 밖이다.
- **Core Ultra OpenVINO GenAI.** 보고된 두 결과를 환산하면 **약 7분**이다. 265U 회의의 단순 환산은 약 7.3분이다. 호환되는 기기에서 시험할 별도 후보이며, 대상 노트북의 칩·드라이버·공유 메모리와 실제 회의의 품질을 확인해야 한다.
- **CPU Q5_0 대체 경로.** 한 시간에 **약 50~115분**을 계획값으로 둔다. 4스레드 실측에 1.5~2.5배를 적용하면 약 67~115분, 8스레드에서는 약 50~87분이다. 이전 기록의 배수를 이어 쓴 시나리오다. 데스크톱 5600X 기본 TDP 65 W와 예시 모바일 265U 기본 전력 15 W 및 이기종 코어 구조가 지속 성능 차이의 근거이며, 이 사양에서 배수 자체를 산출한 것은 아니다. [AMD 5600X 사양](https://www.amd.com/en/products/processors/desktops/ryzen/5000-series/amd-ryzen-5-5600x.html), [Intel 265U 사양](https://www.intel.com/content/www/us/en/products/sku/241859/intel-core-ultra-7-processor-265u-12m-cache-up-to-5-30-ghz/specifications.html).

**실시간 자막.** CPU 기본 경로는 입력을 따라가지 못할 수 있다. Intel GPU의 파일 처리율은 자막을 시험할 근거이며 발화 종료부터 화면 표시까지의 지연, 한 시간 지속 부하, 실제 앱과 화상회의 동시 실행은 미측정이다.

## 코드 위치

- 브랜치 `spike/2026-11-30-whisper-speed`
- 태그 [`spike/2026-11-30-whisper-speed`](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-11-30-whisper-speed)
- 마지막 커밋 [`636913945`](https://github.com/litzio/litzio/commit/6369139459306f45045d871624763ac607b10c3f)

## 스크린샷

없음.
