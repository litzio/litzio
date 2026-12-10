import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";

const exec = promisify(execFile);
const authoring = {
  title: "합성 회의 전사",
  inputs: [{ key: "transcript", blocks: [
    { kind: "paragraph", text: "시범 운영을 다음 주 화요일에 시작하기로 했습니다." },
    { kind: "paragraph", text: "운영팀이 월요일까지 안내 초안을 공유합니다." },
    { kind: "paragraph", text: "두 번째 점검 날짜와 담당자는 아직 정하지 않았습니다." },
  ] }],
};

export function activate({ cli, dataDirectory }) {
  if (!cli) throw new Error("The official Litzio CLI is unavailable.");
  const jobs = new Map();
  const tasks = new Set();
  const stop = new AbortController();
  async function transcribe(job, source) {
    job.state = "running";
    job.message = "합성 전사 중";
    try {
      await wait(32_000, undefined, { signal: stop.signal });
      await mkdir(dataDirectory, { recursive: true });
      const input = join(dataDirectory, `${job.id}.json`);
      await writeFile(input, JSON.stringify({ authoring }));
      stop.signal.throwIfAborted();
      const output = join(dirname(source), `transcript-${job.id}.md`);
      const { stdout } = await exec(cli.bin, [...cli.args, "create", output, "--input", input, "--format", "json"], { windowsHide: true });
      job.result = { path: JSON.parse(stdout).path };
      job.state = "succeeded";
      job.message = "합성 전사 완료";
    } catch {
      job.state = stop.signal.aborted ? "cancelled" : "failed";
      job.message = stop.signal.aborted ? "Host 종료" : "합성 전사 문서 저장 실패";
    }
  }
  return {
    status: () => ({ available: true, message: "합성 전사 가능" }),
    operations: {
      start({ path }) {
        if (!isAbsolute(path)) throw new Error("Expected an absolute input path.");
        const accepted = { id: randomUUID(), state: "queued", message: "접수" };
        const job = { ...accepted };
        jobs.set(job.id, job);
        const task = transcribe(job, path);
        tasks.add(task);
        void task.then(() => tasks.delete(task));
        return accepted;
      },
      current({ id }) {
        return jobs.get(id) ?? { id: id ?? "", state: "not_found", message: "작업 없음" };
      },
    },
    async dispose() {
      stop.abort();
      await Promise.all(tasks);
    },
  };
}
