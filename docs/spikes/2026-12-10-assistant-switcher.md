# 2026-12-10 여러 비서 대화를 오가는 전환 화면 두 시안 (#2339)

- Status: Historical
- Date: 2026-12-10 (브랜치 마지막 커밋일, KST)

## 목적

폭 340~560px인 비서 패널에서 여러 대화의 상태와 제목을 구분하고 한 번 클릭으로 오가기에, 패널 안 짧은 목록(A)과 탭 줄(B) 가운데 어느 쪽이 나은지 비교했다([#2339](https://github.com/litzio/litzio/issues/2339)).

## 무엇을 만들었나

개발 서버에서만 켜지는 스위치로 비서 패널 머리 아래에 두 시안을 그리고, 화면 코드 안의 합성 대화(기본 다섯·넘침 여덟, 제목 하나는 77자)로 채웠다. Host·공급자 코드는 고치지 않았다. 행·탭을 누르면 합성 자료 안에서 선택이 바뀌고 패널 머리 제목이 그 대화 제목으로 바뀐다.

- 상태 표시(두 시안 공통, 기존 Status 부품): 나를 기다림은 경고 색 사각형, 실패는 오류 색 점, 작업 중은 진행 고리, 끝났고 안 봄은 포인트 색 채운 점, 조용함은 표시 없음.
- **A. 패널 안 짧은 목록**: 접기 단추·"전체 기록"이 있는 구역 머리 아래에 행(상태·제목·한 줄 근황)을 두고, 네 행까지 보이며 넘치면 구역 안에서 스크롤한다. 접으면 개수와 상태 요약 한 줄만 남는다.
- **B. 탭 줄**: 문서 탭 줄과 같은 모양·폭 상한·넘침 처리(가로 스크롤과 숨은 탭 메뉴)를 쓴다. 전체 제목과 근황은 hover·keyboard focus 안내에 둔다.

## 결과·관찰

브라우저 회귀 runner의 Chromium에서 합성 자료로 찍고 쟀다.

| 항목 | A 목록 | B 탭 줄 |
| --- | --- | --- |
| 패널 340에서 보이는 제목 글자(보인/전체) | 보이는 행 넷: 11/11, 6/6, 30/77, 6/6 | 온전한 탭 둘: 11/11, 6/6. 셋째부터 일부 또는 가려짐. 77자 탭은 23/77 |
| 대화록에 남는 높이 (1440×900, 패널 340) | 391px(펼침) / 571px(접음) | 575px |
| 대화록에 남는 높이 (1920×1080, 패널 560) | 571px | 755px |
| 대화 여덟 개 (패널 340) | 행 넷이 보이고 넷은 구역 안 스크롤 | 탭 둘과 셋째 일부, 나머지 여섯은 숨은 탭 메뉴 |
| 한 줄 근황 | 행에 상시 표시 | hover·focus 안내에만 |

- 실패와 끝났고 안 봄은 같은 점 모양에 색만 다르다. 어두운 테마 기본 포인트 색에서 오류 색과 포인트 색이 모두 옅은 분홍이라 거의 구별되지 않았다. 밝은 테마에서도 둘 다 붉은 계열이다. 두 시안 공통 문제다.
- A는 340px에서도 대화 넷의 제목을 거의 다 보이지만 펼치면 대화록을 184px 줄인다. 접으면 B와 거의 같다.
- B는 세로 공간을 거의 쓰지 않지만 340px에서 온전한 탭이 둘뿐이고 나머지는 메뉴를 한 번 더 거친다.

합성 자료로만 보았다. 실제 Host 상태 계산·대화 전환, Desktop 앱의 스크롤바(캡처는 headless라 스크롤바가 그려지지 않음), 키보드 이동, 영어 화면은 확인하지 않았다. A 행의 전체 제목은 hover로만 보이고 keyboard focus 안내는 없다.

캡처·비교·추천은 [#2339 댓글](https://github.com/litzio/litzio/issues/2339#issuecomment-7568832861)에 있다. 에이전트의 추천은 A다.

## 현재 결정과 어긋나는 점

- [비서 계약](../design/main-agent-v1.md#대화와-표시)은 패널 머리 제목을 "비서"로 두고 대화 전환을 기록 목록으로 한다. 시안은 머리에 선택한 대화 제목을 보이고 머리 아래에 전환 구역을 둔다.

## 결론/후속

폐기. 소유자는 A(패널 안 짧은 목록)와 B(탭 줄)가 오른쪽 좁은 패널에 대화 하나를 두는 기존 구조에 머무는 소극적인 안이라고 판단했다. 2026-12-10에 왼쪽 비서 명단, 대화 탭, 빠른 비서 전환을 갖춘 구조를 골랐다. [#2339 결정 댓글](https://github.com/litzio/litzio/issues/2339#issuecomment-7572696653)

- 비서 명단은 [#2344](https://github.com/litzio/litzio/issues/2344)에서 탐색기 아래에 두었고, [#2351](https://github.com/litzio/litzio/issues/2351)에서 활동 막대의 비서 보기로 옮겨 보관하지 않은 대화를 묶음 제목 없이 한 목록에 표시한다.
- 빠른 비서 전환은 [#2345](https://github.com/litzio/litzio/issues/2345), 종 알림은 [#2340](https://github.com/litzio/litzio/issues/2340)에서 구현했다.
- 명단 행에서 선택지 질문에 바로 답하는 작업은 [#2346](https://github.com/litzio/litzio/issues/2346), 대화 탭은 설계 [#2347](https://github.com/litzio/litzio/issues/2347)과 구현 [#2348](https://github.com/litzio/litzio/issues/2348)·[#2349](https://github.com/litzio/litzio/issues/2349)에서 다룬다.

현재 목록에서 실패와 끝났고 안 봄의 표시는 여전히 같은 점 모양에 색만 다르며, 실패 행의 근황에는 ‘실패’ 또는 ‘실패 · 사유’가 표시된다. [비서 계약의 대화와 표시](../design/main-agent-v1.md#대화와-표시)

## 코드 위치

- 태그 [`spike/2026-12-10-assistant-switcher`](https://github.com/litzio/litzio/tree/spike/2026-12-10-assistant-switcher)
- 브랜치 [`spike/assistant-switcher`](https://github.com/litzio/litzio/tree/spike/assistant-switcher)
- 마지막 커밋 [`62f65c92f33d03343442314ac20ad7035e01fed7`](https://github.com/litzio/litzio/commit/62f65c92f33d03343442314ac20ad7035e01fed7)

## 스크린샷

master에 둔 이미지는 없다. 캡처는 스파이크 브랜치의 `docs/spikes/assets/2339-assistant-switcher/`와 위 이슈 댓글에 있다.

채택한 구조를 이미지 생성으로 그린 목표 그림 세 장도 스파이크 브랜치의 같은 폴더에 있다.

- `chosen-roster-tabs-light.png`
- `chosen-roster-tabs-dark-split.png`
- `chosen-quick-switcher-dark.png`
