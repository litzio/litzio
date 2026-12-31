import { nativeSource } from "../helpers/document.ts";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse, serialize } from "@litzio/core";
import { removeTestDirectory } from "../../../../test/helpers/test-directory.ts";

/**
 * Scratch fixtures for the Editor browser regressions (`apps/editor/test/*.browser.js`).
 * Scenarios use ignored `tmp/<dir>/`. The runner gives destructive file-actions
 * its own directory outside the checkout. Source files are only read.
 */
export const REPOSITORY_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const DOCUMENT_DIR = path.join(REPOSITORY_ROOT, "apps", "editor", "document");
const FIXTURE_DIR = fileURLToPath(new URL("./fixtures/", import.meta.url));

/** Committed sources the scratch files are made from. Tests never write these. */
export const SOURCE_DIRS = [DOCUMENT_DIR, FIXTURE_DIR, path.join(REPOSITORY_ROOT, "apps/editor/samples")];

function syntheticPdf(showPalette = false): Buffer {
  const palette = showPalette ? " BT /F1 24 Tf 50 525 Td (Blue  Green  Teal  Violet) Tj 0 -40 Td (Pink  Amber  Red  Gray) Tj ET" : "";
  const stream = "BT /F1 24 Tf 50 700 Td (Selectable PDF text) Tj ET q 80 0 0 40 50 600 cm /Im0 Do Q" + palette;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    ...[3, 4].map(() => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> /XObject << /Im0 7 0 R >> >> /Contents 6 0 R >>"),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    // One black CCITT Group 4 row exercises the external no-WASM decoder.
    "<< /Type /XObject /Subtype /Image /Width 8 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter [/ASCIIHexDecode /CCITTFaxDecode] /DecodeParms [null << /K -1 /Columns 8 /Rows 1 >>] /Length 7 >>\nstream\n26a280>\nendstream"];
  let output = "%PDF-1.7\n";
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(output.length); output += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = output.length;
  output += `xref\n0 8\n0000000000 65535 f \n${offsets.slice(1).map(offset => String(offset).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output);
}

type ScratchFile = { name: string; create: () => string | Buffer };

const document = (name: string): ScratchFile => ({ name, create: () => readFileSync(path.join(DOCUMENT_DIR, name)) });
const fixture = (name: string): ScratchFile => ({ name, create: () => readFileSync(path.join(FIXTURE_DIR, name)) });
const bibliography = (): string => readFileSync(path.join(REPOSITORY_ROOT, "packages/core/test/fixtures/bibliography-v1.bib"), "utf8") +
  '\n@proceedings{unsupported,title={Unapproved Proceedings},year={2024}}\n' +
  '@online{unsafe,title={<img src=x onerror=alert(1)>},organization={Lab},year={2024},url={javascript:alert(1)},urldate={2024-01-01}}\n';
function presetCsv(full: boolean) {
  const extra = "Current_sensor_output_after_temperature_compensation_channel_01";
  const rows = Array.from({ length: 301 }, (_, i) =>
    [i, Math.sin(i / 13), i / 10, ...(full ? [Math.cos(i / 7)] : [])].join(","));
  const header = full ? "Elapsed,Voltage,Seconds," + extra : "Elapsed Time,Voltage,Seconds";
  return [header, ...rows, ""].join("\n");
}

const technical = [document("technical-document.md"), document("diagram.svg")];

/** Scratch directory under `tmp/` → the files a fresh copy holds, and the scenarios using it. */
export const SCRATCH_DIRS: Record<string, { files: ScratchFile[]; scenarios: string[] }> = {
  "samples": {
    files: [
      { name: "Wave.csv", create: () => [
        "Synthetic waveform", "Series 01", "Seconds;Level;Index;State;Spare",
        ...Array.from({ length: 201 }, (_, i) => [
          (i / 10).toFixed(1), i > 80 && i < 120 ? "" : Math.sin(i / 15).toFixed(3), i, i === 16 ? "Long sample ".repeat(40) : "OK", "",
        ].join(";")), "",
      ].join("\n") },
      { name: "Full.csv", create: () => presetCsv(true) },
      { name: "Second.csv", create: () => presetCsv(true) },
      { name: "Partial.csv", create: () => presetCsv(false) },
    ], scenarios: ["timeseries-presets"],
  },
  "recordings": {
    files: [
      ...["First.test.bin", "next/Next.test.bin", "Scope.wave", "Channel.shared"].map(name => ({ name, create: () => "wave" })),
      { name: "Recording-" + "0123456789".repeat(8) + ".test.bin", create: () => "many" },
      { name: "Mixed.test.bin", create: () => "mixed" },
      { name: "Repeat.test.bin", create: () => "many" },
      { name: "Range.csv", create: () => "Elapsed,Level\n0,4\n1e20,3\n" },
      { name: "Samples.csv", create: () => "Elapsed,Level\n0,4\n1,3\n" },
      { name: "Frames.csv", create: () => "0,4\n1,3\n" },
      { name: "Names.wave", create: () => "names" },
      { name: "Standard.def", create: () => "3" },
      { name: "Extended.def", create: () => "6" },
    ], scenarios: ["timeseries-readers"],
  },
  "signals": {
    files: [
      { name: "Test.csv", create: () => "Elapsed,Voltage,Current,Reference,North,East,South,West,VoltagePeak\n0,0,1,4,1,2,3,4,5\n1,1,2,4,2,3,4,5,6\n2,2,3,4,3,4,5,6,7\n3,3,4,4,4,5,6,7,8\n4,9,5,4,5,6,7,8,9\n" },
      { name: "Range.csv", create: () => "Elapsed,Level\n0,4\n1e20,3\n" },
      { name: "Notes.csv", create: () => "Description\nText\n" },
    ], scenarios: ["timeseries"],
  },
  "metadata-popover": {
    files: [document("diagram.svg"),
      { name: "first.md", create: () => nativeSource(":::{figure}\n\n```{mermaid}\ngraph LR\n A[First block] --> B[Preview]\n```\n\nFirst caption.\n:::\n") },
      { name: "last.md", create: () => nativeSource(Array.from({ length: 30 }, (_, i) => `Context ${i + 1}.`).join("\n\n") + "\n\n:::{figure} ./portrait.svg\n\nLast caption.\n:::\n") },
      { name: "portrait.svg", create: () => '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="240" viewBox="0 0 120 240"><rect x="4" y="4" width="112" height="232" fill="none" stroke="black"/><text x="10" y="120">Preview</text></svg>' },
      { name: "cold.md", create: () => {
        const context = Array.from({ length: 16 }, (_, i) => `Context ${i + 1}.`).join("\n\n");
        return nativeSource(`# Cold media\n\n${context}\n\n:::{figure} ./portrait.svg\n\nPortrait caption.\n:::\n\n${context}\n\n` +
          ":::{figure}\n\n```{mermaid}\ngraph TD\n A[Metadata input stage] --> B[Metadata output stage]\n```\n\nMermaid caption.\n:::\n\n" + context + "\n");
      } }, { name: "properties.md", create: () => {
      const context = Array.from({ length: 16 }, (_, i) => `Context paragraph ${i + 1}.`).join("\n\n");
      return nativeSource(`# Property placement\n\n${context}\n\n` +
        ":::{figure} ./diagram.svg\n:name: placement-image\n\nImage caption.\n:::\n\n" + context + "\n\n" +
        ":::{figure}\n:name: placement-mermaid\n\n```{mermaid}\ngraph LR\n A[Input] --> B[Output]\n```\n\nDiagram caption.\n:::\n\n" + context + "\n\n" +
        ":::{table} Values\n:name: placement-table\n\n| Name |\n| --- |\n| Value |\n:::\n\n" + context + "\n\n" +
        "```{math}\n:label: placement-equation\n\nx=1\n```\n\n" + context + "\n\n" +
        "(placement-section)=\n\n## Section\n\n" + context + "\n");
    } }], scenarios: ["metadata-popover"],
  },
  "heading-folding": {
    files: [{ name: "sections.md", create: () => nativeSource(
      "# Converter notes\n\nThe converter regulates voltage.\n\n## Current limit\n\nThe current sensor reports a fault.\n\n# Verification\n\nConfirm the output voltage.\n",
    ) }],
    scenarios: ["heading-folding"],
  },
  "document-find": { files: [
    { name: "find.md", create: () => {
      const filler = (from: number) => Array.from({ length: 30 }, (_, i) => `Filler paragraph ${from + i} keeps the document long.`).join("\n\n");
      return nativeSource(`# Find document\n\nThe opening paragraph mentions alpha once.\n\n${filler(1)}\n\n## Section alpha\n\n` +
        "Alpha starts this sentence, with an [alpha link](https://example.com) and {numref}`tbl-find`.\n\n" +
        ":::{table} Measured values\n:name: tbl-find\n\n| Name | Value |\n| --- | --- |\n| cellword alpha | 1 |\n:::\n\n" +
        `전력 변환 장치의 제어 방식을 설명한다.\n\n${filler(31)}\n\nThe last alpha mention[^n].\n\n[^n]: The endnote holds endnoteword.\n`);
    } },
    { name: "large.md", create: () => nativeSource("# Large document\n\n" + Array.from({ length: 2000 }, (_, i) => i % 50 === 0
      ? `## Part ${i / 50 + 1}` : `Paragraph ${i} describes converter control and voltage regulation in block ${i}.`).join("\n\n") + "\n") },
    { name: "replace.md", create: () => nativeSource("# Converter notes\n\nThe motor limits current.\n\nA Motor starts the drive.\n\nReplace this motor before commissioning.\n\nSee Converter notes for details.\n") },
  ], scenarios: ["document-find"] },
  "highlight-sets": { files: [
    { name: "requirements.md", create: () => nativeSource([
      "# Braking requirements",
      "The controller shall limit the current. It SHALL log every fault.",
      "Marshall and shallow are other words. The operator must confirm the setting.",
      "제어기는 과전류를 차단해야 한다. 위약금 조항은 계약서를 따른다.",
      ":::{table} Limits\n:name: tbl-limits\n\n| Item | Rule |\n| --- | --- |\n| Current | The drive shall stop |\n:::",
      "```python\nshall = 1\n```",
      ...Array.from({ length: 12 }, (_, i) => `Requirement ${i + 1}: the system shall respond and must record the event.`),
    ].join("\n\n") + "\n") },
    { name: "reading.pdf", create: () => syntheticPdf(true) },
    { name: "other.md", create: () => nativeSource("# Other requirements\n\nThis document shall follow the folder default.\n") },
  ], scenarios: ["highlight-sets"] },
  "app-reset": { files: [{ name: "document.md", create: () => nativeSource("# Reset fixture\n\nLocal pending work.\n") }], scenarios: ["app-reset"] },
  "read-view": { files: [
    { name: "heading-levels.md", create: () => "---\nlitzio: 1\nnumbering:\n  headings: true\n  title: false\n---\n\n" + Array.from({ length: 6 }, (_, i) =>
      `${"#".repeat(i + 1)} ${i === 2 ? "Long heading 긴 제목의 줄바꿈을 확인하는 충분히 긴 제목 repeated words for wrapping across the available document width" : `Depth ${i + 1} 제목`}\n\n`).join("") + "Body text.\n" },
    { name: "reading.md", create: () => nativeSource("# Reading document\n\n(section-one)=\n## Section one\n\nRead this [link](https://example.com) and $x+1$. Note[^detail]. Reference {eq}`eq-one`. Citation {cite}`missing`.\n\n```{math}\n:label: eq-one\nx=1\n```\n\n:::{figure} ./diagram.svg\n:name: fig-one\n:alt: Diagram\n\nImage caption\n:::\n\n:::{table} Table caption\n:name: tbl-one\n\n| Header |\n| --- |\n| Cell |\n:::\n\n:::{figure}\n:name: fig-flow\n\n```{mermaid}\ngraph LR\n  A --> B\n```\n\nFlow caption\n:::\n\n```python\nprint('reading')\n```\n\n[^detail]: Reading preview content.\n") },
    { name: "other.md", create: () => nativeSource("# Other document\n\nIndependent editing session.\n") },
    document("diagram.svg"),
  ], scenarios: ["read-view", "heading-levels", "document-scroll"] },
  "text-mode": { files: [
    document("diagram.svg"),
    { name: "foreign.md", create: () => "# 일반 Markdown\n\n**서식이 아닌 텍스트**와 <kbd>Ctrl</kbd>\n\n| Header |\n| --- |\n| Cell |\n\n![Diagram](diagram.svg)\n\n- [x] Done\n\n$x+1$ and note[^a].\n\n[^a]: Footnote.\n" },
    { name: "notes.txt", create: () => "일반 텍스트 파일\n탭과 공백, 줄바꿈을 그대로 편집합니다.\n" },
    { name: "settings.json", create: () => '{"name": "값"}\n' },
    { name: "server.log", create: () => "a".repeat(2_097_153) },
    { name: "native.md", create: () => nativeSource("Native stays Core-backed.\n") },
  ], scenarios: ["text-mode", "document-character-count"] },
  "character-count": { files: [
    { name: "large.md", create: () => nativeSource(Array.from({ length: 5_000 }, () => "한글 문서 확인.").join("\n\n")) },
  ], scenarios: ["document-character-count"] },
  "selection-toolbar": { files: [{ name: "overlays.md", create: () => nativeSource(
    // Keep the anchor below the initial viewport even with the full-width narrow document,
    // so scrolling can place it at the bottom edge without clamping scrollTop to zero.
    "# Overlay positioning\n\n" + Array.from({ length: 14 }, (_, i) => `Opening paragraph ${i}. Ordinary document content.\n\n`).join("") +
    "Select this [linked text](https://example.com/original) near the viewport edge. Note[^detail].\n\n" +
    "## Click destination\n\nExisting reference {eq}`eq-overlay` and citation {cite}`missing`.\n\n" +
    Array.from({ length: 25 }, (_, i) => `Following paragraph ${i}. Ordinary document content.\n\n`).join("") +
    "```{math}\n:label: eq-overlay\nx=1\n```\n\n" +
    "[^detail]: A reading preview near the viewport edge.\n") }], scenarios: ["selection-toolbar"] },
  "short-fields": { files: [
    { name: "fields.md", create: () => nativeSource("# Property fields\n\n(section-one)=\n## Section one\n\nA [link](https://example.com) and $x+1$.\n\n```{math}\n:label: eq-one\n\nx=1\n```\n\n:::{figure} ./diagram.svg\n:name: fig-one\n:alt: Diagram\n\nImage caption\n:::\n\n:::{table} Table caption\n:name: tbl-one\n\n| Header |\n| --- |\n| Cell |\n:::\n\n:::{figure}\n:name: fig-flow\n\n```{mermaid}\ngraph LR\n  A --> B\n```\n\nFlow caption\n:::\n") },
    document("diagram.svg"),
  ], scenarios: ["short-field-errors", "ui-prose-wrap", "draft-notice-layout", "read-view"] },
  "assistant": { files: [{ name: "document.md", create: () => nativeSource("# Plugin boundary\n\nOrdinary editable content.\n") }], scenarios: ["assistant", "assistant-result", "assistant-history", "assistant-settings", "assistant-attachments"] },
  "caption-selection": { files: [
    { name: "selection.md", create: () => nativeSource("# Caption selection\n\nBefore.\n\n" +
      ":::{figure} ./diagram.svg\n:name: fig-a\n\n**Upper** caption alpha\n:::\n\n" +
      ":::{figure} ./diagram.svg\n:name: fig-b\n\nLower caption beta\n:::\n\nAfter pair.\n\n" +
      ":::{figure} ./diagram.svg\n:name: fig-single\n\nSingle caption gamma\n:::\n\n" +
      ":::{table} **Table** caption delta\n:name: tbl-a\n\n| Header |\n| --- |\n| Cell text |\n:::\n\nAfter table.\n\n" +
      ":::{figure}\n:name: fig-mermaid\n\n```{mermaid}\ngraph LR\n  A --> B\n```\n\n**Mermaid** caption epsilon\n:::\n\n" +
      ":::{figure}\n:name: fig-pending\n\nPending caption zeta\n:::\n\nAfter pending.\n\n```text\nCode alpha\n```\n\nAfter code.[^note-a][^note-b]\n\n[^note-a]: First endnote alpha.\n\n[^note-b]: Second endnote beta.\n") },
    document("diagram.svg"),
  ], scenarios: ["caption-selection"] },
  "table-tool-placement": { files: [fixture("table-tool-placement.md"), { name: "short.md", create: () => nativeSource("# Short settings\n\n## Section\n\nFirst paragraph.\n\n| Name | Value |\n| --- | --- |\n| A | 1 |\n") }], scenarios: ["table-tool-placement"] },
  "caption-placeholder": { files: [
    { name: "captions.md", create: () => nativeSource("# Captions\n\nBefore.\n\n:::{table}\n\n| Header |\n| --- |\n| Cell |\n:::\n\n:::{figure} ./diagram.svg\n:::\n\n:::{figure}\n:::\n\n:::{figure}\n\n```{mermaid}\ngraph LR\n  A --> B\n```\n:::\n\nAfter.\n") },
    document("diagram.svg"),
  ], scenarios: ["table-caption"] },
  "mermaid-authoring": { files: [
    { name: "diagram.md", create: () => nativeSource('# Mermaid figures\n\nBefore.\n\n:::{figure}\n:name: fig-flow\n\n```{mermaid}\ngraph LR\n  A --> B\n```\n\nSignal flow\n:::\n\n:::{figure} ./diagram.svg\n:name: fig-image\n\nImage caption\n:::\n\nSee {numref}`fig-flow` and {numref}`fig-image`.\n\nAfter.\n') },
    { name: "metadata.md", create: () => nativeSource("# Block metadata\n\nBefore.\n\n```{math}\n:label: eq-meta\nx=1\n```\n\n:::{figure}\n:name: fig-meta\n\n```{mermaid}\ngraph LR\n A --> B\n```\n\n흐름도\n:::\n\n:::{table} 측정 결과\n:name: tbl-meta\n\n| 항목 | 값 |\n| --- | --- |\n| 출력 | 1 |\n:::\n\n:::{figure} ./diagram.svg\n:name: fig-image-meta\n\n그림\n:::\n\nAfter.\n") },
    { name: "other.md", create: () => nativeSource("# Other tab\n\nOther document.\n") },
    document("diagram.svg"),
  ], scenarios: ["mermaid-authoring"] },
  "empty-elements": { files: [{ name: "empty.md", create: () => nativeSource("# Empty elements\n\n```{math}\nx\n```\n\nWrite here.\n") }], scenarios: ["empty-elements"] },
  "inline-document-settings": { files: [{ name: "short.md", create: () => nativeSource(
    "# Short settings\n\n## Section\n\nFirst paragraph.\n\n| Name | Value |\n| --- | --- |\n| A | 1 |\n") }], scenarios: ["inline-document-settings"] },
  "file-actions": { files: [
    { name: "reading.pdf", create: syntheticPdf },
    { name: "sheet.html", create: () => "<h1>Test HTML</h1>" },
    { name: "other.html", create: () => "<h1>Other HTML</h1>" },
    { name: "plot.csv", create: () => "Elapsed,Voltage,Current\n0,2,3\n1,3,4\n2,1,2\n3,5,6\n4,4,2\n" },
    { name: "이동 시험/원본/안내.md", create: () => nativeSource("# 이동 안내\n\n검증 문서입니다.\n\n:::{figure} ./그림.svg\n:alt: 예시 회로\n\n참조 확인용 그림\n:::\n") },
    { name: "이동 시험/원본/그림.svg", create: () => document("diagram.svg").create() },
    { name: "이동 시험/대상/참고.txt", create: () => "Synthetic reference." },
    { name: "nested/하위/note.txt", create: () => "Nested destination." },
    { name: "pending-rename.md", create: () => nativeSource("# Pending rename\n\nKeep the other tab.\n") },
    { name: "pending-delete.md", create: () => nativeSource("# Pending delete\n\nKeep the other tab.\n") },
    { name: "trash-target/inside.md", create: () => nativeSource("# Inside folder\n\nKeep my work.\n") },
    { name: "trash-target/image.svg", create: () => document("diagram.svg").create() },
    { name: "trash-reference.md", create: () => nativeSource(":::{figure} ./trash-target/image.svg\n\nFolder image.\n:::\n") },
    { name: "a.md", create: () => nativeSource("# File actions\n\nAlpha.\n") },
    { name: "b.md", create: () => nativeSource("# Second\n\nBeta.\n") },
    { name: "Proposal.DOCX", create: () => "Synthetic proposal" },
    { name: "race-delete.md", create: () => nativeSource("# Delete race\n\nPending.\n") },
    { name: "race-rename.md", create: () => nativeSource("# Rename race\n\nPending.\n") },
    { name: "notes.txt", create: () => "plain text" },
    { name: "README", create: () => "extensionless" },
    document("diagram.svg"),
    { name: "unused.svg", create: () => document("diagram.svg").create() },
    { name: "nested/ref.md", create: () => nativeSource("# Reference\n\n:::{figure} ../diagram.svg\n:alt: Figure\n\nCaption.\n:::\n") },
    { name: "ref.md", create: () => nativeSource("# Reference\n\n:::{figure} ./diagram.svg\n:alt: Figure\n\nCaption.\n:::\n") },
    { name: "second-ref.md", create: () => nativeSource("# Another reference\n\n:::{figure} diagram.svg\n:name: second\n:alt: Figure\n\nSecond caption.\n:::\n") },
    { name: "foreign.md", create: () => "# Ordinary Markdown\n\nInline ![Unmanaged](diagram.svg) image.\n" },
  ], scenarios: ["file-actions", "recovery-reload", "assistant-result", "file-move", "save-as"] },
  "table-caption": { files: [{ name: "caption.md", create: () => nativeSource(
    "# Table captions\n\nBefore.\n\n:::{figure}\n:name: fig-a\n:::\n\n" +
    ":::{table} **Results** with {numref}`fig-a`, {cite:p}`alpha` and $x^2$\n:name: tbl-a\n\n| Header |\n| --- |\n| Cell |\n:::\n\nAfter.\n") }], scenarios: ["table-caption"] },
  "file-preview": { files: [
    { name: "reading.pdf", create: syntheticPdf },
    { name: "broken.pdf", create: () => "%PDF-1.7\ninvalid" },
    { name: "긴파일이름" + "unbrokenfilename".repeat(8) + ".zip", create: () => "preview info" },
    { name: "document.md", create: () => nativeSource("# Preview\n\nAlpha.\n\n(section-a)=\n\n## Section\n\nBody.\n") },
    document("diagram.svg"),
    fixture("doctype.svg"),
    { name: "active.svg", create: () => '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg xmlns="http://www.w3.org/2000/svg" width="160" height="80" onload="window.__previewExecuted=true"><script>window.__previewExecuted=true</script><image href="https://example.invalid/preview-leak"/><text y="20">Read only</text></svg>' },
    { name: "photo.PNG", create: () => Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64") },
    { name: "delayed.png", create: () => Buffer.from("invalid") },
    { name: "broken.png", create: () => Buffer.from("invalid") },
    { name: "notes.txt", create: () => "plain text" },
    { name: "README", create: () => "extensionless" },
    { name: "archive.zip", create: () => Buffer.from([0, 1, 2]) },
  ], scenarios: ["file-preview"] },
  "command-center-settings-설정 자료": { files: [
    { name: "notes.txt", create: () => "Not a document" },
    { name: "계획.md", create: () => nativeSource("# 계획\n") },
    { name: "일정.md", create: () => nativeSource("# 일정\n") },
  ], scenarios: ["command-center"] },
  "document-tabs": { files: [
    ...Array.from({ length: 8 }, (_, index) => ({ name: `technical-${index + 1}.md`, create: () => document("technical-document.md").create() })),
    { name: "bulk-1999.md", create: () => document("technical-document.md").create() },
    { name: "foreign.md", create: () => "# Ordinary Markdown\n\nNo frontmatter.\n" },
    { name: "notes.txt", create: () => "Not a document" },
    { name: "large-compare.md", create: () => nativeSource(Array.from({ length: 1001 }, (_, i) => `Paragraph ${i}`).join("\n\n")) },
    { name: "normalization.md", create: () => "# 시운전 기록 ###\n\n전원 투입 전에 확인할 항목입니다.\n\n* 입력 전압을 확인합니다.\n* 보호 회로를 점검합니다.\n" },
    document("diagram.svg"),
    ...["alpha", "beta"].flatMap(folder => [
      { name: `${folder}/guide.md`, create: () => document("technical-document.md").create() },
      { name: `${folder}/diagram.svg`, create: () => document("diagram.svg").create() },
    ]),
  ], scenarios: ["document-tabs", "document-tab-memory", "document-tab-startup", "editor-groups", "pre-save-diff", "external-change", "recovery", "command-center", "inline-document-settings"] },
  // Preserve the parent directories: the running HTTP Host pins their filesystem identities.
  "http-host-a/fixture": { files: [
    { name: "measurements.CSV", create: () => "time,value\n00:00,10\n" },
    { name: "unsaved-review/review.csv", create: () => "time,value\n00:00,10\n" },
    { name: "README", create: () => "Synthetic source" },
    { name: "reading.pdf", create: syntheticPdf },
    { name: "bibliography.md", create: () => fixture("bibliography.md").create() },
    { name: "a.md", create: () => nativeSource("# HTTP A\n\nAlpha.\n\nSee [the bibliography](./bibliography.md) and [shared image](../file-actions/Plain.svg).\n") },
    { name: "figure-reference.md", create: () => nativeSource("# Saved figure\n\n:::{figure} ./x.png\n:alt: Saved image\n:::\n") },
    { name: "x.png", create: () => Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=", "base64") },
    document("diagram.svg"),
    { name: "unsafe.svg", create: () => '<svg xmlns="http://www.w3.org/2000/svg"><script>window.__litzioSVG = true; fetch("/api/folder-places");</script><text y="20">Untrusted media</text></svg>' },
  ], scenarios: ["http-host"] },
  "http-host-b/fixture": { files: [{ name: "b.md", create: () => nativeSource("# HTTP B\n\nBeta.\n") }], scenarios: ["http-host"] },
  "http-host-a/file-actions": { files: [
    { name: "Preview.pdf", create: syntheticPdf },
    { name: "Proposal.DOCX", create: () => "Synthetic proposal" },
    { name: "Scratch.DOCX", create: () => "Synthetic scratch" },
    { name: "Message.eml", create: () => "Subject: Synthetic message\n\nHello.\n" },
    { name: "Diagram.excalidraw.svg", create: () => '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#2563eb"/></svg>' },
    { name: "Plain.svg", create: () => '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="14" fill="#16a34a"/></svg>' },
    { name: "README", create: () => "Synthetic source" },
    { name: "Sample.csv", create: () => "Time,Signal\n0,2\n1,5\n2,4\n3,7\n4,3\n" },
    { name: "Outline.md", create: () => nativeSource("# Project outline\n\nA sample document with a [linked proposal](Proposal.DOCX).\n") },
  ], scenarios: ["plugin-file-actions", "http-host"] },
  // Content editing in a plugin document view (#1976), inside the HTTP Host's first root.
  "http-host-a/content-edit": { files: [
    { name: "content.md", create: () => nativeSource("# Content editing\n\nTeh first paragraph has a typo.\n\nSecond paragraph stays.\n\n" +
      ":::{table} Measured values\n\n| Item | Formula |\n| --- | --- |\n| Area |  |\n| Mass | m |\n:::\n\n- First item\n- Second item\n\nClosing paragraph.\n") },
    { name: "endnote.md", create: () => "---\nnumbering:\n  endnotes: label\n---\n\nFirst paragraph with a note[^12]\n\nSecond paragraph.\n\n[^12]: The note text.\n" },
    { name: "local-write.md", create: () => nativeSource("First paragraph.\n\nSecond paragraph.\n") },
    // Corrections screen code shows before its write (#1995).
    { name: "apply.md", create: () => nativeSource("# Corrections\n\nFirst part of a sentence\n\nsecond part of it.\n\nThird paragraph stays.\n\n" +
      ":::{table} Values\n\n| Item | Value |\n| --- | --- |\n| A | 1 |\n:::\n\nClosing paragraph.\n") },
    { name: "local-write-rejected.md", create: () => nativeSource("First paragraph.\n\nSecond paragraph.\n") },
    // A caption reference read before the cell's: removing it would reorder the definitions.
    { name: "endnote-table.md", create: () => nativeSource("Intro paragraph.\n\n:::{table} Caption note[^b]\n\n| Item | Note |\n| --- | --- |\n| A | cell[^a] |\n:::\n\nAfter the table[^b].\n\n[^a]: Note A.\n\n[^b]: Note B.\n") },
    { name: "empty.md", create: () => nativeSource("") },
    // A table with merged cells, two header rows and cell blocks (ADR-0024), also as the last block.
    fixture("complex-table.md"),
    { name: "complex-table-last.md", create: () => readFileSync(path.join(FIXTURE_DIR, "complex-table.md"), "utf8").replace(/\r?\n\r?\nClosing paragraph\.\r?\n$/, "\n") },
    // About 2,000 top-level blocks: paragraphs with a small table every 20 blocks (manual measurement).
    { name: "large.md", create: () => nativeSource(Array.from({ length: 2000 }, (_, index) => index % 20 === 19
      ? `:::{table}\n\n| Item | Value |\n| --- | --- |\n| Row ${index} | ${index} |\n:::\n`
      : `Synthetic passage ${index + 1} for measuring content editing in a long document.\n`).join("\n")) },
  ], scenarios: ["document-view-editing"] },
  "new-document": { files: [], scenarios: ["new-document", "recovery-structure"] },
  "open-files": { files: [
    { name: "긴파일이름" + "unbrokendocumentname".repeat(7) + ".md", create: () => nativeSource("# Long name\n") },
    { name: "litzio-a.md", create: () => nativeSource("# A\n") },
    { name: "litzio-b.md", create: () => nativeSource("# B\n") },
  ], scenarios: ["open-files", "desktop-updates"] },
  "image-assets": { files: [{ name: "fresh/images.md", create: () => nativeSource("# Images\n\nAlpha.\n\nBeta.\n") }, { name: "images.md", create: () => nativeSource("# Images\n\nAlpha.\n\nBeta.\n") },
    { name: "fresh/figures/diagram.svg", create: () => document("diagram.svg").create() },
    { name: "figures/diagram.svg", create: () => document("diagram.svg").create() },
    { name: "assets/diagram.svg", create: () => document("diagram.svg").create() },
    { name: "paths.md", create: () => nativeSource("# Image paths\n\n" +
      ":::{figure} ./assets/diagram.svg\n:alt: Explicit relative path\n\nExplicit relative path.\n:::\n\n" +
      ":::{figure} assets/diagram.svg\n:alt: Bare relative path\n\nBare relative path.\n:::\n\n" +
      ":::{figure} assets/missing.png\n:alt: Missing image\n\nMissing image.\n:::\n") }], scenarios: ["image-assets"] },
  // An image outside that document's folder, which choosing copies into its assets/.
  "image-assets-outside": { files: [{ name: "photo.png", create: () =>
    Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=", "base64") }], scenarios: ["image-assets"] },
  "external-html-paste": { files: [{ name: "external.md", create: () => nativeSource("# External\n\nAlpha.\n\nOmega.\n") }], scenarios: ["external-html-paste"] },
  "markdown-paste": { files: [{ name: "markdown.md", create: () => nativeSource("# Markdown\n\nAlpha.\n\nInline `mono` text.\n\n```\ncode\n```\n\n:::{table}\n\n| A | B |\n| - | - |\n| c | d |\n:::\n\nOmega.\n") }], scenarios: ["markdown-paste"] },
  "clipboard-places": { files: [{ name: "places.md", create: () => nativeSource("# Places\n\n(tab-sec)=\n### Section\n\nLeftRIGHT\n\nInline `mono` text.\n\n:::{table} CaptionText\n:name: tab-data\n\n| A        | B |\n| -------- | - |\n| CellText | d |\n:::\n\nSee[^n].\n\nOmega.\n\n[^n]: NoteText\n") }], scenarios: ["markdown-paste", "clipboard-label-paste"] },
  "external-checklist-paste": { files: [{ name: "checklist.md", create: () => nativeSource("# Checklist\n\nOmega.\n") }], scenarios: ["external-checklist-paste"] },
  "atom-boundaries": { files: [{ name: "boundaries.md", create: () => nativeSource(
    "# Atom boundaries\n\n" + ["equation", "figure", "table", "code", "divider", "admonition"].flatMap((kind, i) =>
      ["heading", "paragraph", "list", "quote"].flatMap((current, j) => ["Backspace", "Delete"].map(key => {
        const id = `${i}-${j}-${key}`;
        const text = `Boundary ${id}`;
        const prose = current === "heading" ? `## ${text}` : current === "list" ? `- ${text}` : current === "quote" ? `> ${text}` : text;
        const block = { equation: "$$\nx+y\n$$", figure: ":::{figure}\n\nCaption.\n:::", table: "| Head |\n| --- |\n| Cell |", code: "```\ncode\n```", divider: "---", admonition: ":::{note}\nNote.\n:::" }[kind]!;
        return `Guard ${id}.\n\n` + (key === "Backspace" ? `${block}\n\n${prose}` : `${prose}\n\n${block}`) + `\n\nTail ${id}.\n\n`;
      }))).join("")
  ) }], scenarios: ["atom-boundaries"] },
  "continuous-editing": { files: [fixture("continuous-editing.md"), fixture("scoped-select-all.md"), document("diagram.svg"),
    { name: "edge-equation.md", create: () => nativeSource("$$\nx\n$$\n") },
    // Every inline kind a heading, Figure caption and table cell hold (#58).
    { name: "formatted-clipboard.md", create: () => nativeSource("## **Bold** *it* {del}`gone` [link](https://example.com) `code` $x$ {eq}`eq-a` {numref}`fig-a`\n\n" +
      ":::{figure} diagram.svg\n:alt: Diagram\n\n**Bold** caption with $y$ and [link](https://example.com).\n:::\n\n" +
      "| **Head** | Plain |\n| --- | --- |\n| *it* `c` $z$ | {eq}`eq-a` |\n\nAfter.\n") },
    ], scenarios: ["continuous-editing"] },
  "save-session": {
    files: [...technical, { name: "session.md", create: () => nativeSource("# Session\n\nAlpha.\n\nBeta.\n") },
      { name: "handoff.md", create: () => nativeSource("# First\n\nOne.\n\n## Second\n\nTwo.\n") },
      { name: "local-write-closed.md", create: () => nativeSource("# Recovery\n\nFirst paragraph.\n\nSecond paragraph.\n") },
      ...["local-write", "local-write-rejected", "reopen-matched", "reopen-changed", "reopen-refused"].map(name =>
        ({ name: name + ".md", create: () => nativeSource("First paragraph.\n\nSecond paragraph.\n") }))],
    scenarios: ["save-session"],
  },
  "quiet-document": {
    files: [fixture("quiet-document.md"), fixture("quiet-document-long.md"), document("diagram.svg"),
      // Keep the existing quiet-document-long.md -> quiet-document.md keyboard neighbors.
      { name: "korean-wrap.md", create: () => fixture("quiet-document-wrap.md").create() },
      { name: "아주-긴-파일명-very-long-technical-document-name-for-visual-review.md", create: () => fixture("quiet-document-long.md").create() }],
    scenarios: ["layout-rules", "quiet-document", "visual-states", "document-scroll", "read-view", "panel-motion"],
  },
  "reference-save-reload": { files: [...technical, { name: "groups.md", create: () => nativeSource("# Notification groups\n\nBefore.\n\n```{math}\n:label: group-one\n\nx=1\n```\n\n```{math}\n:label: group-two\n\ny=2\n```\n\n```{math}\n:label: group-fixed\n:enumerator: 3\n\nz=3\n```\n") }, { name: "empty-fixed.md", create: () => nativeSource("# Empty fixed equation\n\nBefore.\n\n$$\n$$\n\nAfter.\n") }, { name: "fixed.md", create: () => nativeSource("# Fixed numbers\n\nBefore.\n\n:::{figure} ./diagram.svg\n:name: fixed-image\n:enumerator: 17\n\nImage.\n:::\n\n:::{table}\n:name: fixed-table\n:enumerator: A.3\n\n| A |\n| --- |\n| 1 |\n:::\n\n```{math}\n:label: fixed-equation\n:enumerator: 4-2\n\nx=1\n```\n\n:::{figure}\n:name: fixed-diagram\n:enumerator: B.2\n\n```{mermaid}\ngraph LR\n  A --> B\n```\n\nDiagram.\n:::\n\nSee {numref}`fixed-image`, {numref}`fixed-table`, {eq}`fixed-equation` and {numref}`fixed-diagram`.\n") }], scenarios: ["reference-save-reload", "numbering-mode", "ui-language", "notification-center", "continuous-editing"] },
  "bibliography": { files: [
    { name: "refs.bib", create: bibliography },
    { name: "chapters/paper.md", create: () => fixture("bibliography.md").create() },
    { name: "chapters/other.md", create: () => '---\nlitzio: 1\nbibliography: [../refs.bib]\n---\n\n# Other bibliography\n\n{cite}`unicode,unsafe`\n' },
    { name: "References [2024].bib", create: bibliography },
    { name: "References-" + "unbroken".repeat(18) + ".bib", create: bibliography },
    ...["./refs.bib", "sub/../refs.bib"].map((source, index) => ({ name: `connected-${index}.md`, create: () => `---\nlitzio: 1\nbibliography: [${source}]\n---\n\n# Connected bibliography\n\n{cite:p}\`article\`\n` })),
    { name: "connect.md", create: () => nativeSource("# Connect bibliography\n\nExisting {cite:p}`article`.\n\nWrite here.\n") },
    { name: "unused.md", create: () => nativeSource("# No bibliography\n\nWrite here.\n") },
    { name: "chapters/authoring.md", create: () => '---\nlitzio: 1\nbibliography: [../refs.bib]\n---\n\n# Citation authoring\n\nFirst claim {cite:p}`article`.\n\nWrite here.\n' },
    { name: "chapters/nested.md", create: () => '---\nlitzio: 1\nbibliography: [../refs.bib]\n---\n\n# Nested inline\n\n(section)=\n\n## Target\n\n## Heading.\n\n- Only citation\n- Item.\n  - Nested item.\n\n> Quote.\n\n:::{note}\nCallout.\n:::\n\nBody[^n].\n\n| Header |\n| --- |\n| Cell. |\n\n:::{figure}\n\nCaption.\n:::\n\n```\nCode.\n```\n\n[^n]: Definition.{ref}`missing`\n' },
  ], scenarios: ["bibliography", "citation-authoring", "bibliography-connection"] },
  "citations": { files: [fixture("citations.md")], scenarios: ["citations"] },
  "block-move": { files: [...technical, { name: "draft-boundaries.md", create: () => nativeSource(
    "# Draft boundaries\n\n```{math}\nx = 1\n```\n\nBetween the equations.\n\n```{math}\ny = 2\n```\n") }], scenarios: ["block-move"] },
  "document-title": { files: [...technical,
    { name: "chapter.md", create: () => '---\nlitzio: 1\ntitle: IEEE 1547 · Chapter 7\nstatus: draft\nnumbering:\n  headings: true\n  title: false\n---\n\n(clause-7)=\n# Power quality\n\n## Detail\n\nSee {ref}`clause-7`.\n\n# Next clause\n\nBody.\n' },
    { name: "untitled.md", create: () => nativeSource("Lead paragraph.\n\n## Part\n\nBody.\n") },
    { name: "untitled-empty.md", create: () => nativeSource("Lead paragraph.\n") }], scenarios: ["document-title"] },
  "table-authoring": { files: [fixture("tables.md"), { name: "wrapping.md", create: () => {
    const nist = readFileSync(path.join(REPOSITORY_ROOT, "apps/editor/test/browser/fixtures/wide-table.md"), "utf8");
    const start = nist.indexOf(":::{table} ");
    const end = nist.indexOf("\n:::", start);
    if (start < 0 || end < 0) throw new Error("NIST wrapping fixture requires a complete native table");
    const table = nist.slice(start, end + 4);
    return nativeSource(table + "\n\n| 한국어 | 식별자 |\n| --- | --- |\n| 표 안의 긴 한국어 문장도 본문 너비 안에서 자연스럽게 여러 줄로 표시되어야 합니다. | https://example.com/" + "identifier".repeat(30) + " |\n");
  } }], scenarios: ["table-authoring", "table-caption", "save-error"] },
  "quote-save-reload": { files: [fixture("quotes.md")], scenarios: ["quote-save-reload"] },
  "section-reference": {
    files: [{ name: "sections.md", create: () => nativeSource("# Guide\n\n## Install\n\nRun the installer.\n\n## Use\n\nSee the install section.\n\n## 개요\n\nKorean heading.\n") }],
    scenarios: ["section-reference"],
  },
  "property-drafts": {
    files: [{ name: "drafts.md", create: () =>
      nativeSource("# Drafts\n\n(section-a)=\n\n## Heading\n\n| Name | Unit |\n| --- | --- |\n| Value | **V** |\n\nBody.\n") },
      { name: "focus.md", create: () => nativeSource("# Properties\n\nBefore.\n\nSee {numref}`fig-a`, {numref}`tbl-a` and {ref}`section-a`.\n\n" +
        "```{math}\n:label: eq-a\n\nx=1\n```\n\nSee {eq}`eq-a`.\n\n" +
        ":::{figure}\n:name: fig-a\n\nCaption.\n:::\n\nAfter figure.\n\n" +
        ":::{table} Values\n:name: tbl-a\n\n| Name | Unit |\n| --- | --- |\n| Value | V |\n:::\n\nAfter table.\n\n" +
        "(section-a)=\n\n## Section\n\nAfter section.\n") },
    ],
    scenarios: ["property-drafts"],
  },
  "code-highlighting": {
    files: [{ name: "code.md", create: () => nativeSource("# Code\n\n```js\nconst value = 1;\n```\n\nAfter.\n") }],
    scenarios: ["code-highlighting", "quiet-document"],
  },
  "writeability-preflight": {
    files: [fixture("writable.md"), fixture("blocked-markdown.md"),
      { name: "unsupported-syntax.md", create: () => nativeSource("1. [x] Unsupported checkbox\n") }],
    scenarios: ["writeability-preflight"],
  },
  "figure-authoring": {
    files: [
      ...technical,
      { name: "pointer.md", create: () => nativeSource("# Pointer properties\n\nPointer target paragraph.\n\n" +
        ":::{figure} ./diagram.svg\n\nImage caption.\n:::\n\n" +
        ":::{figure}\n\n```{mermaid}\ngraph LR\n  A --> B\n```\n\nDiagram caption.\n:::\n\n" +
        "```{math}\nx=1\n```\n\n:::{table} Values\n\n| Name |\n| --- |\n| Value |\n:::\n\n" +
        "Note reference[^pointer].\n\n[^pointer]: Pointer note.\n") },
      // A second, visibly different asset the scenario switches the Figure to.
      { name: "diagram-v2.svg", create: () => readFileSync(path.join(DOCUMENT_DIR, "diagram.svg"), "utf8").replace("<svg ", '<svg data-variant="v2" ') },
    ],
    scenarios: ["figure-authoring", "figure-draft-race"],
  },
  "pending-figure": {
    files: [document("diagram.svg"), { name: "pending.md", create: () =>
      nativeSource("# Pending Figures\n\nIntro.\n\nThe controller structure is shown in [Figure](#fig-pfc-control).\n\nStored reference: {numref}`fig-pfc-control`.\n\nAfter.\n") }],
    scenarios: ["pending-figure"],
  },
  "table-cell-editing": { files: [...technical, fixture("mixed-table.md"), fixture("complex-table.md")], scenarios: ["table-cell-editing"] },
  "link-authoring": { files: [fixture("links.md"),
    { name: "chapter/standalone.md", create: () => nativeSource("# Standalone\n\n[report](../Test%20report.html) and [note](../Nearby%20note.md)\n") },
    { name: "Test report.html", create: () => "<h1>Linked report</h1>" },
    { name: "Nearby note.md", create: () => nativeSource("# Nearby note\n\nRelative file link target.\n") },
    { name: "relative.md", create: () => nativeSource("# File links\n\nSee [nearby note](./Nearby%20note.md#unused) and [missing note](missing.md)[^links].\n\n[^links]: [Endnote file](./Nearby%20note.md) and [endnote section](#file-links).\n") },
  ], scenarios: ["link-authoring"] },
  "reference-preview": { files: [fixture("reference-preview.md"), { name: "refs.bib", create: bibliography }, document("diagram.svg")], scenarios: ["reference-preview"] },
  "image-link-preview": { files: [
    document("diagram.svg"),
    { name: "broken.png", create: () => "not an image" },
    { name: "links.md", create: () => nativeSource("# Image links\n\nSee [Local diagram](diagram.svg), [Missing image](missing.png), [Broken image](broken.png) and [Remote image](https://example.invalid/image.png).\n\n" +
      "> [Quote diagram](./diagram.svg)\n\n- [List diagram](diagram.svg)\n\n| Image |\n| --- |\n| [Cell diagram](diagram.svg) |\n\n" +
      "A note[^image].\n\n[^image]: [Endnote diagram](diagram.svg)\n") },
  ], scenarios: ["image-link-preview"] },
  "inline-math": { files: [fixture("math.md"), fixture("split.md")], scenarios: ["inline-math-authoring", "inline-math-split"] },
  "equation-editing": { files: [fixture("math.md"),
    { name: "middle.md", create: () => `${fixture("math.md").create().toString().trimEnd()}\n\nAfter.\n` },
    { name: "only.md", create: () => nativeSource("```{math}\n:label: eq-a\nx\n```\n") },
  ], scenarios: ["equation-save-during-edit"] },
  "equation-node-selection-typing": {
    files: [{ name: "power.md", create: () => nativeSource(
      "# Power\n\nBefore the equation.\n\n```{math}\n:label: eq-power\nP = VI \\cos \\varphi\n```\n\nAfter the equation.\n") }],
    scenarios: ["equation-node-selection-typing"],
  },
  "admonition-authoring": { files: [fixture("authoring.md"), {
    name: "callouts.md",
    create: () => nativeSource(
      [
        ...["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"].map(tag => `> [!${tag}]\n> Example content.`),
        ...["hint", "seealso", "attention", "caution", "error"].map(kind => `:::{${kind}}\nExample content.\n:::`),
      ].join("\n\n") + "\n\nTry inserting here.\n"),
  }], scenarios: ["admonition-authoring"] },
  "list-authoring": { files: [fixture("lists.md"), fixture("list-inline.md")], scenarios: ["list-authoring"] },
  "list-format": { files: [fixture("list-format.md")], scenarios: ["list-format"] },
  "structural-block-authoring": { files: [fixture("structural-block-authoring.md")], scenarios: ["structural-block-authoring"] },
  "markdown-input": { files: [fixture("markdown-input.md")], scenarios: ["markdown-input"] },
  "basic-blocks": { files: [fixture("basic-blocks.md")], scenarios: ["basic-blocks"] },
  "outline": { files: [fixture("outline.md"), fixture("panel-lists.md"), document("diagram.svg")], scenarios: ["outline", "panel-lists", "document-scroll"] },
  "source-view": {
    files: [
      ...technical,
      // Source View must equal the canonical Markdown `litzio format` writes, i.e. Core serialize.
      { name: "expected.md", create: () => serialize(parse(readFileSync(path.join(DOCUMENT_DIR, "technical-document.md"), "utf8"))) },
      fixture("writable.md"),
      { name: "wrapping.md", create: () => serialize(parse(nativeSource("# Source wrapping\n\n" +
        "A long paragraph stays on one source line. ".repeat(12) + "\n\n" +
        "<https://example.com/" + "unbroken".repeat(80) + ">\n\n```text\n    indented source stays exact\n```\n"))) },
    ],
    scenarios: ["source-view", "source-view-pending", "document-session"],
  },
  "label-authoring": { files: technical, scenarios: ["label-authoring"] },
  "cross-reference": { files: [fixture("refs.md"), document("diagram.svg"),
    { name: "overlays.md", create: () => nativeSource("(edge-section)=\n# Overlay bounds\n\n" +
      "Edge {eq}`eq-edge` [link](https://example.com) $x$ ".repeat(20) +
      "\n\n```{math}\n:label: eq-edge\nx=y\n```\n\n:::{table} Bounds\n:name: tbl-edge\n\n| A | B |\n| - | - |\n| 1 | 2 |\n:::\n") },
    { name: "no-targets.md", create: () => nativeSource("# No targets\n\nReference text.\n") },
    { name: "delete.md", create: () => nativeSource("# Delete targets\n\nSee {eq}`eq-a`, {numref}`fig-a` and {numref}`tbl-a`.\n\n" +
      "```{math}\n:label: eq-a\na=b\n```\n\n:::{figure} ./diagram.svg\n:name: fig-a\n:::\n\n" +
      ":::{table} Ports\n:name: tbl-a\n\n| a | b |\n| - | - |\n| 1 | 2 |\n:::\n\n```{math}\nx=y\n```\n") },
    // A table caption holding inline math, a resolved and an unresolved reference (#165), canonical.
    { name: "caption.md", create: () => nativeSource("# Caption\n\n:::{figure} ./diagram.svg\n:name: fig-a\n:::\n\n" +
      ":::{table} **Bold** with $x^2$, [link](https://example.com), {numref}`fig-a` and {eq}`eq-gone`\n:name: tbl-a\n\n" +
      "| a | b |\n| - | - |\n| 1 | 2 |\n:::\n") }], scenarios: ["cross-reference"] },
  "footnotes": {
    files: [{ name: "footnotes.md", create: () =>
      nativeSource("# Footnotes\n\nFirst claim[^b] and second[^a].\n\n[^b]: Defined first.\n\nMiddle paragraph.\n\n[^a]: Defined later,\n    on two lines.\n") },
      { name: "regions.md", create: () => nativeSource("# Notes in context\n\nFirst claim[^b], second[^a], long note[^c] and final note[^d].\n\n" +
        "[^c]: 긴 각주도 본문과 구별되면서 읽기 쉬워야 합니다. A longer explanation keeps **bold text**, a [link](https://example.com) and $x^2$ in its original position.\n\n" +
        "Body resumes between the notes.\n\n[^b]: A note beside another definition.\n\n" +
        "[^a]: A short note.\n\n" +
          "Body continues after the group.\n\n[^d]: The final note.\n") },
        { name: "repeat.md", create: () => nativeSource("# Repeated note\n\nFirst[^x].\n\nSecond[^x] and other[^y].\n\n[^y]: Other note.\n\n[^x]: Shared note.\n") },
        { name: "source-numbers.md", create: () => "---\nnumbering:\n  endnotes: label\n---\n\n# Source numbers\n\nFirst claim[^12] and another[^source-note-very-long-label].\n\nEdit here.\n\n[^12]: First source note.\n\n[^source-note-very-long-label]: Note with a longer label.\n" },
        { name: "sections.md", create: () => nativeSource("# Document\n\n## Section A\n\nFirst claim[^b] and another[^a].\n\n[^a]: Second note.\n\n" +
          "## Section B\n\nAnother paragraph[^b].\n\n[^b]: First note.\n") }],
    scenarios: ["footnotes", "save-session"],
  },
  "focus-caret": {
    files: [{ name: "focus.md", create: () => nativeSource("# Focus\n\nFirst paragraph.\n\nLast paragraph.\n") },
      { name: "final-figure.md", create: () => nativeSource("# Figure end\n\nFirst paragraph.\n\n:::{figure}\n\nFinal caption.\n:::\n") },
      { name: "final-table.md", create: () => nativeSource("# Table end\n\nFirst paragraph.\n\n| Head |\n| --- |\n| Final cell. |\n") },
      { name: "first-table.md", create: () => nativeSource("| First head |\n| --- |\n| First cell. |\n\nAfter first table.\n") },
      { name: "last-table.md", create: () => nativeSource("Before last table.\n\n| Last head |\n| --- |\n| Last cell. |\n") }],
    scenarios: ["focus-caret"],
  },
  "desktop-updates": {
    files: [{ name: "updates.md", create: () => nativeSource("# Updates\n\nAlpha.\n\n:::{table} Values\n:name: tbl-a\n\n| A |\n| - |\n| 1 |\n:::\n") }],
    scenarios: ["desktop-updates"],
  },
  "save-before-update": {
    files: [{ name: "report.md", create: () => nativeSource("# Report\n\nAlpha.\n") },
      { name: "old.md", create: () => nativeSource("# Old report\n\nBeta.\n") }],
    scenarios: ["save-before-update"],
  },
  "folder-memory-b": {
    files: [{ name: "b.md", create: () => nativeSource("# B\n\nBody.\n") }],
    scenarios: ["folder-memory", "folder-memory-restoration", "folder-navigation"],
  },
  "folder-memory-c": {
    files: [{ name: "c.md", create: () => nativeSource("# C\n\nBody.\n") }],
    scenarios: ["folder-memory", "folder-memory-restoration"],
  },
  "folder-navigation": {
    files: [
      { name: "index.md", create: () => nativeSource("# Index\n\nStart here.\n") },
      { name: "notes.md", create: () => nativeSource("# Notes\n\nNotes body.\n") },
      { name: "guides/install.md", create: () => nativeSource("# Install\n\nInstall body.\n") },
      { name: "자료/메모.md", create: () => nativeSource("# 메모\n\n내용.\n") },
    ],
    scenarios: ["folder-navigation", "folder-memory", "folder-memory-restoration", "reveal-folder"],
  },
  "explorer-sort": {
    files: ["Assets/note.md", "Audio.m4a", "Budget.pdf", "Checklist", "Design.docx", "Notes.md", "Plan.doc", "Report.PDF", "Voice.m4a"].map(name => ({
      name, create: () => nativeSource("# Example\n\nExample file.\n"),
    })),
    scenarios: ["reveal-folder"],
  },
};

/** Recreate every scratch directory under `tmpRoot` from its sources. Returns the directories. */
export function prepareBrowserFixtures(tmpRoot?: string, fileActionsRoot?: string): string[] {
  const directories: string[] = [];
  const root = tmpRoot ?? path.join(REPOSITORY_ROOT, "tmp");
  for (const [name, { files }] of Object.entries(SCRATCH_DIRS)) {
    const dir = name === "file-actions" && !tmpRoot
      ? fileActionsRoot
      : path.join(root, name);
    if (!dir) continue;
    if (name === "file-actions") removeTestDirectory(dir);
    else rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const file of files) {
      mkdirSync(path.dirname(path.join(dir, file.name)), { recursive: true });
      writeFileSync(path.join(dir, file.name), file.create());
    }
    if (name === "http-host-a/fixture") writeFileSync(path.join(dir, "..", "refs.bib"), bibliography());
    directories.push(dir);
  }
  return directories;
}

/** Installed with page.addInitScript so scenario reloads keep the same isolation. */
export function hideFloatingNotifications(): void {
  const hide = () => {
    const style = globalThis.document.createElement("style");
    style.textContent = ".notification-center { display: none !important; }";
    globalThis.document.head.append(style);
  };
  if (globalThis.document.readyState === "loading") globalThis.document.addEventListener("DOMContentLoaded", hide, { once: true });
  else hide();
}
