# 제품 용어집

- Status: Implemented
- Scope: 화면·문서·CLI·API·코드·설정 용어와 ADR-0019·0020의 플러그인 계층 개념 용어.
- Last verified: 2026-11-16 — 현재 코드·제품 목적·ADR-0019·0020·0022와 정적으로 대조. 제품 실행 검증 없음.

| 개념 | 한국어 UI | 영어 UI | 코드·API | 문서 용어 |
| --- | --- | --- | --- | --- |
| 사용자 기능 | 비서 | Assistant | `AssistantSettings`, `createAssistantHost`, `ASSISTANT`; `litzio assistant`; `/api/assistant/*` | 비서(Assistant) |
| 대화 | 대화 / 새 대화 / 대화 기록 | Conversation / New conversation / Conversation history | `AssistantConversation`, `conversationId`; 기존 공통 `id`는 맥락이 분명하면 유지 | 비서 대화; 공급자 thread/session과 구분 |
| 연결할 공급자 | AI 공급자 / 기본 AI 공급자 | AI provider / Default AI provider | `AiProvider`, `provider`, `codex`, `copilot`, `ollama` 유지 | AI 공급자(provider): 비서를 실행하는 연결 제품, 모델 제조사와 다름 |
| 모델 | 모델 | Model | `model`, 공급자 model ID 유지 | 모델; 공급자별 카탈로그 |
| 추론 강도 | 추론 강도 | Reasoning effort | `reasoningEffort` 유지 | 추론 강도; 지원 값·고정 여부는 공급자별 |
| 실행 프로세스 | 진단에서 Codex app-server / Copilot CLI | Codex app-server / Copilot CLI | `CodexAppServer`, `CopilotAcp` 유지; 공용 연결 소유자 `ProviderConnections` | 공급자 런타임 / 공급자 연결; ACP는 프로토콜 |
| 비서 도구 | 비서 도구 | Assistant tools | `create_document`, `read_document` 등 유지; 설명 상수 `ASSISTANT_INSTRUCTIONS` | 비서 도구(Host 공용 작업 호출); 외부/native 도구와 구분 |
| 권한 모드 | 권한 모드: 읽기 전용 / 즐겨찾기 폴더만(업무 흐름: 지정 폴더만) / 전체 접근 | Permission mode: Read-only / Favorite folders only (workflows: Specified folders only) / Full access | `permissionMode`; enum 값 `opened-folders`·흐름 `folders` 유지 | 권한 모드. 쓰기 범위는 파일 쓰기 경계만 지칭 |
| 스킬 | 스킬 / Codex 스킬 | Skills / Codex skills | `skills`, `SKILL.md` 유지 | 스킬: 절차·안내, 도구와 구별 |
| 서비스 프로세스 | 진단에서 백그라운드 서비스 | Background service | `daemon`, `litzio daemon ...` 유지 | daemon: 화면과 독립된 서비스 수명 |
| 작업 제공 경계 | 진단에서 Host | Host | `Host`, `hostClient` 유지 | Host: 공용 작업·HTTP 제공 경계; daemon과 동의어 아님 |
| MyST 알림 블록 | 알림 상자 | Callout | `admonition` 유지 | 알림 상자(Callout) |


## 바꾸지 않는 것

외부 제품 Codex / GitHub Copilot, Codex thread/turn, ACP session, Copilot Agent/Plan, JSON assistant role, 모델 ID·지원 값, AGENTS.md·SKILL.md, AI-Agent/AI-Model trailer는 유지한다. Accepted ADR의 당시 결정과 docs/reviews·releases·보관 브랜치는 과거 기록으로 보존한다. CLI·문서에서는 daemon을 유지하고 화면에서는 백그라운드 서비스(Background service), 상태 제목에서는 (daemon)을 병기한다. Host는 공용 작업·HTTP 경계이며 daemon과 동의어가 아니다.

## 새 문구와 이름

기능은 비서(Assistant), 연결 제품은 AI 공급자(AI provider), 모델 제조사는 실제 회사 이름으로 구별한다. 연결 제품 안내는 “연결 제품: Codex, GitHub Copilot, Ollama”이다. Ollama는 Copilot CLI로 실행하지만 GitHub Copilot과 다른 공급자다. 대화는 제품 개념이며 공급자의 thread/session과 구별한다. 사용 불가는 꺼짐이 아니다. 기능·공급자 활성화 스위치는 없다. 한국어·영어, 접근성 이름·오류·도움말을 함께 점검한다. 기술 이름은 같은 변경에서 원자적으로 바꾸며 이 표를 근거로 별도 alias나 migration을 만들지 않는다.

## 권한 모드

동작과 공급자별 매핑은 [비서 계약의 권한 모드](../design/main-agent-v1.md#권한-모드)를 따른다. 읽기 전용·즐겨찾기 폴더만·전체 접근은 사용자가 고르는 실행 권한이다. 즐겨찾기 폴더만은 쓰기 기본 범위만 좁히며 읽기 범위는 읽기 전용과 같다. 제한 권한에서도 셸은 공급자 승인 경로로 사용할 수 있다. Copilot의 승인 중개는 Codex의 OS sandbox와 같은 격리를 뜻하지 않는다. 문서 전용 Host 도구는 별도의 파일 범위를 검사한다.

현재 소스·계약의 옛 공개 이름과 화면 locales의 옛 표시 용어는 `pnpm boundaries:check`에서 검사한다. 화면 문구는 번역 값만 검사하며 외부 이름·과거 문서는 검사 범위 밖이다.

## 플러그인 계층 개념 (ADR-0019, 미구현)

[ADR-0019](../adr/0019-plugin-tiers.md)의 공식 플러그인(Official plugin)은 Litzio가 공식 공급·유지 책임을 맡는 플러그인이고, 커뮤니티 플러그인(Community plugin)은 그 책임을 맡지 않는 플러그인이다. 공급자(Publisher)는 플러그인 공급 주체, 기본 포함(Bundled)은 배포물 포함 여부다. 이는 개념 용어이며 현재 manifest 필드가 아니다. 현재 플러그인은 등록 단위 신뢰와 활성/비활성 상태를 사용한다.

## 플러그인 화면과 실행

현재 계약은 [ADR-0022](../adr/0022-plugin-screen-code.md), [실행·제작](../design/plugin-stage1-v1.md), [화면 코드](../design/plugin-screens-v1.md)를 따른다.

| 개념 | 한국어 | 영어 | 코드 |
|---|---|---|---|
| 자기 코드를 그리는 화면 | 플러그인 화면 | Plugin screen | screen |
| 외부에 공개하는 호출 | 공개 작업 | Public operation | operations |
| 일반 연결 설정 | 설정 | Settings | settingsSchema |
| Host가 보관하는 자격 증명 | 비밀값 | Secret | secrets |
| 비서에게 제공하는 지침 | 스킬 | Skill | skills |

## 업무 흐름

현재 계약은 [ADR-0025](../adr/0025-workflows.md)와 [업무 흐름 계약](../design/workflows-v1.md)을 따른다.

| 개념 | 한국어 | 영어 | 코드 |
|---|---|---|---|
| 차례로 하는 일의 정의 하나 | 흐름 | Workflow | `workflows`, `WorkflowDefinition` |
| 흐름 안의 일 하나 | 단계 | Step | `steps` |
| [흐름의 실행을 만드는 조건](../adr/0025-workflows.md#4-시작-조건) | 시작 조건 | Trigger | `triggers` |
| 흐름을 한 번 돌린 기록 | 실행 | Run | `WorkflowRun`, `runs` |

## 비서의 활성 문서 (#1360)

활성 문서는 메시지를 보낼 때 보고 있는 파일의 경로이며 내용은 저장본 기준이다. 문서 탭이면 그 문서, 플러그인 화면 탭이면 [화면이 다루는 파일](../design/plugin-screens-v1.md#화면이-다루는-파일-2236)이다. 대화 탭에서의 선택은 [비서 계약](../design/main-agent-v1.md#대화-탭-2349)을 따른다. 문서 참조 칩, 권한 scope, 대화 관찰과 문서 변경 보기·되돌리기와 구별한다.

## 단일 연결

현재 UI는 Host 등록 식별자를 고르지 않고 연결 하나를 사용한다. 세션·receipt의 client는 실제 주소에 고정되며 주소가 바뀌면 후속 요청을 거절한다. 기억·복구는 새 namespace에서 path를 사용하며 옛 Host별 자료를 자동 변환하거나 지우지 않는다. 연결과 daemon의 프로세스 수명은 다른 개념이다.
