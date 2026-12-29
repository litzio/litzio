# ADR-0014: Host가 소유하는 비서 공급자 연결

- Status: Accepted
- Decision date: 2026-11-02
- Last verified: 2026-11-16 — 현재 계약·코드와 삭제된 기능의 잔재를 정적으로 대조했다. 제품·브라우저·Desktop·AI 실행 재검증 없음.
- Authority: [#2983 Ollama SDK 연결](https://github.com/litzio/litzio/issues/2983), [#2971 Copilot SDK 연결](https://github.com/litzio/litzio/issues/2971), [#931 소유자 결정](https://github.com/litzio/litzio/issues/931), [#967 최소 버전](https://github.com/litzio/litzio/issues/967), #1053·#1091 공급자 추가와 선택.
- Partially supersedes: [ADR-0013](0013-ai-agent-task-service.md)의 상주 비서 도입 시 전용 Codex 홈을 만드는 조건.
- Partially superseded by: [ADR-0017](0017-bundled-client-and-official-ai.md)의 공식 AI·daemon 수명, [ADR-0021](0021-general-agent-assistant.md)의 직접 편집·권한·전용 도구 기준.

## 남아 있는 결정

1. Host가 비서 공급자 프로세스와 연결을 소유한다. Codex는 app-server, GitHub Copilot과 Ollama는 공식 Copilot SDK로 연결한다. 브라우저가 공급자 프로세스를 직접 시작하지 않는다.
   사용자가 설치한 Copilot CLI를 공급자별로 한 개씩 띄워 해당 공급자의 여러 대화가 공유한다. Ollama는 세션마다 사용자가 고른 서버와 모델만 추론에 쓰며 GitHub 로그인이 필요 없다. 한 대화의 제어 요청이 늦어 다른 대화까지 중단되지 않도록 요청과 중지 확인의 기한을 대화별로 둔다.
   화면과 실행 소유권을 분리한다. 현재 수명은 ADR-0017의 daemon을 따른다.
2. Codex는 사용자의 기존 로그인·설정·지시문·세션을 재사용하며 별도 CODEX_HOME이나 사용자 설정 사본을 만들지 않는다.
   평소 Codex 사용과의 연속성을 유지하고 두 번째 로그인을 피한다.
3. 비서 작업 폴더는 앱 데이터의 `assistant` 폴더에 둔다. 제품 지시문과 사용 안내 스킬도 여기 제공한다.
   여러 폴더를 한 창에 여는 구조에 맞고 사용자 폴더에 임시 파일을 쌓지 않는다. 유지 이유와 재검토 기준은 ADR-0021 결정 6을 따른다.
4. Codex 최소 버전은 0.141.0이다. 사용하는 app-server 계약을 모두 갖춘 첫 버전을 기준으로 하며 필요한 계약이 바뀔 때만 올린다.
   최소 버전에서 모든 계정·모델의 실제 대화 성공을 보장한다는 뜻은 아니다.
5. Copilot을 비서 대화의 공급자로 제공하며 Agent·Plan을 선택할 수 있다. 전체 접근 여부는 별도 권한 설정으로 고른다.
   공급자 모드와 권한 선택을 구분한다.

## 대체 관계와 현재 동작

권한 매핑·모델 선택 시점·질문·대화 재개·도구의 현재 동작과 한계는 [비서 계약](../design/main-agent-v1.md)에 둔다.
