import { chromium } from "@playwright/test";
import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { once } from "node:events";
import { join, basename, dirname, resolve } from "node:path";
import { cpus, tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { containment } from "./containment.mjs";
import { checkCompare } from "./check.mjs";
import { checkEditor, createEditorSample } from "./editor-check.mjs";

const { SPIKE_ORIGIN, SPIKE_DOCUMENT, SPIKE_RESULTS, SPIKE_BUILD_LOG, SPIKE_RESUME } = process.env;
if (!SPIKE_ORIGIN || !SPIKE_DOCUMENT || !SPIKE_RESULTS) {
  throw new Error("Set SPIKE_ORIGIN, SPIKE_DOCUMENT and SPIKE_RESULTS.");
}
const mode = process.argv[2] ?? "compare";
const right = ".screen-document-view-scroll";
const primary = '.document-scroll[data-active="true"]';
const button = (page, name) => page.getByRole("button", { name, exact: true });
const profile = join(tmpdir(), "litzio-browser-profile", "document-view-layout-cost");
await mkdir(SPIKE_RESULTS, { recursive: true });
const browser = await chromium.launchPersistentContext(profile, {
  channel: "chrome", headless: false, viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1, args: ["--window-size=1920,1080"],
});

async function openFolder(page) {
  await page.route(new URL(SPIKE_ORIGIN).href, route => route.fulfill({
    contentType: "text/html", body: "<!doctype html>",
  }), {times: 1});
  await page.goto(SPIKE_ORIGIN);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("litzio.uiLanguage", "en");
  });
  await page.reload();
  await button(page, "Open folder…").first().click();
  await button(page, "Edit path").click();
  await page.getByTestId("folder-path").fill(resolve(dirname(SPIKE_DOCUMENT), ".."));
  await page.getByTestId("folder-open").click();
}

async function openCompare(page, name = basename(SPIKE_DOCUMENT, ".md")) {
  const panel = page.getByRole("tabpanel", { name: "문서 가져오기", exact: true });
  const back = page.getByRole("button", {name: /^(Back to |돌아가기: )변환한 문서$/});
  if (await back.isVisible()) await back.click();
  if (!(await panel.isVisible())) await button(page, "문서 가져오기").click();
  await panel.getByRole("region", {name: "변환한 문서", exact: true}).waitFor();
  const saved = panel.getByRole("button", { name: new RegExp("^" + name.replaceAll(".", "\\.") + " ") });
  if (!(await saved.isVisible())) {
    await button(page, "문서 고르기").click();
    await page.getByRole("option", { name: name + ".pdf", exact: true }).dblclick();
    await button(page, "취소").click();
  }
  const collapse = button(page, "Collapse Explorer");
  if (await collapse.isVisible()) await collapse.click();
  await saved.click();
  const source = page.getByRole("region", { name: "원본 PDF", exact: true });
  await source.locator("[data-source-page]").first().waitFor();
  await page.locator(right + " .tiptap > [data-source-path]").first().waitFor({state: "attached"});
  await page.getByRole("combobox", { name: "훑어보기 배율" }).selectOption("0.5");
  const follow = page.getByRole("checkbox", { name: "함께 스크롤", exact: true });
  if (!(await follow.isChecked())) await follow.check();
  const outline = button(page, "개요");
  if (await outline.getAttribute("aria-expanded") === "true") await outline.click();
  return source;
}

async function openEditor(page, file) {
  const folder = page.getByRole("treeitem", {name: basename(dirname(file)), exact: true});
  if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
  await page.getByRole("treeitem", {name: basename(file), exact: true}).click();
  await page.locator(primary + " .tiptap > [data-source-path]").first().waitFor({state: "attached"});
}

async function saveTrace(cdp, filename) {
  const ended = new Promise(resolve => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.end");
  const {stream} = await ended;
  const output = createWriteStream(filename);
  try {
    for (;;) {
      const {data, base64Encoded, eof} = await cdp.send("IO.read", {handle: stream, size: 1024 * 1024});
      if (!output.write(base64Encoded ? Buffer.from(data, "base64") : data)) await once(output, "drain");
      if (eof) break;
    }
  } finally {
    output.end();
    await once(output, "finish");
    await cdp.send("IO.close", {handle: stream});
  }
}

async function builds() {
  return SPIKE_BUILD_LOG ? (await readFile(SPIKE_BUILD_LOG, "utf8")).trim().split(/\s+/).filter(Boolean).map(Number) : [];
}

function cpuTimes() {
  let idle = 0, total = 0;
  for (const {times} of cpus()) {
    idle += times.idle;
    total += Object.values(times).reduce((sum, value) => sum + value, 0);
  }
  return {idle, total};
}

async function waitForQuiet() {
  if (!SPIKE_BUILD_LOG) return;
  let good = 0;
  while (good < 3) {
    const before = cpuTimes();
    await delay(1000);
    const after = cpuTimes();
    const load = 1 - (after.idle - before.idle) / (after.total - before.total);
    const recentBuild = Date.now() - ((await builds()).at(-1) ?? 0) < 5000;
    good = load < 0.20 && !recentBuild ? good + 1 : 0;
  }
}

async function completed(name) {
  return SPIKE_RESUME === "1" && await access(join(SPIKE_RESULTS, name + ".json")).then(() => true, () => false);
}

async function measure(page, viewport, surface, variant, run, diagnostic = false) {
  const cdp = await page.context().newCDPSession(page);
  const name = `${surface}-${variant}-${run}`;
  const box = await viewport.boundingBox();
  await page.mouse.move(box.x + (surface === "read" || surface === "edit" ? box.width / 2 : 32), box.y + box.height / 2);
  await delay(1200);
  const initial = await viewport.evaluate(el => {
    el.scrollTop = 0;
    const right = document.querySelector(".screen-document-view-scroll") ?? el;
    const blocks = right.querySelectorAll(".tiptap > [data-source-path]");
    const blockStyle = getComputedStyle(blocks[0]);
    return { distance: el.scrollHeight - el.clientHeight, viewport: [innerWidth, innerHeight], dpr: devicePixelRatio,
      blocks: blocks.length, contentVisibility: blockStyle.contentVisibility, contain: blockStyle.contain,
      pages: el.querySelectorAll("[data-source-page]").length };
  });
  if (initial.distance < 600) throw new Error("The long document did not load.");
  const targetDistance = diagnostic ? Math.min(4800, initial.distance) : initial.distance;
  const categories = ["devtools.timeline", "blink.user_timing", "disabled-by-default-devtools.timeline"];
  if (diagnostic) categories.push("disabled-by-default-devtools.timeline.invalidationTracking",
    "disabled-by-default-devtools.timeline.stack");
  const began = Date.now();
  const startedAt = new Date(began).toISOString();
  await cdp.send("Tracing.start", {categories: categories.join(","), transferMode: "ReturnAsStream"});
  await viewport.evaluate((el, distance) => {
    const right = document.querySelector(".screen-document-view-scroll") ?? el;
    const sample = { frames: [], tasks: [], loafs: [], rightMoves: 0 };
    const follow = () => sample.rightMoves++;
    right.addEventListener("scroll", follow, {passive: true});
    const tasks = new PerformanceObserver(list => sample.tasks.push(...list.getEntries().map(e => e.toJSON())));
    const loafs = new PerformanceObserver(list => sample.loafs.push(...list.getEntries().map(e => e.toJSON())));
    tasks.observe({type:"longtask"});
    loafs.observe({type:"long-animation-frame"});
    el.addEventListener("wheel", () => {
      sample.start = performance.now();
      performance.mark("layout-spike-start");
    }, {once: true, capture: true});
    let last;
    let frame;
    const sampleFrame = time => {
      if (sample.start !== undefined) {
        if (last !== undefined) sample.frames.push(time - last);
        last = time;
        if (el.scrollTop >= distance - 2) {
          sample.end = time;
          performance.mark("layout-spike-end");
          return;
        }
      }
      frame = requestAnimationFrame(sampleFrame);
    };
    frame = requestAnimationFrame(sampleFrame);
    window.layoutSpikeFinish = () => {
      cancelAnimationFrame(frame);
      tasks.disconnect();
      loafs.disconnect();
      right.removeEventListener("scroll", follow);
      const canvas = [...el.querySelectorAll("[data-source-page] canvas")].at(-1);
      return {...sample, rightTop: right.scrollTop, position: el.scrollTop,
        distance: el.scrollHeight - el.clientHeight, canvas: canvas && [canvas.width, canvas.height]};
    };
  }, targetDistance);
  for (let step = 0; step <= Math.ceil(targetDistance / 600); step++) {
    const start = performance.now();
    await page.mouse.wheel(0, 600);
    await delay(Math.max(0, 16 - (performance.now() - start)));
  }
  await delay(650);
  const detail = await page.evaluate(() => window.layoutSpikeFinish());
  const finished = Date.now();
  if (SPIKE_BUILD_LOG) await delay(2100);
  const contaminated = (await builds()).some(at => at >= began && at <= finished + 2000);
  const output = contaminated ? `${name}-build-${began}` : name;
  await saveTrace(cdp, join(SPIKE_RESULTS, output + ".trace.json"));
  await cdp.detach();
  const {start, end, frames, tasks, rightMoves, position, distance} = detail;
  const summary = { name, startedAt, ...initial, targetDistance, endDistance: distance, position, rightMoves, rightTop:detail.rightTop,
    canvas: detail.canvas, ms: Math.round(end - start),
    frame50: frames.filter(ms => ms > 50).length, frame150: frames.filter(ms => ms > 150).length,
    task150: tasks.filter(e => e.startTime < end && e.startTime + e.duration > start && e.duration > 150).length };
  console.log(JSON.stringify({...summary, contaminated}));
  if (contaminated) return false;
  if (!end) throw new Error("Wheel sequence did not reach the end.");
  await writeFile(join(SPIKE_RESULTS, name + ".json"), JSON.stringify({summary, ...detail}));
  return true;
}

try {
  console.log(browser.browser()?.version() ?? await browser.pages()[0].evaluate(() => navigator.userAgent));
  const page = await browser.newPage();
  const sample = mode === "editor-check"
    ? await createEditorSample(await mkdtemp(join(dirname(dirname(SPIKE_DOCUMENT)), "layout-check-"))) : null;
  await openFolder(page);
  const style = await page.addStyleTag({content: "/* Containment trial */"});
  const variant = async (surface, value) => style.evaluate((el, {css, deferCaret}) => {
    el.textContent = css;
    globalThis.layoutSpikeDeferCaret = deferCaret;
  }, {css: containment(surface, value), deferCaret: value === "lazy"});
  if (mode === "compare" || mode === "diagnose") {
    const plan = mode === "compare"
      ? [["base", "auto", "layout", "lazy"], ["layout", "lazy", "auto", "base"], ["lazy", "base", "layout", "auto"]]
      : [["base"]];
    for (const [round, variants] of plan.entries()) {
      for (const value of variants) {
        if (await completed(`${mode}-${value}-${round + 1}`)) continue;
        do {
          await variant("compare", value);
          const viewport = await openCompare(page);
          await waitForQuiet();
          if (await measure(page, viewport, mode, value, round + 1, mode === "diagnose")) break;
          console.log("External build overlapped the trial; waiting and repeating.");
          await waitForQuiet();
        } while (true);
      }
    }
  } else if (mode === "check") {
    for (const value of ["base", "auto", "layout", "lazy"]) {
      await variant("compare", value);
      const viewport = await openCompare(page);
      const result = await checkCompare(page, viewport, value);
      await writeFile(join(SPIKE_RESULTS, "check-" + value + ".json"), JSON.stringify(result));
      console.log(JSON.stringify(result));
    }
  } else if (mode === "editor") {
    await openEditor(page, SPIKE_DOCUMENT);
    for (const view of ["Read", "Edit"]) {
      await page.getByTestId(view === "Read" ? "view-read" : "view-visual").click();
      for (let run = 1; run <= 3; run++) {
        const surface = view.toLowerCase();
        if (await completed(`${surface}-base-${run}`)) continue;
        do {
          await waitForQuiet();
        } while (!await measure(page, page.locator(primary), surface, "base", run));
      }
    }
  } else if (mode === "editor-check") {
    const response = await page.request.post(new URL("/api/highlight-sets", SPIKE_ORIGIN).href, {
      headers: {Connection: "close", Origin: new URL(SPIKE_ORIGIN).origin},
      data: {action: "create", path: sample, name: "Layout probe", words: [{text: "Unique anchor marker", color: "red"}]},
    });
    if (!response.ok()) throw new Error("Synthetic highlight set could not be created.");
    await openEditor(page, sample);
    await page.getByTestId("view-read").click();
    const outline = button(page, "Outline");
    const moveByOutline = async () => {
      if (await outline.getAttribute("aria-pressed") !== "true") await outline.click();
      await page.getByTestId("outline").getByRole("button", {name:"Landing target",exact:true}).click();
    };
    for (const value of ["base", "auto", "layout"]) {
      const result = await checkEditor(page, page.locator(primary), value, SPIKE_RESULTS, moveByOutline,
        () => variant("editor", value));
      await writeFile(join(SPIKE_RESULTS, "editor-check-" + value + ".json"), JSON.stringify(result));
      console.log(JSON.stringify(result));
    }
  } else {
    throw new Error("Expected compare, diagnose, check, editor or editor-check.");
  }
} finally {
  await browser.close();
}
