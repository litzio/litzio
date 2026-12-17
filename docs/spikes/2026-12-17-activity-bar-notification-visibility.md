# 2026-12-17 Activity Bar 알림 가독성 시안 비교 (#2621)

- Status: Historical
- Date: 2026-12-17 (브랜치 마지막 커밋일, KST)

## 목적

알림 센터 종 배지, 설정 업데이트 점, 비서 상태 점이 잘 보이지 않는 문제를 버튼 활성화(안 A), 테마와 무관한 시그널 색(안 B), 둘의 결합(안 A+B) 가운데 무엇이 가장 명확하게 푸는지 비교했다. [DESIGN.md](../../DESIGN.md)의 차분한 톤을 해치지 않는지도 함께 보았다.

## 무엇을 만들었나

개발 서버에서만 켜지는 URL 스위치로 실제 Editor에 시안을 적용하고, 제품의 알림 센터와 Activity Bar 버튼을 그대로 그리는 비교판을 만들었다. 스위치가 없으면 master와 같다.

| 시안 | 버튼 | 점·배지 |
| --- | --- | --- |
| 현재 | 변경 없음 | 비서 점 6px, 업데이트 점 8px, 배지 굵기 500 |
| 안 A | 아이콘과 바탕을 선택·경고·위험색으로 바꿈 | 기존 색 + 공통 변경 |
| 안 B | 변경 없음 | 정보 배지·업데이트 점·비서 완료 점을 고정 시그널 색으로 바꿈 + 공통 변경 |
| 안 A+B | 안 A와 같음 | 안 B와 같음 |

- 공통 변경(A·B·A+B): 뒤 바탕과 같은 색의 2px 테두리(컷아웃), 비서 점 8px, 작업 중 원의 선 2px, 숫자 배지 최소 폭 16px·굵기 600.
- 경고·오류 배지와 비서 `확인 필요` 사각형은 모든 시안에서 기존 경고·위험색을 유지했다.
- 시그널 색은 주황을 기본 비교 대상으로 쓰고 파랑·코랄을 별도 비교판에 더했다.

| 시그널 | 라이트 | 다크 |
| --- | --- | --- |
| 주황 | `#c2410c` | `#ff922b` |
| 파랑 | `#1d5fe0` | `#5c9dff` |
| 코랄 | `#d6336c` | `#ff7096` |

## 결과·관찰

Light·Dark × Plum·Graphite 네 테마에서 1440×900 Editor와 비교판을 찍었다. 아래는 렌더링된 색으로 계산한 WCAG 대비비다. 안 B와 A+B의 값은 **주황**으로 잰 것이며, 채택한 파랑의 대비비는 이 표에 없다.

| 항목 | Light Plum | Dark Plum | Light Graphite | Dark Graphite |
| --- | ---: | ---: | ---: | ---: |
| 현재: 업데이트·완료 점과 아이콘 | 2.32 | 1.79 | 2.43 | 1.54 |
| 안 A: 점과 활성화된 아이콘 | 1.41 | 1.33 | 1.42 | 1.31 |
| 안 B(주황): 점과 아이콘 | 3.00 | 1.96 | 3.00 | 1.96 |
| 안 A+B(주황): 점과 아이콘 | 1.83 | 1.45 | 1.76 | 1.66 |
| 안 A: 정보 버튼 바탕과 막대 바탕 | 1.09 | 1.37 | 1.07 | 1.47 |
| 안 A: 경고 버튼 바탕과 막대 바탕 | 1.02 | 1.37 | 1.02 | 1.37 |
| 안 B(주황): 점과 막대 바탕 | 4.83 | 7.56 | 4.83 | 7.56 |

- **현재:** 점과 막대 바탕의 대비는 모든 테마에서 5.7 이상이다. 문제는 점이 아이콘과 붙고 색이 비슷한 데 있다. 비서 `작업 중` 원은 안으로 말풍선 선이 비쳐 원으로 읽기 어렵다.
- **안 A:** 다크에서는 알림이 있는 버튼이 뚜렷하지만 라이트에서는 바탕이 거의 보이지 않는다. 비서 완료 버튼이 열려 있는 탐색기 버튼과 거의 같아 보인다. 아이콘 색이 점 색에 가까워져 점은 현재보다 덜 구분된다.
- **안 B:** 네 테마 모두에서 점이 아이콘과 다른 색으로 떨어져 보이고 Graphite에서 개선이 가장 크다. 버튼 면을 바꾸지 않아 선택 상태와 섞이지 않는다.
- **안 A+B:** 가장 눈에 띄지만 차분한 톤에서 가장 멀고, 안 A의 선택 상태 혼동이 남는다.
- **시그널 색:** 주황은 라이트에서 경고보다 급해 보이고 다크에서 경고의 황색과 비슷하다. 코랄은 다크에서 오류 배지와 구분하기 어렵다. 파랑은 네 테마 모두에서 경고·오류와 색 계열이 다르지만 문서 링크 색, Blue 프리셋의 포인트 색과 비슷하다.

검증하지 않은 것과 한계는 다음과 같다.

- 관찰은 캡처를 본 작업자의 판단이다. 사용자가 알림을 더 빨리 알아차리는지는 재지 않았다.
- 실제 업데이트·비서 작업·플러그인 알림이 아니라 URL로 강제한 상태다.
- 파랑은 비교판에서만 찍었다. 실제 Editor 창의 안 B·A+B 캡처는 주황이다.
- Blue·Violet·Teal·Green 프리셋, 색각 이상, 고대비 모드, 100%가 아닌 화면 배율, 설치형 Desktop은 확인하지 않았다.
- hover·keyboard focus, 두 자리 이상의 알림 수, 이름을 숨긴 48px 막대는 찍지 않았고, 탭 전체 화면의 제목 줄 비서 버튼에는 시안을 적용하지 않았다.
- Editor typecheck와 캡처 시나리오만 실행했다.

## 현재 결정과 어긋나는 점

채택한 안 B를 기준으로 적는다. 계약 문서의 갱신은 [#2621](https://github.com/litzio/litzio/issues/2621)에서 구현과 함께 다룬다.

- [Visual Language의 State rules](../design/editor-visual-language-v1.md#state-rules)는 비서 상태를 6px 점으로, 비서 완료와 설정 업데이트 점을 포인트 색으로 정한다. 안 B는 비서 점의 크기와 두 점의 색을 바꾼다.
- [UI 결정표](../design/ui-decision-table-v1.md)는 정보 배지를 강조색으로, 비서 표시를 기존 토큰으로 정한다. 안 B는 새 시그널 색이 필요하다.
- [DESIGN.md](../../DESIGN.md)는 단순 안내를 포인트 색이나 위험색으로 강조하지 않고, 프리셋이 포인트 역할의 색을 함께 바꾼다고 본다. 시그널 색은 안내를 더 강조하며 프리셋을 따르지 않는 예외가 된다.

## 결론/후속

채택(안 B 파랑 시그널 색·2px 컷아웃·비서 점 8px·배지 굵기 600, [#2621](https://github.com/litzio/litzio/issues/2621)). 소유자가 캡처를 확인하고 골랐다.

- 채택 범위에는 비서 작업 중 원의 2px 선도 들어간다.
- 이유: Graphite에서 점이 아이콘에 묻히는 문제를 직접 풀고, 버튼의 선택 상태와 섞이지 않으며, 파랑은 경고·오류보다 급해 보이지 않는다. 작업자의 추천도 같았다.
- 안 A와 안 A+B는 채택하지 않았다.
- 정식 구현은 #2621에서 master 기준으로 다시 한다. 스파이크 코드는 병합하지 않는다.

## 코드 위치

- 태그: [`spike/2026-12-17-activity-bar-notification-visibility`](https://github.com/litzio/litzio/tree/spike/2026-12-17-activity-bar-notification-visibility)
- 브랜치: [`spike/activity-bar-notification-visibility`](https://github.com/litzio/litzio/tree/spike/activity-bar-notification-visibility)
- 마지막 커밋: [`e8a37b69adf7c53fec1446562daea18b0bbbaa8f`](https://github.com/litzio/litzio/commit/e8a37b69adf7c53fec1446562daea18b0bbbaa8f)
- 원본 기록: [`spikes/activity-bar-notification-visibility/SPIKE.md`](https://github.com/litzio/litzio/blob/spike/2026-12-17-activity-bar-notification-visibility/spikes/activity-bar-notification-visibility/SPIKE.md). 소유자 결정 전에 쓴 것이라 결론이 미정으로 적혀 있다.

## 스크린샷

master에 둔 이미지는 없다. 캡처는 태그 `spike/2026-12-17-activity-bar-notification-visibility`의 [`spikes/activity-bar-notification-visibility/captures/`](https://github.com/litzio/litzio/tree/spike/2026-12-17-activity-bar-notification-visibility/spikes/activity-bar-notification-visibility/captures)에 네 테마(`light-plum`, `dark-plum`, `light-graphite`, `dark-graphite`)별로 있다.

- `board-drafts-<테마>.png`: 네 시안 비교
- `board-signals-<테마>.png`: 안 B와 A+B의 주황·파랑·코랄 비교. 채택한 파랑은 여기서 본다.
- `editor-compare-<테마>.png`: 실제 Editor의 왼쪽을 네 시안 나란히 놓은 것
- `editor-<테마>-<now|a|b|ab>.png`: Editor 전체 창
