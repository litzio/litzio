async (page, { expect, screenshots, pluginFixture, openPath, waitForExplorerLayout, closeSettingsDialog }) => {
  const manage = async body => {
    const result = await page.evaluate(async body => {
      const response = await fetch("/api/plugins", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      return response.json();
    }, body);
    expect(result.receipt.outcome, JSON.stringify(result)).toBe("success");
    return result;
  };
  if (screenshots) {
    // The capture tour never contacts a public source. All names, artwork and progress are fixtures.
    const ok = { receipt: { outcome: "success" } };
    const official = { sourceId: "official", path: "https://plugins.example.test/", official: true };
    const team = { sourceId: "team", path: "https://team.example.test/", name: "분석팀 배포처" };
    const entries = [
      ["계측 기록", "센서별 측정값을 그래프로 비교합니다.", "ChartLine"],
      ["기록 비교", "두 측정 기록의 차이를 확인합니다.", "ChartSpline"],
      ["실험 일정", "연구실의 장비 예약 일정을 확인합니다.", "CalendarDays"],
      ["단위 변환", "표 안의 길이와 무게 단위를 바꿉니다.", "Ruler"],
      ["보고서 대조", "두 판의 문단과 표를 비교합니다.", "Files"],
      ["사진 정리", "사진을 촬영 날짜별로 묶습니다.", "Images"],
      ["시료 목록", "시료의 수량과 보관 위치를 기록합니다.", "Boxes"],
      ["열 분포", "지점별 온도 변화를 한눈에 봅니다.", "Thermometer"],
      ["장비 점검", "교정 기록과 다음 점검일을 확인합니다.", "Wrench"],
      ["측정 요약", "측정 파일에서 구간별 통계를 구합니다.", "ChartColumn"],
      ["실험 노트", "실험 조건과 관찰 결과를 기록합니다.", "Notebook"],
      ["기록 정리", "측정 파일을 시험 날짜별로 정리합니다.", "FolderTree"],
      ["기준값 비교", "측정값과 지정한 기준값을 대조합니다.", "Scale"],
      ["문서 색인", "문서의 키워드와 위치를 확인합니다.", "BookOpen"],
      ["시험 계획", "시험 항목별 진행 상황을 확인합니다.", "ClipboardList"],
      ["온도 분석", "센서별 온도 분포를 비교합니다.", "Thermometer"],
      ["표 내보내기", "선택한 표를 CSV로 저장합니다.", "Table"],
      ["도표 목록", "문서의 그림과 표에 번호를 붙입니다.", "List"],
      ["자료 검토", "공유 자료의 검토 의견을 모읍니다.", "ClipboardCheck"],
    ].map(([name, description, icon], i) => ({ id: "sample.p" + i, name, description, icon, compatible: true,
      sha256: String(i).padStart(64, "0"), version: i === 1 ? "0.4.2" : "1.2.0" }));
    const catalog = entries.slice(0, 11);
    const local = (e, i) => ({ ...e, iconName: e.icon, installationId: e.id, registrationId: e.id, catalogSha256: e.sha256,
      trusted: true, enabled: i !== 1 && i !== 5, running: i !== 1 && i !== 5, source: { kind: "catalog", sourceId: "official" } });
    const installed = entries.slice(1, 10).map((e, index) => local(e, index + 1));
    const extras = entries.slice(11, -2).map((e, index) => local(e, index + 11));
    Object.assign(installed[0], { version: "0.4.1", catalogSha256: "old", update: { available: true, currentVersion: "0.4.1", sourceVersion: "0.4.2" } });
    Object.assign(installed[1], { healthCheck: "ping", settingsSchema: { properties: { url: { title: "예약 서버 주소", type: "string" } } },
      secrets: { supported: true, declarations: [{ id: "token", title: "접근 토큰", configured: false, required: true }] } });
    Object.assign(installed[2], { source: { kind: "local" } });
    const chart = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 960; canvas.height = 520;
      const c = canvas.getContext("2d");
      c.fillStyle = "#f6f8fb"; c.fillRect(0, 0, 960, 520);
      c.fillStyle = "#182b44"; c.font = "bold 26px sans-serif"; c.fillText("온도 기록   /   6월 12일", 42, 56);
      c.font = "20px sans-serif";
      for (let i = 0; i < 6; i++) {
        c.fillStyle = "#5d6b82"; c.fillText((50 - 5 * i) + " °C", 30, 127 + i * 63);
        c.fillText((10 + i) + ":00", 80 + i * 156, 481);
        c.fillStyle = "#dbe2ed"; c.fillRect(106, 120 + i * 63, 792, 2);
      }
      ["#3461c8", "#008971"].forEach((color, j) => {
        c.strokeStyle = c.fillStyle = color; c.lineWidth = 5;
        c.fillText("●  " + (j ? "출구" : "입구"), 670 + j * 120, 56);
        c.beginPath();
        for (let n = 0; n <= 780; n++) c.lineTo(106 + n, 300 + 104 * j - 123 * Math.sin(n / 285) + 18 * Math.sin(n / 33 + j) + 7 * Math.cos(n / 10));
        c.stroke();
      });
      return canvas.toDataURL().split(",")[1];
    });
    const intro = {
      summary: "측정 파일을 열어 두 센서의 온도 변화를 같은 시간축에서 비교합니다.",
      images: [{ caption: "입구와 출구의 온도 변화", mime: "image/png", base64: chart }],
      features: ["여러 센서의 기록을 겹쳐서 비교합니다.", "그래프에서 구간을 지정해 평균과 최댓값을 구합니다.", "선택한 구간을 표로 복사합니다."],
      notes: ["첫 번째 열에 측정 시각이 있는 CSV 파일을 사용하세요.", "원본 파일은 바뀌지 않습니다."],
    };
    let release, progress, finishUpdate, updates = 0;
    await page.route("**/api/plugin-screens", route => route.fulfill({ json: { screens: installed.filter(p => p.running && ["sample.p0", "sample.p2"].includes(p.id))
      .map(p => ({ plugin: p.id, title: p.name, icon: p.icon, id: "main", primary: true, entry: "screen.jsx" })) } }));
    await page.route("**/api/plugins**", async route => {
      const data = route.request().postDataJSON() ?? {};
      const send = value => route.fulfill({ json: { ...ok, ...value } });
      if (data.action === "source-list") return send({ sources: [official, team] });
      if (data.action === "source-show") return send(data.source === "team" ? { plugins: entries.slice(-2), name: team.name } : { plugins: catalog });
      if (data.action === "about") {
        const e = entries.find(e => e.id === data.id);
        const guide = e === entries[0] || e === entries[1] ? intro : e === entries[2] ? { summary: e.description, features: ["예약 현황을 주간 달력에서 확인합니다."], notes: [], images: [] } : null;
        return send({ id: e.id, sha256: data.sha256, sourceId: data.source, installationId: e.id,
          about: { id: e.id, intro: e === entries[3] ? null : guide,
            usage: { screens: e === entries[3] ? [] : [{ primary: true, title: e.name }], fileActions: [], settings: [], secrets: [], timeseriesReaders: [] } } });
      }
      if (data.action === "update") {
        if (++updates === 2) await new Promise(resolve => { finishUpdate = resolve; });
        const item = installed.find(p => p.id === data.id), next = catalog.find(e => e.id === data.id);
        Object.assign(item, { version: next.version, catalogSha256: next.sha256, update: { available: false } });
      }
      if (data.action === "install") {
        progress = { action: "install", target: data.id, requestId: route.request().url().split("observationId=")[1],
          sourceId: "official", stages: ["checking", "downloading"], willRestart: true, stageStartedAt: Date.now(), download: { received: 320000, total: 800000 } };
        await new Promise(resolve => { release = resolve; });
        installed.push(local(entries[0], 0)); progress = undefined;
      }
      return send({ plugins: installed, applyProgress: progress ? [progress] : [] });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPath(page, pluginFixture.document);
    await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "ko"); localStorage.setItem("litzio.theme", "light"); });
    await page.reload();
    const bar = page.getByTestId("activity-bar").getByRole("button", { name: "플러그인", exact: true });
    const capture = async (name, width = 1440, height = 900) => {
      await page.setViewportSize({ width, height });
      await page.mouse.move(0, 0);
      for (const theme of ["light", "dark"]) {
        await page.evaluate(async theme => {
          localStorage.setItem("litzio.theme", theme);
          window.dispatchEvent(new StorageEvent("storage", { key: "litzio.theme", storageArea: localStorage }));
          await document.fonts.ready;
          await Promise.all([...document.images].map(img => img.decode().catch(() => {})));
        }, theme);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.screenshot({ path: `tmp/shots/${name}-${width}-${theme}.png`, animations: "disabled",
          mask: [page.locator(".activity-bar-status, .document-path, .sidebar-folder-name, .document-start-folder-path")],
          maskColor: await page.getByTestId("activity-bar").evaluate(bar => getComputedStyle(bar).backgroundColor) });
      }
    };
    await bar.click();
    const sidebar = page.locator("#sidebar-plugins");
    const pick = name => sidebar.getByRole("button", { name, exact: true }).click();
    const panel = page.locator("#panel-plugins");
    await expect(sidebar.getByText("계측 기록", { exact: true })).toBeVisible();
    await capture("list");
    await pick("계측 기록");
    await expect(panel.locator("figure")).toBeVisible();
    await capture("official");
    await panel.getByRole("button", { name: /설치/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await capture("ask");
    await page.getByRole("button", { name: "믿고 설치" }).click();
    try {
      await expect(panel.locator(".plugin-apply-metric")).toBeVisible();
      await capture("progress");
    } finally { release?.(); }
    await expect(panel.getByRole("button", { name: "열기", exact: true })).toBeVisible();
    await capture("done");
    await capture("done", 1920, 1080);
    await page.setViewportSize({ width: 1440, height: 900 });
    await panel.getByRole("button", { name: "더 보기" }).click();
    await page.getByRole("menuitem", { name: "제거…" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await capture("remove");
    await page.keyboard.press("Escape");
    await pick("실험 일정");
    await expect(panel.locator('input[type="password"]')).toBeVisible();
    await capture("setup");
    await pick("더 보기");
    await page.getByRole("menuitem", { name: "배포처 관리" }).click();
    await expect(page.locator("#panel-plugin-sources select")).toBeVisible();
    await capture("sources");
    await pick("기록 비교");
    await expect(panel.getByText(/새 버전 0.4.2/)).toBeVisible();
    await capture("update", 2560, 1392);
    await pick("단위 변환");
    await expect(panel.getByText("따로 열리는 화면", { exact: false })).toBeVisible();
    await capture("simple", 2560, 1392);
    await page.setViewportSize({ width: 640, height: 900 });
    await bar.click();
    await expect(sidebar).toBeVisible();
    await capture("list", 640);
    await pick("계측 기록");
    await expect(sidebar).toBeHidden();
    await expect(panel.locator("figure")).toBeVisible();
    await capture("detail", 640);
    await page.setViewportSize({ width: 1440, height: 900 });
    await waitForExplorerLayout(page);
    if (await bar.getAttribute("aria-expanded") !== "true") await bar.click();
    installed.push(...extras);
    await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
    const group = sidebar.getByRole("button", { name: /^공식 배포처/ });
    await expect(sidebar.getByText("16", { exact: true })).toBeVisible();
    await sidebar.locator(".plugin-items").evaluate(node => node.scrollTop = 0);
    await expect(group).toBeInViewport();
    await capture("pinned");
    const query = sidebar.getByRole("searchbox");
    await query.fill("온도");
    await expect(sidebar.getByText("온도 분석", { exact: true })).toBeVisible();
    await capture("search");
    await query.clear();
    for (const item of [installed[2], installed[3]]) Object.assign(item, { version: "1.1.0", update: { available: true, sourceVersion: "1.2.0" } });
    await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
    await pick("모두 업데이트 3");
    try {
      await expect(sidebar.getByRole("status", { name: "3개 중 2번째 업데이트 중" })).toBeVisible();
      await expect.poll(() => !!finishUpdate).toBe(true);
      await capture("batch");
    } finally { finishUpdate?.(); }
    await expect.poll(() => updates).toBe(3);
    for (const item of installed) item.update = { available: false };
    await pick("업데이트 확인");
    await expect(sidebar.getByText("최신 버전", { exact: true })).toBeVisible();
    await capture("latest");
    return;
  }

  // Simulate the Web Crypto API on non-loopback HTTP. The scenario fixture closes
  // this page during teardown, which also removes its page-scoped init script.
  await page.addInitScript(() => {
    Object.defineProperty(Crypto.prototype, "randomUUID", { value: undefined });
  });
  await page.reload();
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe("undefined");

  const { directory: input, source: to } = pluginFixture.catalog;
  await manage({ action: "publish", input, to });
  // Hold one version's about response while a second selection loads. The extra
  // catalog rows are display-only. Installation below uses the real fixture.
  let release, started = false;
  const gate = new Promise(resolve => { release = resolve; });
  let reads = 0, failures = 0;
  await page.route("**/api/plugins", async route => {
    const data = route.request().postDataJSON();
    if (data?.action === "source-show") {
      const response = await route.fetch();
      const json = await response.json();
      const item = json.plugins[0];
      json.plugins.push({ ...item, extensions: [".blf"], id: "fixture.reader", name: "Reader", description: "Measurements" },
        { ...item, extensions: undefined, id: "fixture.old", name: "Old source" },
        { ...item, id: "fixture.notes", name: "User notes" }, { ...item, id: "fixture.overview", name: "Usage" });
      return route.fulfill({ response, json });
    }
    if (data?.action !== "about" || !data.source) return route.continue();
    const { id, source: sourceId, sha256 } = data;
    if (id === "fixture.official") { ++reads; return route.continue(); }
    if (id === "fixture.old" && !failures++) return route.fulfill({ json: { receipt: { outcome: "failure" } } });
    if (id === "fixture.reader") { started = true; await gate; }
    const usage = { screens: [], fileActions: [], settings: [], secrets: [],
      timeseriesReaders: [{ operation: "read", title: "Log", extensions: [".blf", ".csv"], definitionExtension: ".dbc" }] };
    const intro = { summary: "<b>Read signals</b>", features: ["Plot"], notes: [], images: [
      { caption: "Overview", mime: "image/png", base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" },
    ] };
    if (id === "fixture.notes" || id === "fixture.overview") {
      const readme = id === "fixture.notes";
      const markdown = readme ? [
        "DeveloperOnly ![unavailable](../outside.png)", "", "[t <foo@bar.com>](https://invalid.example/)", "", "After link",
      ].join("\n") : [
        "---", "title: hidden", "---", "# Usage", "", "Searchable **overview** [jump](#한글-제목)",
        '<script>window.badIntro=true</script><img src="https://invalid.example/probe.png">',
        "[blocked](javascript:alert(1)) [path](notes.md) [site](https://invalid.example/)",
        "![outside](../outside.png) ![remote](https://invalid.example/probe.png)", "",
        "![Diagram](plot.png)", "", "[![Visit](plot.png)](https://invalid.example/visit)", "",
        "## 한글 제목", "", "|column".repeat(256) + "|",
        "|---".repeat(256) + "|", "|data|", "", "```", "x".repeat(1000), "```",
      ].join("\n");
      const overview = { source: readme ? "readme" : "overview", markdown,
        images: readme ? [] : [{ file: "plot.png", introIndex: 0 }] };
      return route.fulfill({ json: { id, sourceId, sha256, receipt: { outcome: "success" },
        about: { formatVersion: 1, id, usage, intro: readme ? null : intro, overview } } });
    }
    return route.fulfill({ json: { id, sourceId, sha256, receipt: { outcome: "success" },
      about: id === "fixture.old" ? null : { formatVersion: 1, id, usage, intro } } });
  });
  const openPlugins = async () => {
    await page.keyboard.press("Control+/");
    await page.getByRole("combobox").fill(">Plugins");
    await page.getByRole("option", { name: "Plugins", exact: true }).click();
  };
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const categories = page.getByRole("navigation", { name: "Settings categories" });
  await expect(categories).toBeVisible();
  await expect(categories.getByRole("button", { name: "Manage plugins", exact: true })).toHaveCount(0);
  await closeSettingsDialog(page);
  await openPlugins();
  const panel = page.locator("#panel-plugins");
  const sidebar = page.locator("#sidebar-plugins");
  const bar = page.getByTestId("activity-bar");
  const pick = name => sidebar.getByRole("button", { name, exact: true });
  const manager = page.getByRole("tab", { name: /^Plugin: / });
  const search = sidebar.getByRole("searchbox", { name: "Find plugins" });
  await expect(search).toBeFocused();
  await expect(manager).toHaveCount(0);
  await expect(pick("Official fixture")).toBeVisible();
  await expect(sidebar.locator('.plugin-group button[aria-expanded] > span').first()).toHaveCSS('font-weight', '600');
  await expect(pick("Reader").getByText("Reader", { exact: true })).toHaveCSS('font-weight', '400');
  expect(reads).toBe(0);
  await expect(sidebar.getByRole("switch")).toHaveCount(0);
  await search.fill(".BLF");
  await expect.poll(() => started).toBe(true);
  await expect(pick("Reader")).toBeVisible();
  await search.press("ArrowDown");
  await expect(search).toBeFocused();
  await expect(manager).toHaveCount(0);
  await search.press("Enter");
  await expect(manager).toHaveText("Plugin: Reader");
  await search.fill("");
  const old = pick("Old source");
  await old.click();
  await expect(panel.getByText("Could not load plugin information.")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Install Old source" })).toBeEnabled();
  await panel.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => failures).toBe(2);
  const late = page.waitForResponse(response => response.url().endsWith("/api/plugins") &&
    response.request().method() === "POST" && response.request().postDataJSON()?.id === "fixture.reader");
  release();
  await (await late).finished();
  await expect(panel.getByText("<b>Read signals</b>")).toHaveCount(0);

  await expect(panel.getByRole("article", { name: "Old source" })).toBeVisible();
  await old.press("ArrowDown");
  await expect(pick("Reader")).toBeFocused();
  await expect(panel.getByText("<b>Read signals</b>")).toBeVisible();
  await expect(panel.getByText(/Click a .blf file/)).toBeVisible();
  await expect(panel.getByText(/Right-click a .csv file.*Time series viewer → Log/)).toBeVisible();
  await expect(panel.getByText(/.dbc definition file/)).toBeVisible();
  await expect(pick("Reader").getByText("Reader", { exact: true })).toHaveCSS('font-weight', '600');
  await expect(panel.locator(".plugin-intro h4").first()).toHaveCSS('font-size', '16px');
  await expect(panel.locator(".plugin-guide h4")).toHaveCSS('font-size', '16px');
  const zoom = panel.getByRole("button", { name: "Enlarge Overview" });
  const image = page.getByRole("dialog", { name: "Overview" });
  await zoom.click();
  await expect(image).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(image).toBeHidden();
  await zoom.click();
  await page.mouse.click(5, 5);
  await expect(image).toBeHidden();
  const attempted = [];
  await page.route(/invalid\.example|outside\.png|\/api\/media/, route => {
    attempted.push(route.request().url());
    return route.fulfill({ status: 200, body: "" });
  });
  await pick("User notes").click();
  await expect(panel.getByText("From this plugin's README.")).toBeVisible();
  await expect(panel.getByText("DeveloperOnly unavailable")).toBeVisible();
  await expect(panel.locator(".plugin-overview a")).toHaveText(["t foo@bar.com"]);
  await search.fill("DeveloperOnly");
  await expect(pick("User notes")).toHaveCount(0);
  await search.fill("searchable overview");
  await pick("Usage").click();
  const overview = panel.locator(".plugin-overview");
  await expect(panel.getByRole("heading", { name: "Usage", exact: true })).toHaveCount(1);
  await expect(overview).not.toContainText("title: hidden");
  await expect(overview).toContainText("<script>window.badIntro=true</script>");
  await expect(overview).toContainText("outside remote");
  await expect(overview.locator("script, h1, [onerror]")).toHaveCount(0);
  await expect(overview.getByRole("link")).toHaveText(["jump", "site", ""]);
  await expect(overview.getByRole("img", { name: "Diagram" })).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(overview.locator("figcaption")).toHaveText("Diagram");
  await overview.getByRole("button", { name: "Enlarge Diagram" }).press("Enter");
  await expect(page.getByRole("dialog", { name: "Diagram" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await overview.getByRole("link", { name: "jump" }).click();
  await expect(overview.getByRole("heading", { name: "한글 제목", level: 2 })).toBeFocused();
  await expect(overview.locator("table, pre")).toHaveCount(2);
  expect(await overview.locator("table, pre").evaluateAll(nodes =>
    nodes.every(node => node.scrollWidth > node.clientWidth && getComputedStyle(node).overflowX === "auto"))).toBe(true);
  expect(await panel.locator("article").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await page.evaluate(() => !!window.badIntro)).toBe(false);
  expect(attempted).toEqual([]);
  await page.evaluate(() => {
    window.previousOpen = window.open;
    window.open = (...args) => { window.openedIntro = args; return null; };
  });
  try {
    await overview.getByRole("link", { name: "site" }).click();
    expect(await page.evaluate(() => window.openedIntro)).toEqual(["https://invalid.example/", "_blank", "noopener"]);
    await overview.getByRole("img", { name: "Visit" }).click();
    expect(await page.evaluate(() => window.openedIntro)).toEqual(["https://invalid.example/visit", "_blank", "noopener"]);
  } finally {
    await page.evaluate(() => { window.open = window.previousOpen; delete window.previousOpen; delete window.openedIntro; });
  }
  await search.clear();
  await pick("Reader").click();
  // Settings can also be reached through Command Center while the Activity bar is hidden.
  await page.keyboard.press("F11");
  const fullscreen = page.locator(".app-shell--fullscreen");
  await expect(fullscreen).toBeVisible();
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox").fill(">Settings");
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await expect(categories).toBeVisible();
  await closeSettingsDialog(page);
  await expect(fullscreen).toBeVisible();
  await page.keyboard.press("F11");
  await expect(fullscreen).toHaveCount(0);
  await openPlugins();
  await expect(search).toBeFocused();
  await expect(manager).toHaveText("Plugin: Reader");
  await search.fill("official");
  await search.press("ArrowDown");
  const heading = panel.getByRole("heading", { name: "Official fixture", exact: true });
  await expect(heading.locator("svg.lucide-wrench")).toBeVisible();
  await expect(panel.getByText("How to use")).toBeVisible();
  expect(reads).toBe(1);
  const trigger = panel.getByRole("button", { name: "Install Official fixture", exact: true });
  const top = () => panel.locator(".plugin-body").evaluate(node => node.getBoundingClientRect().top);
  const before = await top();
  await trigger.click();
  expect(await top()).toBe(before);
  const trust = page.getByRole("dialog", { name: "Confirm installation" });
  await trust.getByRole("button", { name: "Cancel" }).click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  let resume;
  const wait = new Promise(resolve => { resume = resolve; });
  await page.route("**/api/plugins?observationId=*", async route => { await wait; await route.continue(); });
  const installing = Promise.all([
    page.waitForResponse(response => response.url().includes("/api/plugins?observationId=") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.action === "install"),
    trust.getByRole("button", { name: "Trust and install", exact: true }).click(),
  ]);
  try {
    await expect(panel.getByText("Installing", { exact: true })).toBeVisible();
    await expect(sidebar.getByText("Installing", { exact: true })).toBeVisible();
    expect(await top()).toBe(before);
  } finally { resume(); }
  const [install] = await installing;
  const result = await install.json();
  expect(result.receipt?.outcome, JSON.stringify(result)).toBe("success");
  const start = panel.getByText("Installed. Here’s how to get started.");
  await expect(start).toBeVisible();
  expect(await top()).toBe(before);
  await expect(pick("Official fixture")).toHaveCount(1);
  await bar.getByRole("button", { name: "Expand Explorer" }).click();
  await expect(start).toBeVisible();
  await bar.getByRole("button", { name: "Plugins", exact: true }).click();
  await expect(search).toHaveValue("official");
  await bar.getByRole("button", { name: "Workflows", exact: true }).click();
  await expect(start).toBeHidden();
  await pick("Official fixture").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Turn off" }).click();
  await expect(sidebar.getByText("Off", { exact: true })).toBeVisible();
  await expect(start).toBeHidden();
  await pick("Official fixture").press("Shift+F10");
  // The switch is already checked during activation, when disabling or removing can still cancel enable.
  const enable = async control => {
    const enabled = page.waitForResponse(response => response.url().endsWith("/api/plugins") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.action === "enable" &&
      response.request().postDataJSON().id === "fixture.official");
    await control.click();
    expect((await (await enabled).json()).receipt.outcome).toBe("success");
  };
  await enable(page.getByRole("menuitem", { name: "Turn on" }));
  await expect(sidebar.getByText("Off", { exact: true })).toHaveCount(0);
  await expect(start).toBeHidden();
  await page.getByRole("button", { name: "Close Workflows", exact: true }).click();
  await expect(manager).toHaveCount(1);
  await expect(start).toBeVisible();
  await expect(panel.getByText(/Official source/)).toBeVisible();
  await expect(heading.locator("svg.lucide-wrench")).toBeVisible();
  const toggle = panel.getByRole("switch", { name: "Enable Official fixture" });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await enable(toggle);
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
  await expect(panel.getByRole("button", { name: "Open", exact: true })).toHaveCount(0);
  await panel.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Remove…" }).click();
  const remove = page.getByRole("dialog", { name: "Remove Official fixture?" });
  await expect(remove.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(toggle).toBeDisabled();
  expect(await top()).toBe(before);
  await remove.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(trigger).toBeEnabled();
  await expect(page.getByText("The selected plugin is no longer available.", { exact: true })).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
  await page.getByRole("button", { name: "Close Plugin: Official fixture", exact: true }).click();
  await expect(manager).toHaveCount(0);
  await expect(bar.getByRole("button", { name: /Official fixture/ })).toHaveCount(0);
  const documentTab = page.getByRole("tablist", { name: "Documents" }).getByRole("tab", { selected: true });
  await expect(documentTab).toBeFocused();
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox").fill(">fixture.official");
  await expect(page.getByRole("option")).toHaveCount(0);
  await page.keyboard.press("Escape");
  // Wait for Command Center to return focus before search.clear() sends Delete.
  await expect(documentTab).toBeFocused();

  // A failed check affects only the detail. An apply failure stays with its item.
  const samples = ["A", "B", "C"].map(name => ({ id: "sample." + name, name, enabled: false, update: { available: true } }));
  delete samples[0].update;
  samples[2].source = { kind: "local" };
  let checkResult;
  const failed = { stageStartedAt: 1, finishedAt: 2, stages: ["checking"], error: "Offline" };
  const applyProgress = [
    { ...failed, target: "fixture.official", action: "install", sourceId: install.request().postDataJSON().source },
    { ...failed, target: "sample.B", action: "update" },
    { ...failed, target: "sample.C", action: "install", sourceId: install.request().postDataJSON().source },
  ];
  await page.route("**/api/plugins?progress=1", route => route.fulfill({ json: { applyProgress } }));
  let releaseBatch, batchGate, releaseRemoval;
  const removal = new Promise(resolve => { releaseRemoval = resolve; });
  await page.route("**/api/plugins", async route => {
    if (route.request().method() !== "GET") {
      const data = route.request().postDataJSON();
      if (data?.action === "update") {
        await batchGate;
        samples.find(item => item.id === data.id).update = { available: false };
      } else if (data?.action === "check-updates" && data.id === "sample.A") {
        samples[0].update = await checkResult;
      } else if (data?.action === "unregister") {
        await removal;
        return route.fulfill({ json: { receipt: { outcome: "failure" }, code: "source_permission" } });
      } else if (data?.action !== "check-updates") return route.continue();
    }
    await route.fulfill({ json: { plugins: samples, receipt: { outcome: "success" } } });
  });
  await search.clear();
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await expect(pick("Official fixture").getByText("Plugin error")).toBeVisible();
  await pick("Official fixture").click();
  await expect(panel.getByRole("list", { name: "Plugin apply progress" })).toBeVisible();
  // C was installed from a folder after a failed catalog install.
  await expect(pick("C").getByText(/New version/)).toBeVisible();
  await expect(pick("C").getByText("Plugin error")).toHaveCount(0);
  await pick("A").click();
  await expect(manager).toHaveText("Plugin: A");
  const beforeCheck = await top();
  for (const error of [undefined, "Offline"]) {
    let finishCheck;
    checkResult = new Promise(resolve => { finishCheck = resolve; });
    try {
      await panel.getByRole("button", { name: "More", exact: true }).click();
      await page.getByRole("menuitem", { name: "Check this plugin for updates" }).click();
      await expect(panel.getByText("Checking…", { exact: true })).toBeVisible();
      expect(await top()).toBe(beforeCheck);
    } finally { finishCheck({ available: false, error }); }
    await expect(panel.getByText(error ? "Update check failed" : "Up to date", { exact: true })).toBeVisible();
    expect(await top()).toBe(beforeCheck);
  }
  await expect(pick("A").getByText("Plugin error")).toHaveCount(0);
  await pick("A").press("Shift+F10");
  await page.getByRole("menuitem", { name: "Remove…" }).click();
  const sent = page.waitForRequest(request => request.url().endsWith("/api/plugins") &&
    request.method() === "POST" && request.postDataJSON()?.action === "unregister");
  try {
    await page.getByRole("dialog", { name: "Remove A?" }).getByRole("button", { name: "Remove", exact: true }).click();
    await sent;
    await pick("B").click();
    await expect(manager).toHaveText("Plugin: B");
  } finally { releaseRemoval(); }
  await expect(page.getByRole("alert").filter({ hasText: /A .*Access denied/ })).toBeVisible();
  await expect(pick("B").getByText("Plugin error")).toBeVisible();
  await expect(panel.getByRole("list", { name: "Plugin apply progress" })).toBeVisible();
  // Replacement from another source is recorded as an install, ahead of the failed update.
  applyProgress.unshift({ target: "sample.B", action: "install", stages: ["replacing"], stageStartedAt: 3, finishedAt: 4 });
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await expect(pick("B").getByText("Plugin error")).toHaveCount(0);
  await expect(panel.getByRole("list", { name: "Plugin apply progress" })).toHaveCount(0);
  // A failed replacement has no install error on the installed row once the user leaves.
  samples.push({ id: "fixture.official", name: "Local copy", source: { kind: "local" }, enabled: false });
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await pick("Local copy").click();
  await panel.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Get from official source…" }).click();
  let releaseReplacement;
  const replacement = new Promise(resolve => { releaseReplacement = resolve; });
  await page.route("**/api/plugins?observationId=*", async route => {
    await replacement;
    await route.fulfill({ json: { receipt: { outcome: "failure" }, code: "source_permission" } });
  }, { times: 1 });
  const replacing = page.waitForRequest(request => request.url().includes("/api/plugins?observationId=") &&
    request.postDataJSON()?.replace === true);
  try {
    await page.getByRole("button", { name: "Get from this source", exact: true }).click();
    await replacing;
    await pick("A").click();
    await expect(manager).toHaveText("Plugin: A");
  } finally { releaseReplacement(); }
  await expect(page.getByRole("alert").filter({ hasText: /Local copy .*Access denied/ })).toBeVisible();
  samples.pop();
  await page.getByRole("button", { name: "Close Plugin: A", exact: true }).click();

  // The installed heading owns a single line, even with the overlay’s smaller width.
  const all = sidebar.getByRole("button", { name: "Update all (3)", exact: true });
  const firstTop = () => sidebar.locator(".plugin-item").first().evaluate(row => row.getBoundingClientRect().top);
  for (const width of [1440, 640]) {
    await page.setViewportSize({ width, height: 900 });
    await waitForExplorerLayout(page);
    if (await bar.getByRole("button", { name: "Plugins", exact: true }).getAttribute("aria-expanded") !== "true")
      await bar.getByRole("button", { name: "Plugins", exact: true }).click();
    for (const item of samples) item.update = { available: true };
    await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
    await expect(all).toBeEnabled();
    await expect(pick("A")).toBeInViewport();
    const y = await firstTop();
    batchGate = new Promise(resolve => { releaseBatch = resolve; });
    try {
      await all.click();
      const progress = sidebar.getByRole("status", { name: "Updating 1 of 3" });
      await expect(progress).toBeVisible();
      await expect(progress.getByText("1 of 3", { exact: true })).toBeVisible();
      await progress.hover();
      await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText("Updating 1 of 3");
      expect(await firstTop()).toBe(y);
    } finally { releaseBatch(); }
    const latest = sidebar.getByText("Up to date", { exact: true });
    await expect(latest).toBeVisible();
    expect(await firstTop()).toBe(y);
    const checkAll = sidebar.getByRole("button", { name: "Check for updates", exact: true });
    await checkAll.click();
    await expect(checkAll).toBeEnabled();
    await expect(latest).toBeVisible();
    expect(await firstTop()).toBe(y);
  }
}
