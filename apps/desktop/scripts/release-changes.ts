import { readFileSync } from "node:fs";
import { releaseIdentity } from "../src/update-policy.ts";

/** Read only the user-facing portion of the Korean body prepared before tagging. */
export function releaseChanges(version: string, record: string): string {
  const sections = record.replaceAll("\r\n", "\n").split(/^## (?:한국어 Release 본문(?: 초안)?|게시한 한국어 Release 본문)$/m);
  const body = sections[1]?.split(/^## /m)[0] ?? "";
  // This published record predates the markers. Keep its warning and channel footer out.
  const publishedExample = version === "0.0.7-beta.1";
  const [start, end] = publishedExample
    ? ["### 다시 불러오기 전에 작성한 내용이 복구 사본에 남습니다", "0.0.6 정식판에서 이 버전을 받으려면"]
    : ["<!-- changes:start -->", "<!-- changes:end -->"];
  const from = body.indexOf(start);
  const to = body.indexOf(end);
  const markdown = body.slice(from + (publishedExample ? 0 : start.length), to).trim();
  if (sections.length !== 2 || from < 0 || to <= from || !markdown ||
      record.indexOf(start) !== record.lastIndexOf(start) || record.indexOf(end) !== record.lastIndexOf(end)) {
    throw new Error(`Missing or ambiguous user changes in v${version} Korean Release body`);
  }
  return markdown;
}

export function bundledChanges(version: string, sourceVersion: string): string {
  // Only the installer test can override the manifest version. Its synthetic versions
  // have no corresponding release body and must not display another version's notes.
  if (version !== sourceVersion) return "";
  const { tag } = releaseIdentity(`v${version}`, version);
  return releaseChanges(version, readFileSync(new URL(`../../../docs/releases/${tag}.md`, import.meta.url), "utf8"));
}
