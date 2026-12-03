# 패키저용 브랜드 설정

- Status: Implemented
- Last verified: 2026-11-16 — brand.ts·빌드 설정·현재 계약을 정적으로 대조. 제품·브라우저·패키징·설치·업데이트 실행 재검증 없음.
- Authority: [Discussion #856](https://github.com/litzio/litzio/discussions/856), [AGENTS.md](../../AGENTS.md), [Desktop 계약](../design/desktop-distribution-v1.md), [ADR-0012](../adr/0012-plugin-runtime-and-ui-contributions.md).

## 설정과 빌드

저장소 루트의 [brand.ts](../../brand.ts) 한 파일이 배포 제품의 이름과 식별자를 소유한다.
설정을 바꾼 뒤 CLI 또는 Desktop을 다시 빌드한다. 런타임 환경 변수로 브랜드를 전환하지 않는다.
공식 기본값은 한국어·영어 모두 **Litzio**다. 옛 이름을 alias로 제공하지 않는다.

| 설정 키 | 공식 기본값 / 용도 |
| --- | --- |
| `name.en`, `name.ko` | `Litzio`; 창·페이지 제목, 시작 화면, Sidebar와 번역 문구 |
| `icons.svg`, `icons.smallSvg`, `icons.darkSvg`, `icons.smallDarkSvg`, `icons.ico` | 저장소 루트 기준 원본/Windows 아이콘 경로; Editor와 패키저가 함께 사용 |
| `appId` | `io.github.litzio.litzio`; Windows 앱·NSIS 설치 식별자·CLI 소유권 |
| `appName` | `litzio`; 배포 manifest 이름, `%LOCALAPPDATA%\Programs\litzio` 기본 설치 폴더와 `litzio-updater` 캐시, 관리되는 sample 표식 |
| `executableName` | `Litzio`; EXE, uninstaller와 `Litzio-Setup-<version>.exe` |
| `protocol` | `litzio`; Desktop의 `litzio://app` origin |
| `folders.desktopData` | `litzio`; `%APPDATA%\litzio`의 설정·sample·로그·Chromium 저장소 |
| `folders.cli` | `litzio`; `%LOCALAPPDATA%\litzio\bin`의 opt-in CLI와 제거 진단 |
| `folders.shared` | `.litzio`; 공식 AI 설정과 templates의 공용 상위 폴더 |
| `cliCommand` | `litzio`; 생성 npm manifest의 bin, Desktop shim·충돌 탐지·도움말·버전 출력 |
| `storagePrefix` | `litzio`; localStorage 키와 `litzio-recovery-v3` IndexedDB |
| `defaultPluginSource` | `https://github.com/litzio/plugins/releases/latest/download/`; Host가 한 번 적용할 절대 폴더 경로 또는 HTTP(S) 폴더 주소 |
| `updates.repository` | 현재 `litzio/litzio`; 배포와 업데이트를 받는 GitHub 저장소 |
| `updates.channels.stable`, `.beta` | `latest`, `beta`; 업데이트 메타데이터 파일명. Stable/Beta의 semver 선택·다운그레이드 거부 정책은 고정 |

```powershell
pnpm install --frozen-lockfile
pnpm --filter @litzio/cli package
pnpm --filter @litzio/desktop package
```

`pnpm --filter @litzio/cli package`는 npm 배포용 CLI tarball을 만들 때만 필요하며 Desktop 빌드에는 필요 없다. Desktop 빌드가 CLI와 Editor를 직접 빌드한다.

### 기본 플러그인 배포처

공식 빌드는 공개 GitHub Release 첨부 파일을 웹 배포처에서 읽는다. 자체 웹 배포처를 지정하려면 `plugins.json`과 꾸러미를 같은 HTTP(S) 폴더 주소에 두고 그 주소를 지정한다. 공유 폴더를 미리 등록하려면 `brand.ts`의 `defaultPluginSource` 한 줄을 아래처럼 바꾸고 위의 Desktop 패키징 명령을 실행한다. UNC 예시의 역슬래시는 TypeScript 문자열에서 이스케이프한다.

```ts
  defaultPluginSource: "\\\\server\\share\\plugins",
```

로컬 폴더는 예를 들어 `"C:\\Plugins"`로 지정한다. Host가 링크를 거치지 않고 접근할 수 있는 실제 폴더 주소를 사용한다. 값은 빌드에 포함되며 별도 환경 변수는 없다. 기존 배포처 목록에도 빌드의 기본 주소가 한 번 추가되며, 사용자가 제거한 주소는 자동으로 돌아오지 않는다. 빌드 교체 시 상세 동작은 [배포처 계약](../design/plugin-stage1-v1.md#빌드에-포함하는-기본-배포처)을 따른다.

### 이미지와 개발 도구

이미지를 교체할 때 기본·small·어두운 배경용 두 SVG와 생성 ICO 경로를 설정하고 `pnpm --filter @litzio/desktop icons`를 실행한다. 16·24·32px는 small, 48·64·128·256px는 기본 SVG를 Electron Chromium으로 직접 래스터화한다. 매 크기의 luminance mask 틈을 픽셀 비교로 검사한다. 새 의존성은 없다. 원본 SVG와 생성 ICO·public favicon을 함께 커밋한다. 패키징은 커밋된 ICO를 사용한다. Editor의 상단·시작 표시는 SVG를 쓰며 Editor 테마에 맞는 원본을 고른다. 웹 favicon은 `prefers-color-scheme`을 포함한 32KB 이하의 `apps/editor/public/favicon.svg`를 우선하고 ICO를 대체로 둔다. Vite는 brand.ts 경로에서 favicon을 제공·빌드하므로 경로만 교체해도 리브랜딩된다. 공개 파일 갱신은 생성 명령이 맡는다. Paseo의 실제 자동 인식은 검사하지 않는다. 상세는 [아이콘 계약](../design/app-icon-v1.md)을 따른다.
소스 개발용 `pnpm cli`는 고정 개발 도구 진입점이며, 배포 CLI 이름은 생성 manifest에서 정한다.

## 다른 브랜드와 함께 설치

별도 빌드는 표시 이름만 바꾸지 말고 `appId`, `appName`, `executableName`, `protocol`,
`folders.desktopData`, `folders.cli`, `folders.shared`, `cliCommand`, `storagePrefix`를 모두 별도로 지정한다.
공용 설정의 상위 폴더도 달라야 한다. 설치/폴더/명령 이름에는
경로 구분자나 shell·NSIS 구문을 넣지 않고, 앱 이름·명령·프로토콜에는 단순한 ASCII 식별자를 권장한다.
지원되는 Windows 파일명과 유효한 reverse-DNS 앱 ID를 사용한다.

`updates.repository`도 자신의 배포 저장소로 바꾼다. 공식판 주소를 그대로 사용하면
업데이트가 공식 설치 프로그램을 받을 수 있다. `latest`/`beta` 메타데이터 이름은 별도
저장소에서는 공유해도 되며, 바꾼 경우 빌드·게시·읽기가 같은 설정을 사용한다.
서명된 빌드는 자신의 인증서/게시자 설정과 기존 릴리스 검증 절차도 따라야 한다.
공식판의 배포·업데이트 저장소 기본값은 `litzio/litzio`다. 호환 alias를 제공하지 않는다.

기존 `LITZIO_ASSISTANT_SETTINGS_FILE`, `LITZIO_ASSISTANT_CWD`, `--user-data-dir` 같은 명시적 운영자/테스트 경로는
기본값보다 우선한다. 두 브랜드를 의도적으로 같은 경로로 덮어쓰면 격리를 보장하지 않는다.

## 고정 내부 계약과 검증

`@litzio/*`와 공식 AI HTTP route·Desktop bridge는 제품 브랜드로 바꾸지 않는다. Core는 브랜드 설정을 import하지 않으며 문서 의미는 패키저 설정의 영향을 받지 않는다. 과거 저장소/설정을 이전하거나 정리하지 않는다.

다른 브랜드 빌드와 공식판·대체판의 동시 설치는 CI로 검증하지 않는다(#1000). 공식 Litzio의 패키징·설치·Stable/Beta 업데이트·제거 검사는 유지한다.

릴리스 artifact는 최종 해시·버전·서명 검증을 마친 `verify-release.ts`의 파일 목록을 그대로 전달한다. 설치 프로그램·blockmap·설정된 현재 채널 manifest와 `win-unpacked/`만 포함하며 `latest.yml`/`beta.yml` 고정 glob을 쓰지 않는다.
