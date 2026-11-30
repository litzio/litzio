# 긴 문서 보기의 스크롤 배치 비용

## 질문

문서 가져오기 대조 화면의 문서 보기에서 한꺼번에 배치하는 범위를 CSS로 줄일 수 있는가. 화면 밖 블록에 대해서도 좌표를 제공하는 기존 동작과 함께 쓸 수 있는가.

## 재현

1. 기준 커밋은 `c72b5c8a2`다. 이 브랜치에서 `pnpm install --frozen-lockfile` 뒤 `pnpm --filter @litzio/cli build`를 실행한다. 기준과 실험은 같은 production HTTP 빌드를 사용한다. 별도 Host 데이터와 작업 폴더를 준비하고 문서 가져오기 플러그인의 [PR #105](https://github.com/litzio/plugins/pull/105) 최종판을 복사해 설치한다.
2. 원본 PDF와 이미 변환된 문서·대응 자료를 작업 폴더에 복사한다. 변환 문서는 작업 폴더의 하위 폴더에 둔다. Host 주소를 `SPIKE_ORIGIN`, 변환된 Markdown 파일의 절대 경로를 `SPIKE_DOCUMENT`, 별도 결과 폴더를 `SPIKE_RESULTS`에 넣는다. 이 명령은 격리한 Host 전용이다. 지난 실행의 브라우저 프로필은 재사용하며 이 Host 주소의 테스트 UI 상태를 초기화한다.
3. 빌드가 끝나고 CPU가 한가할 때 `node spikes/document-view-layout-cost/measure.mjs compare`를 실행한다. Chrome 1920×1080, DPR 1, 훑어보기 배율 50%, 개요 닫힘, 함께 스크롤 켬이다. 원본에서 600px 휠 입력을 16ms 목표 간격으로 보낸다. Playwright가 한 휠을 보내는 데 16ms보다 오래 걸리면 다음 휠도 늦어진다.
4. 같은 명령의 `diagnose` 모드는 4,800px 동안 배치 무효화와 호출 스택을 추적한다. 전체 무효화 이벤트를 기록하면서 완주하면 Chrome의 추적 버퍼가 중간에 찰 수 있다. `editor`는 본체 Read와 Edit에서 같은 문서를 잰다. `check`는 대조 화면에서 높이·이동·찾기·연결 띠를, `editor-check`는 합성 문서에서 인쇄·강조 세트·교차 참조·선택·입력을 검사한다. PDF 텍스트 확인에는 `pdftotext`가 필요하다.
5. `node spikes/document-view-layout-cost/summarize.mjs <trace.json>`으로 첫 휠에서 완주까지의 메인 스레드 Layout을 집계한다. JSON, trace, PDF는 로컬 결과 폴더에만 둔다.

`SPIKE_BUILD_LOG`에는 외부 빌드 감시기가 기록한 Unix epoch 밀리초를 한 줄에 하나씩 줄 수 있다. CPU가 낮은 구간을 기다리고 빌드와 겹친 회차를 다시 잰다. `SPIKE_RESUME=1`은 같은 결과 폴더에서 이미 끝난 회차를 건너뛴다.

## 실험 범위

- A는 문서의 최상위 블록에 `content-visibility: auto`와 `contain-intrinsic-block-size: auto 40px`를 준다. 스크롤 방향인 높이만 추정하며, Chrome이 배치한 뒤에는 기억한 높이를 사용한다.
- B는 같은 블록에 `contain: layout style`을 준다.
- C는 문서 보기에서 커서에 붙는 오버레이 위치가 필요한 경우에만 `host.getBoundingClientRect()`를 읽고, 한 렌더에서 그 값을 공유한다. 이 변경은 계측의 C 조건에서만 켜진다.
- CSS는 화면 매체에서만 주입한다. 대조 화면에서만 성능을 비교하고, 본체는 CSS 없는 Read·Edit를 참고 측정한다. 본체에 CSS를 적용한 경우는 별도 합성 문서로 동작을 확인한다.

## 현재 결정과 어긋나는 점

ADR-0001의 단일 Tiptap/ProseMirror 상태를 사용한다. 기존 문서 보기 계약은 보이는 블록의 실제 위치를 알려 주고, 연결 띠와 이동은 그 위치를 사용한다. A는 아직 배치하지 않은 블록의 높이를 추정값으로 바꿀 수 있으므로 현재 좌표 계약의 충족 여부를 별도로 검증해야 한다.

## 결과와 추천

138쪽 대조 화면에서 조건마다 세 번, 움직이는 원본에서 80,047px를 완주했다. 기준에서 150ms 초과 프레임 간격은 40 / 35 / 52회였다.

| 조건 | Layout 합계 중앙값 | 150ms 초과 프레임 간격 | 완주 중앙값 |
| --- | --- | --- | --- |
| 기준 | 4.312초 | 40 / 35 / 52 | 28.10초 |
| A | 3.610초 | 35 / 31 / 47 | 28.85초 |
| B | 4.369초 | 47 / 38 / 60 | 31.15초 |
| C | 4.015초 | 36 / 34 / 60 | 27.97초 |

PDF.js의 `addNativeFontFace` 이후 Chrome이 `Fonts changed`로 문서 루트와 오른쪽 문서 보기를 무효화했다. 문서 보기 렌더 중의 좌표 읽기와 PDF.js의 `resetCtxToDefault`에서 동기 배치가 관측됐다. C의 JavaScript 호출 안 Layout 중앙값은 0.870→0.255초였다. 브라우저 렌더 단계에서도 문서 전체 배치가 발생했다.

A는 우측 scrollHeight가 68,054→68,290px로 바뀌었고 검색 첫 결과가 500ms 뒤에도 영역 밖에 남았다. 점검한 개요 이동, 연결 띠와 양방향 스크롤은 네 조건에서 작동했다. 합성 문서에서 본체 목차, 교차 참조, 앱 찾기, 강조 세트, 출력된 PDF 문구, 선택·커서·CDP 한글 조합·실행 취소를 확인했다. Chromium 찾기 엔진은 `window.find()`로 확인했다. Desktop 인쇄 대화상자, 실제 IME, 늦게 도착하는 리소스의 여러 조건과 모든 화면 밖 셀의 정렬은 미확인이다.

같은 문서의 본체 Read·Edit 각 세 회차는 150ms 초과 프레임 간격이 0회였다. A·B 적용은 보류를 권한다. C의 스크롤 체감 개선은 일관되지 않았다. PDF 글꼴 등록의 영향 범위를 줄이는 실험으로 다음 판단 근거를 마련할 수 있다.
