# 2026-12-29 Copilot CLI의 SDK 연결

- Status: Historical
- Date: 2026-12-29 (브랜치 마지막 커밋일, KST)

## 목적

하나의 Copilot CLI를 여러 대화가 공유할 때 SDK 연결로 느린 복원과 중지 실패의 영향을 해당 대화에 가두고 기존 대화를 이어갈 수 있는지 확인했다.

## 무엇을 만들었나

Host가 설치된 Copilot CLI를 SDK로 연결하는 Windows x64 시험판을 만들었다. SDK 2.0.16과 CLI 1.0.129를 사용했다. 비교용 빌드는 SDK와 ACP를 번갈아 실행할 수 있고 두 방식은 같은 시험용 데이터를 사용한다. Ollama는 ACP로 연결한다.

## 결과·관찰

- 가짜 CLI로 느린 복원의 제한 시간이 지나도 다른 대화가 답변을 끝내고, 늦게 온 복원 결과가 새 질문에 붙지 않음을 확인했다. 중지 무응답 후 다음 질문을 새 세션에서 받는 동작도 가짜 CLI로 재현했다.
- 실제 CLI에서 응답 스트리밍, 답변 중지 후 같은 대화에 재전송, ACP 대화 복원, 재시작 후 SDK 기록 읽기를 확인했다.
- 다른 Windows PC 한 대에서는 비교용 빌드로 새 대화 두 개를 만들고, 다시 연 뒤 이어가고, ACP와 SDK를 오가며 같은 대화를 이어갔다. 소유자는 평상시 사용에서 두 방식의 차이를 느끼지 못했다. 그 PC에서는 느린 복원, 중지, 동시 답변을 시험하지 않았다.

## 현재 결정과 어긋나는 점

[ADR-0014](../adr/0014-main-agent-app-server.md)와 [비서 실행 계약](../design/main-agent-v1.md)은 Copilot CLI를 ACP로 연결한다. 시험판의 기본 연결은 SDK다.

## 결론/후속

**채택**(GitHub Copilot 공급자를 SDK로 연결. Ollama는 ACP 유지). 가짜 CLI로 느린 복원의 영향을 격리했고 다른 Windows PC에서 대화를 이어갈 수 있음을 확인해 소유자가 2026-12-29에 채택을 결정했다. 정식 구현은 [#2971](https://github.com/litzio/litzio/issues/2971)에서 main 기준으로 다시 한다.

## 코드 위치

- 태그 [`spike/2026-12-29-copilot-sdk`](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-12-29-copilot-sdk)
- 브랜치 [`spike/copilot-sdk`](https://github.com/litzio/litzio/tree/refs/heads/spike/copilot-sdk)
- 마지막 커밋 [`6eae6591ed042c0753f5aebe0ead24534971914e`](https://github.com/litzio/litzio/commit/6eae6591ed042c0753f5aebe0ead24534971914e)
- 원본 기록 [SPIKE.md](https://github.com/litzio/litzio/blob/6eae6591ed042c0753f5aebe0ead24534971914e/SPIKE.md)

## 스크린샷

없음.
