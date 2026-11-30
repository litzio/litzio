import { execFileSync } from "node:child_process";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function createEditorSample(folder) {
  await mkdir(folder, {recursive:true});
  const file = join(folder, "layout-check.md");
  const filler = Array.from({length: 240}, (_, i) => `## Section ${i + 1}\n\nA short line for the layout probe.\n\n`).join("");
  await copyFile(new URL("../../apps/editor/document/diagram.svg", import.meta.url), join(folder, "diagram.svg"));
  await writeFile(file, [
    "---\nlitzio: 1\n---\n\n# Layout sample\n\nSee {eq}`layout-equation`.\n\n",
    filler, "(layout-target)=\n## Landing target\n\nUnique anchor marker.\n\n",
    "```{math}\n:label: layout-equation\nx = 1\n```\n\n",
    ":::{figure} ./diagram.svg\n:name: layout-diagram\n:alt: Layout diagram\n\nLayout diagram\n:::\n\n",
    ":::{table} Layout table\n:name: layout-table\n\n| Column |\n| --- |\n| Sample |\n:::\n\n",
    "Final print marker.\n",
  ].join(""));
  return file;
}

export async function checkEditor(page, viewport, variant, results, moveByOutline, applyVariant) {
  const editor = viewport.locator(".document-editor");
  const heading = editor.getByRole("heading", {name:"Landing target", exact:true});
  const marker = editor.getByText("Unique anchor marker.", {exact:true});
  const reset = async () => {
    await viewport.evaluate(el => { el.scrollTop = 0; });
    await delay(300);
  };

  await applyVariant();
  const within = node => node.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    const view = el.closest(".document-scroll").getBoundingClientRect();
    return bounds.top >= view.top && bounds.bottom <= view.bottom;
  });

  await reset();
  await moveByOutline();
  await delay(500);
  const outline = await within(heading);
  await reset();
  const reference = editor.locator('[data-label="layout-equation"] .cross-reference-chip');
  await reference.click();
  await delay(550);
  const crossReference = await within(editor.locator(".equation").first());
  await reset();
  const media = await editor.evaluate(el => [...el.querySelectorAll(".katex, .figure img, .table-grid")].map(node => ({
    type: node.tagName, height: node.getBoundingClientRect().height, loaded: node instanceof HTMLImageElement ? node.complete && node.naturalWidth > 0 : null,
  })));
  await editor.focus();
  await page.keyboard.press("Control+f");
  await page.getByTestId("document-find-input").fill("Unique anchor marker");
  await delay(400);
  const find = { count: await page.getByTestId("document-find-count").textContent(), visible: await within(marker) };
  await page.keyboard.press("Escape");
  const marks = await editor.locator(".highlight-word").count();

  await reset();
  const cdp = await page.context().newCDPSession(page);
  const pdf = join(results, `print-${variant}.pdf`);
  const {data} = await cdp.send("Page.printToPDF");
  await writeFile(pdf, Buffer.from(data, "base64"));
  const printed = execFileSync("pdftotext", [pdf, "-"], {encoding:"utf8"});
  const print = ["Layout sample", "Landing target", "Final print marker"].map(text => printed.includes(text));
  await page.getByTestId("view-visual").click();
  await marker.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  const selection = await page.evaluate(() => window.getSelection()?.toString());
  await page.keyboard.press("ArrowLeft");
  const cursor = await editor.evaluate(el => el.editor.state.selection.empty && el.editor.view.hasFocus());
  await cdp.send("Input.imeSetComposition", {text:"전", selectionStart:1, selectionEnd:1});
  await cdp.send("Input.imeSetComposition", {text:"전력", selectionStart:2, selectionEnd:2});
  await cdp.send("Input.insertText", {text:"전력"});
  await delay(400);
  const ime = (await editor.textContent()).includes("전력Unique anchor marker.");
  await page.keyboard.press("Control+z");
  const undone = !(await editor.textContent()).includes("전력Unique anchor marker.");
  await page.getByTestId("view-read").click();
  await cdp.detach();
  return {variant, outline, crossReference, find, marks, media, print, selection, cursor, ime, undone};
}
