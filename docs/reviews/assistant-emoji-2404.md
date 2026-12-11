# Windows 비서 답변 이모지 재현 기록

- Status: Historical
- Last verified: 2026-12-11 — Windows Chrome과 Electron Desktop 소스 빌드 실행.
- Scope: [#2404](https://github.com/litzio/litzio/issues/2404)의 합성 답변 재현. 현재 비서 동작은 [비서 계약](../design/main-agent-v1.md)을 따른다.

커밋 `797593652873`에서 🧃 😀 ✅ 👍 🎉를 일반 문단과 인라인 코드에 넣었다. [Chrome](assets/assistant-emoji-2404/before-chrome-emoji-1440-light.png)과 [Electron Desktop](assets/assistant-emoji-2404/before-desktop-emoji-1440-light.png) 모두 다섯 문자를 컬러로 표시했다. Electron DevTools의 글리프 조회에서 두 줄 모두 운영체제의 Segoe UI Emoji를 사용했다.

신고 당시 이모지 문자와 실행 환경은 확인되지 않았다. 이 검증에서는 신고된 빈 상자가 재현되지 않았다.
