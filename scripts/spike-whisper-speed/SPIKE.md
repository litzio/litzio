# Whisper turbo 속도 스파이크

## 질문

Python을 설치하지 않은 Windows 노트북에서 Whisper large-v3-turbo 수준의 한국어·영어·한영 혼용 전사를 어느 속도로 제공할 수 있는가. Silero VAD를 적용하면 긴 입력의 누락과 반복은 어떻게 달라지는가.

## 준비

이 코드는 Windows 계측용이다. 실행기는 모두 Windows 실행 파일이다. 계측 스크립트에만 Python, `psutil`, `rapidfuzz`가 필요하다. 자산 디렉터리는 저장소 밖에 만들고 [앞 스파이크의 공개 음성·정답 준비 절차](https://github.com/litzio/litzio/blob/spike/2026-11-30-meeting-transcription/scripts/spike-meeting-transcription/SPIKE.md)를 따른다. `en.wav`, `ko.wav`, `mixed.wav`와 대응하는 `*.ref.json`을 재사용한다.

| 자산 디렉터리의 위치 | 출처와 버전 |
| --- | --- |
| `whisper/Release/` | [whisper.cpp v1.8.6 CPU Windows x64](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.8.6) |
| `turbo.bin`, `turbo-q8.bin`, `turbo-f16.bin`, `medium-q5.bin`, `small-q5.bin` | [GGML 배포](https://huggingface.co/ggerganov/whisper.cpp/tree/main)의 `large-v3-turbo-q5_0`, `large-v3-turbo-q8_0`, `large-v3-turbo`, `medium-q5_0`, `small-q5_1` |
| `distil-f16.bin` | [distil-large-v3 GGML f16](https://huggingface.co/distil-whisper/distil-large-v3-ggml/tree/main)의 `ggml-distil-large-v3.bin` |
| `vad.bin` | [Silero VAD v6.2.0 GGML](https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin) |
| `sherpa-onnx-v*/bin/sherpa-onnx-offline.exe` | [sherpa-onnx v2.0.3](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v2.0.3) Windows x64 static MT no-tts |
| `turbo-encoder.int8.onnx`, `turbo-decoder.int8.onnx`, `turbo-tokens.txt` | [sherpa-onnx Whisper turbo ONNX](https://huggingface.co/csukuangfj/sherpa-onnx-whisper-turbo/tree/main) |
| `ct2/` | [Faster-Whisper-XXL r245.4 Windows](https://github.com/Purfview/whisper-standalone-win/releases/tag/Faster-Whisper-XXL) |
| `faster-whisper-large-v3-turbo/` | [CTranslate2 turbo 가중치](https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo/tree/main)의 모델·토크나이저 파일. 실행 시 `int8`을 지정한다. |
| 선택 Vulkan CLI | [whisper.cpp v1.8.4 Vulkan Windows 빌드](https://github.com/jiang1997/whisper.cpp-release/releases/tag/v1.8.4.1) |

## 실행

```powershell
python -m pip install psutil rapidfuzz
pwsh -File scripts/spike-whisper-speed/public-matrix.ps1 -Assets $assets -Results $numbersJsonl
python scripts/spike-whisper-speed/measure.py $assets turbo-q5 en 4 --seconds 15 --cli $vulkanCli
```

Windows 논리 CPU 목록에서 짝수 인덱스 다음 홀수 인덱스를 쓰는 affinity는 Ryzen 측정 PC의 SMT 배치에 맞췄다. 속도 실행은 사전 CPU 이용률이 3회 모두 15% 이하이고 실행 중 계측 대상 외 평균 CPU 이용률이 15% 이하일 때 채택한다. 속도는 프로세스 시작부터 종료까지 잰다. 모델 로드를 포함하고 WAV 변환과 자르기는 제외한다. 최대 메모리는 Windows에서 계측 실행기의 peak working set이고, CPU 점유는 실행기의 CPU 시간을 전체 논리 CPU 용량으로 나눈 값이다. 동시 UI 응답성은 별도 계측 대상이다.

비공개 입력은 해당 PC에서 FFmpeg로 16 kHz mono signed 16-bit PCM WAV로 변환한다. 4스레드·Below Normal로 실행하고 전사는 지정한 전사 폴더에만 남긴다. `--baseline`은 `[MM:SS]` 형식의 기존 20분 출력이고 `--reference`는 시간 헤더가 있는 A의 참고 전사다. 기준 출력 비교에는 `--compare-seconds 1200`을 사용한다. 지정 구간은 시작 시각이 그 범위에 들어오는 세그먼트의 글자·단어만 센다.

```powershell
python scripts/spike-whisper-speed/measure.py $assets turbo-q5-vad A 4 --private-wav $localWav --transcripts $localOutputs --baseline $localBaseline --reference $localReference --compare-seconds 1200
```

## 결과와 한계

직접 측정한 Q5_0 CPU 기준은 공개 영어 60초에서 4스레드 44.63~45.87초, 8스레드 33.64~34.86초였다. Q8_0은 각각 33.84~34.59초, 25.09~25.34초였다. 같은 영어 입력에서 WER은 모두 38.71%였고, 공개 한국어 CER은 Q5_0 12.21%, Q8_0 16.36%였다. 전체 조합·회차 표와 공개 인텔 벤치마크는 [스파이크 문서](https://github.com/litzio/litzio/blob/master/docs/spikes/2026-11-30-whisper-speed.md)에 둔다.

비공개 실제 회의 표본 2개(영어 온라인, 한국어 회의실)를 turbo Q5_0+Silero VAD, 4스레드로 전체 전사했다. 이전 출력이 비었던 지정 구간에는 시간 범위 안에 완전히 들어오는 세그먼트 기준 152자·38단어가 생겼다. 공개 표본의 VAD 전후 오류율은 영어 WER 38.71% → 51.61%, 한국어 CER 12.21% → 14.06%, 혼용 MER 50.19% → 29.73%였다. 대상 인텔 GPU와 실시간 자막 지연은 미측정이다.

## 현재 결정과 어긋나는 점

없음. 독립 실행기로 전사 추론만 확인했다. 제품 녹음·권한·저장 경로는 [앞 스파이크의 기록](https://github.com/litzio/litzio/blob/master/docs/spikes/2026-11-30-meeting-transcription.md)을 따른다.

## 추천

Windows whisper.cpp turbo Q5_0을 기본 모델로 두고, Vulkan과 CPU 실행 경로를 비교한다. 누락이 의심되는 구간의 보조 재전사에 Silero VAD를 검토한다. Iris Xe Vulkan 공개 실측 환산 약 13~22분, Core Ultra OpenVINO GenAI 공개 실측 환산 약 7분, CPU Q5_0 계획값 약 50~115분이다. 각 수치는 음성 1시간 기준이며 대상 기기의 실측은 미정이다.
