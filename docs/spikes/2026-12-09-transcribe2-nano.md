# 2026-12-09 Cohere Transcribe 2 Nano Windows CPU 전사

- Status: Historical
- Date: 2026-12-09 (KST)
- 결론: **미정**
- Scope: Windows 로컬 전사 엔진의 공개 음성 벤치마크. [스파이크 정책](README.md)을 따른다.

## 목적

Python 설치가 필요 없는 Windows 실행기에서 Cohere Transcribe 2 Nano가 회의록 플러그인 0.3.0의 Whisper large-v3-turbo Q5_0 + Silero보다 CPU 전사를 빠르게 처리하는지 확인했다. 공개 영어·한국어·한영 혼용 입력의 오류율과 40분 이상 음성의 시각 출력을 비교했다.

## 무엇을 만들었나

공개 Windows 실행기와 가중치의 SHA-256을 확인하고, 같은 공개 PCM을 처리해 시간·최대 메모리·오류율·시각을 집계하는 스크립트를 작성했다. turbo의 짧은 입력에는 [공개 회의록 플러그인](https://github.com/litzio/plugins/tree/56bc2d422876c9012750d4f1c872fcbb8d15ca2e/plugins/meeting-notes)의 구간 처리와 엔진 설정을 사용했다. [스파이크 실행 절차와 전체 표](https://github.com/litzio/litzio/blob/4b27afb568ea6c8afc29d5080db6fdb253e54b63/scripts/spike-transcribe2-nano/SPIKE.md).

## 결과·관찰

Windows 11 Pro, Ryzen 5 5600X에서 [이전 스파이크](2026-11-30-whisper-speed.md)와 같은 AMI 영어 60초를 사용했다. 4·6스레드와 CPU affinity를 맞추고 모델 로드를 포함한 유효 두 회의 중앙값을 냈다. 그램 환산은 이전 스파이크의 1.5~2.5배를 적용한 계획값이다.

| 엔진 | 4스레드, 초/음성분 | 6스레드, 초/음성분 | 4스레드 최대 MiB | 4스레드 그램 시나리오, 분/음성 1시간 |
| --- | ---: | ---: | ---: | ---: |
| Nano q4_k | 2.56 | 2.14 | 574.3 | 3.84~6.40 |
| Nano q8_0 | 3.20 | 2.67 | 995.4 | 4.80~8.00 |
| turbo Q5_0 + Silero | 15.81 | 11.72 | 751.5 | 23.72~39.53 |

RTX 3070 Ti에서 Nano q4_k의 공식 CrispASR v0.8.57 CUDA 13과 Vulkan 빌드가 동작했다. 같은 영어 60초의 1회 경과는 각각 1.95초와 15.74초였다. Iris Xe 및 MX570A에서는 실행하지 않았다. [CrispASR 릴리스](https://github.com/CrispStrobe/CrispASR/releases/tag/v0.8.57).

| 공개 표본 자동 감지 | Nano q4_k | Nano q8_0 | turbo Q5_0 + Silero |
| --- | ---: | ---: | ---: |
| AMI 영어 WER | 33.87% | 33.87% | 51.61% |
| KCSC 한국어 CER | 7.14% | 7.14% | 7.14% |
| HiKE 한영 혼용 MER | 30.89% | 27.41% | 29.73% |

HiKE 영어 고정 MER은 각각 28.57%, 27.41%, 14.29%였다. 이 표본은 읽은 클립을 붙여 만들었다. 자연 한영 혼용 회의에 대해서는 별도 품질 확인이 필요하다.

한국어 고정 조건에서 공백 포함 CER도 비교했다. HiKE 한글 열은 한글 외 문자를 구분자로 처리한 투영이다.

| 출력 | KCSC CER | HiKE 한글 CER |
| --- | ---: | ---: |
| Nano q4_k JSON | 7.97% | 25.98% |
| Nano q4_k 분할 SRT | 34.29% | 38.19% |
| Nano q8_0 JSON | 7.97% | 25.98% |
| Nano q8_0 분할 SRT | 34.29% | 37.80% |
| turbo Q5_0 + Silero JSON | 8.93% | 31.50% |

Nano가 생성한 토큰 조각을 공식 토크나이저로 디코드하면 공백을 보존한 JSON 본문과 일치했다. CrispASR v0.8.57의 `-osrt --split-on-punct -ml 110`에서 `crispasr_make_disp_segments()`가 정렬 단어를 다시 붙이며 한글 사이 공백을 없앴다. KCSC q8_0에서 분할 옵션을 빼면 SRT 공백도 보존됐다. 비공개 실제 표본에서도 같은 현상이 관찰됐다. [자막 재조립 코드](https://github.com/CrispStrobe/CrispASR/blob/328e046a018610c4ac0354b1cc0d6fe2a9694f8e/examples/cli/crispasr_output.cpp#L481-L502), [관련 강제 정렬 이슈 #465](https://github.com/CrispStrobe/CrispASR/issues/465).

AMI TS3003c 전체 42분 50초를 각각 한 번에 넘겼다. q4_k는 106.06초·972.5 MiB, q8_0은 117.06초·1,182.6 MiB, turbo는 1,402.95초·1,184.2 MiB였다. Nano 단어 시각은 42:46.28까지 이어졌고 시작 시각 역행은 없었다. 10초 이상 단어 공백 10곳 중 9곳이 공개 주석과 겹쳤다. 전체 파일을 직접 호출한 turbo에서는 인접 반복 134건이 발생했다. 현행 플러그인은 파일을 나눠 실행한다. q4_k 및 turbo 긴 실행 중 외부 CPU 평균 점유율은 짧은 속도 계측의 15% 기준을 넘었다.

Nano CPU 실행 파일·OpenBLAS·모델은 q4_k 기준 약 306 MB, q8_0은 약 527 MB다. JSON의 단어 시각이나 자막 구간을 회의록의 5분 소제목에 사용할 수 있다. 해당 CLI 호출에는 분할 진행률이 없었다. 실험용 Node에서 자식 직접 취소와 부모 강제 종료 시 실행 중인 CrispASR 자식이 종료됐다. 커뮤니티 ONNX 변환본의 정렬 그래프는 Node ONNX Runtime에서 합성 입력으로 실행했다. Node 전체 전사 경로와 실제 플러그인 연결은 미확인이다.

## 현재 결정과 어긋나는 점

제품 및 플러그인 계약과 어긋나는 사항은 없다. 실험 코드는 지정된 날짜 포함 worktree 브랜치에 두었다.

## 결론/후속

**미정.** Nano q4_k CPU는 JSON 본문의 띄어쓰기와 단어 시각을 보존하는 경로로 평가를 이어갈 후보로 둔다. 분할 SRT를 쓰려면 CrispASR의 자막 재조립이 Cohere의 단어 경계를 보존하는지 먼저 확인한다. 대상 노트북에서 속도·발열을 확인하고 자연 한영 혼용 회의에서 q4_k와 q8_0의 품질 차이를 판정해야 한다. 파일 전사 중 취소와 진행률을 제품 흐름에 연결하는 검증도 필요하다.

## 코드 위치

- 브랜치 [`spike/2026-12-09-transcribe2-nano`](https://github.com/litzio/litzio/tree/refs/heads/spike/2026-12-09-transcribe2-nano)와 주석 태그 [`spike/2026-12-09-transcribe2-nano`](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-12-09-transcribe2-nano)
- 마지막 커밋 [`4b27afb56`](https://github.com/litzio/litzio/commit/4b27afb568ea6c8afc29d5080db6fdb253e54b63), 주석 태그는 첫 계측 커밋 [`488a57803`](https://github.com/litzio/litzio/commit/488a578036178512518266cb619b2ce6ee1d34c7)을 가리킨다.

## 스크린샷

없음.
