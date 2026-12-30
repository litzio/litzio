import { createRequire } from "node:module";

// Use the SDK's existing parser, including its TypeScript syntax plugin.
const { parse } = createRequire(new URL("../packages/plugin-sdk/package.json", import.meta.url))("@babel/parser");
const server = "apps/editor/server/";
const blocked = new Map([
  ["fs", new Set(["readFileSync", "readSync"])],
  ["child_process", new Set(["execFileSync", "execSync", "spawnSync"])],
]);

export function checkDaemonBlockingBoundary(file: string, source: string): void {
  if (!file.startsWith(server) || file.includes("/test/") || /\.test\.[cm]?[jt]sx?$/.test(file)) return;
  const remaining = [...(exceptions[file.slice(server.length)] ?? [])];
  const { program } = parse(source, { sourceType: "unambiguous", plugins: file.endsWith("x") ? ["typescript", "jsx"] : ["typescript"] });
  const namespaces = new Map<string, Set<string>>();
  const functions = new Map<string, string>();
  for (const statement of program.body) {
    if (statement.type !== "ImportDeclaration" || statement.importKind === "type") continue;
    const names = blocked.get(statement.source.value.replace(/^node:/, ""));
    if (!names) continue;
    for (const spec of statement.specifiers) {
      const imported = spec.imported?.name ?? spec.imported?.value;
      if (!imported || imported === "default") namespaces.set(spec.local.name, names);
      else if (names.has(imported)) functions.set(spec.local.name, imported);
    }
  }

  function moduleNames(node: any): Set<string> | undefined {
    if (node?.type === "AwaitExpression") return moduleNames(node.argument);
    if (node?.type === "CallExpression" && (node.callee.name === "require" || node.callee.type === "Import")) {
      const specifier = node.arguments[0]?.value;
      if (typeof specifier === "string") return blocked.get(specifier.replace(/^node:/, ""));
    }
    return namespaces.get(node?.name);
  }

  function visit(node: any): void {
    if (node.type === "VariableDeclarator") {
      const names = moduleNames(node.init);
      if (names && node.id.type === "Identifier") namespaces.set(node.id.name, names);
      if (names && node.id.type === "ObjectPattern") {
        for (const { key, value } of node.id.properties) {
          if (names.has(key?.name) && value?.name) functions.set(value.name, key.name);
        }
      }
    }
    if (node.type === "CallExpression" || node.type === "OptionalCallExpression") {
      const { callee } = node;
      const member = callee.computed ? callee.property?.value : callee.property?.name;
      const name = moduleNames(callee.object)?.has(member) ? member : functions.get(callee.name);
      if (name) {
        const call = source.slice(node.start, node.end);
        const index = remaining.indexOf(call);
        if (index < 0) {
          const alternative = name.startsWith("read") ? "fs/promises or a read stream" : "asynchronous child_process APIs";
          throw new Error(`${file}:${node.loc.start.line}: ${name} blocks the shared daemon event loop. Use ${alternative}.`);
        }
        remaining.splice(index, 1);
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(item => { if (item?.type) visit(item); });
      else if (child && typeof child === "object" && "type" in child) visit(child);
    }
  }
  visit(program);
  if (remaining.length) throw new Error(`${file}: remove or review stale daemon exceptions: ${remaining.join(", ")}`);
}

// One entry per call, consumed once even when two expressions are identical.
const exceptions: Record<string, string[]> = {
  // 초기화 전 Desktop·daemon 소유 기록 확인
  "app-reset.ts": ['fs.readFileSync(path.join(directory, name), "utf8")'],
  // 기존 자산 전체 해시(상한 확인 없음)와 크기를 확인한 드롭 이미지 읽기
  "asset-api.ts": [
    'fs.readFileSync(fd)',
    'fs.readFileSync(file)',
    'fs.readFileSync(file)',
  ],
  // 저장한 비서 첨부 파일 전체를 읽은 뒤 이미지 검증
  "assistant-attachments.ts": ['fs.readFileSync(record.file)'],
  // 대화 색인 전체 로드와 색인 전체가 손상됐을 때의 사본 로드, 읽기 크기 제한 없음
  "assistant-conversation-index.ts": ['readFileSync(this.file)', 'readFileSync(this.backup)'],
  // 비교할 파일의 크기를 확인한 뒤 변경 내용 읽기
  "assistant-file-changes.ts": ['readFileSync(file)'],
  // 비서 설정 JSON 전체 로드
  "assistant-settings.ts": ['readFileSync(settingsFile, "utf8")'],
  // 파일별·전체 바이트 한도를 확인한 참고문헌 읽기
  "bibliography.ts": ['fs.readSync(fd, buffer, length, buffer.length - length, null)'],
  // daemon 포트·권한 설정, 프로세스 시작 식별, 잠금·인스턴스 확인. 동기 명령에 timeout 없음
  "daemon-state.ts": [
    'execFileSync(system32("whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true })',
    'fs.readFileSync(`/proc/${pid}/stat`, "utf8")',
    'fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8")',
    'execFileSync(file, args, { encoding: "utf8", windowsHide: true, env })',
    'fs.readFileSync(lock, "utf8")',
    'fs.readFileSync(lock, "utf8")',
    'execFileSync(system32("whoami.exe"), [], { encoding: "utf8", windowsHide: true })',
    'execFileSync(system32("icacls.exe"), [directory, "/inheritance:r", "/grant:r", `${user}:(OI)(CI)F`], { stdio: "pipe", windowsHide: true })',
    'fs.readFileSync(path.join(directory, "instance.json"), "utf8")',
    'fs.readFileSync(path.join(directory, "daemon.lock"), "utf8")',
    'fs.readFileSync(file, "utf8")',
    'fs.readFileSync(file, "utf8")',
  ],
  // 동기 호출 계약의 저장·미리보기 함수(문서 전체 읽기, 상한 확인 없음. 파일 미리보기는 크기 제한)와
  // 부분 저장 검증의 디스크 대조. 대조와 교정 쓰기 사이에 다른 저장이 끼지 않도록 동기로 읽음
  "document-api.ts": [
    'readFileSync(accessPath(filePath, access))',
    'readFileSync(accessPath(filePath, access))',
    'readFileSync(currentPath())',
    'readFileSync(filePath)',
    'readFileSync(accessPath(filePath, access, true))',
    'fs.readSync(descriptor, buffer, length, buffer.length - length, null)',
  ],
  // 로컬 쓰기 검증 집계와 저장 revision 읽기
  "document-local-verification.ts": ['readFileSync(this.file, "utf8")'],
  // Host가 동기로 바꿔 쓰는 Markdown·2 MiB 이하 파일의 revision 읽기. 여러 차례에 걸쳐
  // 열어 두면 Windows가 같은 프로세스의 저장·이름 변경 rename을 거절하므로 한 번에 읽음
  "document-revisions.ts": ['fs.readFileSync(target)'],
  // 문서 원문 전체 읽기, 크기 제한 없음
  "document-reader.ts": [
    'readFileSync(filePath)',
    'readFileSync(filePath)',
  ],
  // 크기를 확인한 강조 설정 읽기
  "highlight-sets.ts": ['fs.readFileSync(this.file)'],
  // 크기를 확인한 HTML 미리보기 읽기
  "html-preview.ts": ['fs.readSync(descriptor, bytes, length, bytes.length - length, null)'],
  // 설치·변경 확인 시 대상 트리의 파일을 하나씩 전부 해시
  "plugins/artifact-digest.mjs": ['readFileSync(file)'],
  // 설치할 때와 비서 환경을 준비할 때 플러그인 SKILL.md 전체 읽기
  "plugins/assistant-skills.ts": [
    'readFileSync(path.join(skillsDirectory, name, "SKILL.md"), "utf8")',
    'readFileSync(path.join(source, "SKILL.md"), "utf8")',
  ],
  // 플러그인 처리 코드 검증과 JSON 로드에 원문 전체 사용
  "plugins/plugin-host.ts": [
    'readFileSync(artifact.entry, "utf8")',
    'readFileSync(file, "utf8")',
    'readFileSync(artifact.entry, "utf8")',
  ],
  // 64 KiB 이하 아이콘 읽기
  "plugins/plugin-icon.ts": ['readFileSync(file)'],
  // 등록 목록 JSON 전체 로드
  "plugins/plugin-registrations.ts": ['readFileSync(file, "utf8")'],
  // 총량 한도를 확인한 저장소 읽기
  "plugins/plugin-storage.ts": ['fs.readFileSync(file)'],
  // 화면 번들 생성 시 manifest 전체 로드
  "plugins/screen-code.ts": ['readFileSync(path.join(directory, "litzio-plugin.json"), "utf8")'],
  // 모듈 초기화 시 내장 안내 파일 로드, 세션 비교 시 스킬 본문과 내장 제작 참조 해시
  "provider-connections.ts": [
    // 동기 환경 준비 중 제작 참조 목록 밖의 Markdown만 파일 앞의 소유 표시 길이만큼 확인
    'readSync(fd, prefix)',
    'readFileSync(new URL("./assistant/AGENTS.md", import.meta.url), "utf8")',
    'readFileSync(file)',
    'readFileSync(new URL("./assistant/litzio-guide/SKILL.md", import.meta.url), "utf8")',
    // 동기 environment()에 쓸 내장 원문을 개발 모듈 초기화 때 한 번 준비한다. 배포본은 인라인, 개발 원문은 크기 제한이 없어 커지면 초기화가 지연된다.
    'readFileSync(new URL("./assistant/litzio-timeseries/SKILL.md", import.meta.url), "utf8")',
    'readFileSync(new URL("./assistant/litzio-workflows/SKILL.md", import.meta.url), "utf8")',
  ],
  // 캐시가 없거나 만료된 Windows PATH 조회, 최대 5초 timeout 설정
  "provider-executable.ts": ['spawnSync(env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", command], { encoding: "utf8", windowsHide: true, windowsVerbatimArguments: true, timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] })'],
  // 세션 로그 앞 64 KiB 이내 확인
  "provider-session-log.ts": ['readSync(fd, bytes, 0, bytes.length, 0)'],
  // 초기화 잠금 소유자와 참여자 기록 확인
  "reset-guard.ts": [
    'fs.readFileSync(file, "utf8")',
    'fs.readFileSync(actorFile, "utf8")',
  ],
  // 시계열 캐시 재사용 판단 시 manifest 전체 읽기
  "timeseries-cache.ts": ['readFileSync(manifest, "utf8")'],
  // CSV 판별용 앞 1 MiB 이내 읽기
  "timeseries-csv.ts": ['readSync(fd, buffer)'],
  // 시계열 정의 연결표 전체 로드
  "timeseries-definition.ts": ['readFileSync(table, "utf8")'],
  // 프리셋 전체 읽기와 교체 전 revision 확인
  "timeseries-presets.ts": [
    'readFileSync(file)',
    'readFileSync(file)',
  ],
  // 정의·실행 기록 목록과 트리거 상태 로드, 파일별 읽기 상한 없음
  "workflows/store.ts": [
    'fs.readFileSync(file)',
    'fs.readFileSync(file)',
  ],
};
