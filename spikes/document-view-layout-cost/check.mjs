import { setTimeout as delay } from "node:timers/promises";

const right = ".screen-document-view-scroll";
const editor = right + " .tiptap";
const block = editor + " > [data-source-path]";

const scroll = viewport => viewport.evaluate(el => [el.scrollTop, el.scrollHeight, el.clientHeight]);
const top = node => node.evaluate(el => el.getBoundingClientRect().top);

export async function checkCompare(page, viewport, variant) {
  const preview = page.locator(right);
  const metrics = async () => ({
    source: await scroll(viewport),
    document: await scroll(preview),
    blocks: await page.locator(block).count(),
    css: await page.locator(block).first().evaluate(el => [
      getComputedStyle(el).contentVisibility, getComputedStyle(el).containIntrinsicBlockSize,
      getComputedStyle(el).contain,
    ]),
  });
  const cold = await metrics();
  const sweep = [];
  for (const fraction of [0.25, 0.5, 0.75, 1, 0]) {
    const move = await preview.evaluate((el, fraction) => {
      el.scrollTop = (el.scrollHeight - el.clientHeight) * fraction;
      return [el.scrollTop, el.scrollHeight];
    }, fraction);
    await delay(350);
    sweep.push({fraction, move, settled: await metrics()});
  }

  const outline = page.getByRole("button", {name: "개요", exact: true});
  if (await outline.getAttribute("aria-expanded") === "false") await outline.click();
  const headings = page.getByRole("region", {name: "문서 개요"}).getByRole("button");
  const targets = page.locator(editor + " > :is(h1,h2,h3,h4,h5,h6)");
  const target = targets.nth(Math.floor(await targets.count() * 0.75));
  const text = (await target.textContent()).trim();
  await page.getByRole("searchbox", {name: "제목 검색"}).fill(text);
  const hit = headings.filter({hasText:text}).first();
  const beforeJump = await metrics();
  const outlineHit = await hit.count();
  if (outlineHit) await hit.click();
  await delay(550);
  const linked = viewport.locator("[data-linked-item][aria-pressed=true]").first();
  const afterJump = { ...await metrics(), outlineHit, relativeTop: await top(target) - await top(preview),
    pairDelta: await linked.count() ? await top(linked) - await top(target) : null,
    bands: await page.getByTestId("linked-document-band").count() };
  const follow = [];
  for (const [from, to] of [[viewport, preview], [preview, viewport]]) {
    const before = await scroll(to);
    const bounds = await from.boundingBox();
    await page.mouse.move(bounds.x + 32, bounds.y + bounds.height / 2);
    await page.mouse.wheel(0, 800);
    await delay(800);
    follow.push((await scroll(to))[0] - before[0]);
  }

  await preview.focus();
  await page.keyboard.press("Control+f");
  const find = page.getByTestId("document-find-input");
  const findOpened = await find.isVisible();
  if (findOpened) await find.fill(text.split(/\s+/).filter(word => word.length > 3).at(-1) ?? text);
  await delay(500);
  const appFind = findOpened ? {
    count: await page.getByTestId("document-find-count").textContent(),
    viewport: await scroll(preview),
    activeVisible: await preview.locator(".ProseMirror-active-search-match").first().evaluate(el => {
      const viewport = el.closest(".screen-document-view-scroll").getBoundingClientRect();
      const match = el.getBoundingClientRect();
      return match.top >= viewport.top && match.bottom <= viewport.bottom;
    }).catch(() => false),
  } : null;
  if (findOpened) await page.keyboard.press("Escape");
  if (await outline.getAttribute("aria-expanded") === "true") await outline.click();
  const nativeSearch = await target.evaluate(el => {
    const root = el.closest(".tiptap");
    const selection = window.getSelection();
    selection?.collapse(root, 0);
    const found = window.find(el.textContent.trim());
    return {found, inPreview: root.contains(selection?.anchorNode ?? null)};
  });

  const special = [];
  for (const selector of [".equation", ".figure", ".table-block"]) {
    const node = page.locator(editor + " " + selector).last();
    if (!(await node.count())) continue;
    const geometry = () => node.evaluate(el => [el.getBoundingClientRect().height, el.parentElement.scrollHeight]);
    await preview.evaluate(el => { el.scrollTop = 0; });
    await delay(250);
    const offscreen = await geometry();
    await node.evaluate(el => el.scrollIntoView({block:"center"}));
    await delay(350);
    special.push({ selector, offscreen, visible: await geometry() });
  }
  await page.emulateMedia({media:"print"});
  const printVisibility = await page.locator(block).first().evaluate(el => getComputedStyle(el).contentVisibility);
  await page.emulateMedia({media:"screen"});
  return { variant, cold, sweep, beforeJump, afterJump, follow, appFind, nativeSearch, special, printVisibility };
}
