# Windows Desktop의 DuckDB 패키징 스파이크

- Status: Historical
- Scope: Windows x64 한 대에서 합성 CSV로 확인한 NSIS 패키지의 DuckDB 로딩, 그래프 동작과 배포 크기.

## 목적

[대용량 시계열 뷰어 시안](2026-12-12-timeseries-viewer.md)의 DuckDB를 Windows x64 NSIS 패키지에 실으면 공유 daemon에서 CSV를 열어 확대하고 커서로 구간을 잴 수 있는가? 설치 파일과 앱 파일은 얼마나 커지는가?

## 무엇을 만들었나

시안 원본은 Editor 빌드를 마친 뒤 CLI daemon을 묶는 esbuild 단계에서 실패했다. DuckDB 로더의 정적 `require()`를 esbuild가 플랫폼별로 모두 해석했다. Windows x64 환경에는 나머지 일곱 바인딩 패키지가 없었고, 설치된 x64 바인딩의 `.node` 파일도 기본 로더로 처리할 수 없었다.

CLI 빌드에서 네이티브 `require()`를 외부 참조로 남기고 빌드 플랫폼의 바인딩 패키지를 번들 옆에 복사했다. Windows에서는 `duckdb.node`와 `duckdb.dll`을 같은 디렉터리에 둔다. Desktop의 기존 `extraResources`가 이 파일을 `app.asar` 바깥의 `resources/cli/duckdb`에 담았다. 라이선스를 함께 실었으며 기존 ASAR·NSIS·업데이트 채널 설정을 사용했다.

## 결과·관찰

시안의 분기점인 [master 커밋](https://github.com/litzio/litzio/commit/4b5766dee02042f8b11140eb53e47315a4c33591)과 패키징을 수정한 시안을 같은 Windows x64 환경에서 `0.0.5-beta.5` 로컬 무서명 NSIS로 각각 빌드했다. Electron은 45.4.1, DuckDB는 2.0.1-r.1이었다.

| 항목 | 기준 | 시안 | 증가 |
| --- | ---: | ---: | ---: |
| NSIS 설치 파일 | 138,813,674 B (132.38 MiB) | 151,975,495 B (144.94 MiB) | 13,161,821 B (12.55 MiB, 9.48%) |
| 풀린 앱 파일 합계 | 399,543,828 B (381.03 MiB) | 463,420,825 B (441.95 MiB) | 63,876,997 B (60.92 MiB, 15.99%) |

- DuckDB 네이티브 패키지 디렉터리는 63,527,426 B(60.58 MiB)다. 이 중 DLL은 61,957,416 B, `.node` 파일은 1,568,256 B다. 설치 파일에서 추출한 DuckDB 파일 5개의 SHA-256이 풀린 앱과 일치했다.
- 설치 없이 풀린 앱을 격리된 프로필과 Host 데이터로 실행했다. 탐색기에서 100만 행, 25,890,026 B의 합성 CSV를 선택한 뒤 1,206 ms에 첫 그래프가 그려졌다. 휠 확대 후 약 1,000초였던 조회 폭이 약 407초로 줄고 새 표본이 그려졌다.
- 500.500초의 합성 피크를 두 커서 사이에 놓았다. 1 ms 간격의 원본과 대조한 표본 수는 190,046개였고, 측정 표의 최댓값은 합성 정답인 7.5와 일치했다. 변환본이 격리된 Host 데이터의 `cache/timeseries`에 생성됐다.
- 각 빌드를 4회씩 번갈아 실행했다. daemon 자식 생성부터 IPC 준비 응답까지 중앙값은 기준 906 ms, 시안 883 ms였으며 뚜렷한 지연 증가가 관찰되지 않았다. 변환본 없이 48,026 B CSV를 선택해 첫 그래프가 그려지기까지 시안의 중앙값은 943.5 ms였다. 기준판의 중앙값 19.5 ms는 파일 정보 창이 열리기까지의 시간이다.
- 두 빌드의 Beta 메타데이터와 blockmap이 산출물 검사를 통과했다. 배포·업데이트 단위 검사 19개 중 18개가 통과했고 채널 환경설정 보존 검사 한 건은 기준과 시안 양쪽에서 환경설정 파일 교체 중 `EPERM`으로 실패했다. 채널별 메타데이터 선택 검사는 통과했다.

### 검증하지 않은 것

실제 NSIS 설치·제거·업데이트, 서명, Stable 실물 패키지, 다른 장비·OS·아키텍처는 검증하지 않았다. 풀린 앱 파일의 크기를 쟀으므로 실제 설치 후 디스크 할당 공간과 차등 업데이트 다운로드 크기는 확인 범위 밖이다.

## 현재 결정과 어긋나는 점

배포와 공유 daemon 구조에서 추가로 어긋나는 점은 없다. [뷰어 시안](2026-12-12-timeseries-viewer.md)에서 [ADR-0015](../adr/0015-shared-host-operations.md)의 Host 공용 작업·CLI·receipt 없이 만든 임시 HTTP 경로를 그대로 사용했다.

## 결론/후속

**미정.** Windows x64 패키징 가능, 채택 여부는 [ADR(#2439)](https://github.com/litzio/litzio/issues/2439)에서 정한다.

## 코드 위치

- 태그 [`spike/2026-12-12-timeseries-desktop-packaging`](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-12-12-timeseries-desktop-packaging)
- 브랜치 [`spike/timeseries-desktop-packaging`](https://github.com/litzio/litzio/tree/refs/heads/spike/timeseries-desktop-packaging)
- 마지막 커밋 [`e0de85f8ee1d09730113abec5ac37f9f4f22112b`](https://github.com/litzio/litzio/commit/e0de85f8ee1d09730113abec5ac37f9f4f22112b)
- [실행 방법과 측정 조건](https://github.com/litzio/litzio/blob/refs/tags/spike/2026-12-12-timeseries-desktop-packaging/spikes/timeseries-desktop-packaging/SPIKE.md)

## 스크린샷

별도 캡처 없음.
