# Desktop Beta 게시 순서

소유자가 게시를 명시적으로 지시했을 때만 한다. 절차의 원본은 CONTRIBUTING의 "다음 Stable/Beta 발행 순서"다. 이 문서는 오케스트레이터와 작업자가 나누는 일만 적는다. 다음 Stable이 `X.Y.Z`라면 Beta 버전은 `X.Y.Z-beta.N` 꼴로 쓴다.

1. **준비 PR (작업자).** 지시문은 [worker-prompt.md](worker-prompt.md)의 공통 규칙에 아래를 붙인다.
   - 직전 준비 커밋(`git log --grep "Prepare Desktop" -1`)을 그대로 본뜬다.
   - Desktop 버전, 업데이트 harness의 LIVE·PUBLISHED_BASE 쌍, CONTRIBUTING·docs 색인·Desktop 계약·`docs/test/README.md`의 현재 버전 서술을 "게시 대기"로 바꾼다.
   - `docs/releases/v<버전>.md`를 새로 쓴다. 담을 것: 게시 대기 상태, `git log --first-parent v<직전>..origin/master`의 PR을 사용자가 느끼는 변화로 요약한 표, 한국어 Release 본문 초안, 소유자가 직접 확인할 항목.
   - 오케스트레이터는 포함할 큰 변경과 PR 번호를 지시문에 미리 적는다. 플러그인 SDK가 바뀌었으면 공식 카탈로그를 다시 낼지도 적는다.
   - 태그를 만들거나 workflow를 실행하지 않는다.
2. **병합.** 최종 diff와 포함 변경·본문 초안을 직접 읽는다. 값만 바뀌면 통합 담당자가 확인할 수 있다. 업데이트 검사 로직(`update.e2e.ts`의 채널 선택·단언 분기 등)이 바뀌면 CONTRIBUTING 2단계의 릴리스 위험 기준에 따라 독립 검토를 받는다. 6절의 승인 기록으로 enqueue한다.
3. **태그와 게시 (오케스트레이터).** 병합을 `MERGED`로 확인한 뒤 진행한다.
   ```bash
   git tag v<버전> <준비 PR의 병합 커밋> && git push origin v<버전>   # 경량 태그
   gh workflow run desktop-release.yml --ref master -f tag=v<버전> -f mode=unsigned
   gh run watch <run-id> --exit-status   # 백그라운드로 걸고 알림을 기다린다
   gh release view v<버전> --json isDraft,isPrerelease,publishedAt,assets
   ```
   실패하면 Draft가 남는다. 덮어쓰거나 다시 실행하기 전에 로그로 원인을 가린다.
4. **기록 PR (새 worktree와 새 작업자).** 준비 PR이 병합되면 그 worktree는 자동으로 치워지므로 준비 작업자에게 이어서 맡기지 않는다. 지시문에 준비 PR의 병합 커밋, 공개 시각, 게시 workflow 실행 주소를 적는다.
   - 직전 기록 커밋(`git log --grep "Record Desktop" -1`)을 본뜬다.
   - 공개 시각(KST)과 자산 크기·digest를 확인한다.
   - `gh release edit --notes-file`로 Release 본문을 기록 문서의 한국어 초안으로 바꾼다. 넘기기 전에 파일이 비어 있지 않은지 보고, 바꾼 뒤 다시 읽어 확인한다.
   - 버전 서술을 "최신 공개 Beta"로 갱신하는 기록 PR을 연다. 실제 GitHub 설치·업데이트는 실행하지 않았으면 미검증으로 둔다.
5. **보고.** 공개 시각, 포함 변경, 소유자 확인 항목, 확인하지 못한 것(실제 GitHub 업데이트·SmartScreen)을 보고한다. #1986이 열려 있는 동안에는 빠른 저장 확인 건수도 함께 보고한다(`litzio local-write-statistics --host <Host 주소> --json`). 소유자의 Host가 떠 있지 않아 읽지 못했으면 그대로 말하고, 읽으려고 Host를 띄우지 않는다.
