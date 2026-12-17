// SPIKE capture scenario (not a regression test): pnpm browser:test notification-cue-capture
async (page, { brand, expect }) => {
  const origin = page.url().split("/").slice(0, 3).join("/");
  const out = name => `spikes/activity-bar-notification-visibility/captures/${name}.png`;
  const themes = [["light-plum", "Light · Plum(기본)"], ["dark-plum", "Dark · Plum(기본)"], ["light-graphite", "Light · Graphite"], ["dark-graphite", "Dark · Graphite"]];
  const drafts = [["now", "현재"], ["a", "안 A"], ["b", "안 B"], ["ab", "안 A+B"]];
  const measured = {};
  // Remove machine-dependent text (folder paths, account, connection details) before any capture.
  const clean = () => page.evaluate(async () => {
    await document.fonts.ready;
    document.querySelectorAll(".document-path-folder").forEach(element => element.remove());
    document.querySelectorAll("[title]").forEach(element => element.removeAttribute("title"));
    document.activeElement?.blur();
  });
  for (const [theme, title] of themes) {
    const [mode, accent] = theme.split("-");
    await page.evaluate(([prefix, mode, accent]) => {
      localStorage.setItem(prefix + ".uiLanguage", "ko");
      localStorage.setItem(prefix + ".theme", mode);
      localStorage.setItem(prefix + ".accentColor", accent);
    }, [brand.storagePrefix, mode, accent]);
    const dressed = async () => {
      await expect(page.locator("html")).toHaveAttribute("data-theme", mode);
      await expect(page.locator("html")).toHaveAttribute("data-accent", accent);
    };
    await page.setViewportSize({ width: 1960, height: 1000 });
    for (const board of ["drafts", "signals"]) {
      await page.goto(`${origin}/cue-board?board=${board}&title=${encodeURIComponent(title)}`);
      const main = page.getByTestId("cue-board");
      await expect(main).toBeVisible();
      await dressed();
      await page.evaluate(() => document.fonts.ready);
      await main.screenshot({ path: out(`board-${board}-${theme}`), animations: "disabled" });
      if (board === "drafts") measured[theme] = await page.evaluate(() => {
        const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        const rgb = color => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3); };
        const lum = color => { const [r, g, b] = rgb(color).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
        const ratio = (x, y) => { const [a, b] = [lum(x), lum(y)].sort((p, q) => q - p); return +((a + .05) / (b + .05)).toFixed(2); };
        const bar = getComputedStyle(document.querySelector(".cue-board-cells")).backgroundColor;
        return Object.fromEntries([...document.querySelectorAll("[data-cue]")].map(row => {
          const cell = index => row.querySelectorAll(".cue-board-cells > div")[index].lastElementChild;
          const face = button => { const value = getComputedStyle(button).backgroundColor; return value === "rgba(0, 0, 0, 0)" ? bar : value; };
          const one = (index, selector) => {
            const button = cell(index).querySelector("button"), mark = button.querySelector(selector), style = getComputedStyle(mark), box = mark.getBoundingClientRect();
            return { size: [box.width, box.height].map(v => +v.toFixed(1)), markOnFace: ratio(style.backgroundColor, face(button)), iconOnFace: ratio(getComputedStyle(button.querySelector("svg")).color, face(button)),
              markOnIcon: ratio(style.backgroundColor, getComputedStyle(button.querySelector("svg")).color), faceOnBar: ratio(face(button), bar), textOnMark: selector === ".notification-count" ? ratio(style.color, style.backgroundColor) : undefined };
          };
          return [row.dataset.cue, { info: one(1, ".notification-count"), warning: one(2, ".notification-count"), error: one(3, ".notification-count"),
            update: one(5, ".settings-update-dot"), completed: one(8, ".assistant-status"), attention: one(9, ".assistant-status") }];
        }));
      });
    }
    // The real Editor window, all three indicators on.
    await page.setViewportSize({ width: 1440, height: 900 });
    const crops = [];
    for (const [cue, name] of drafts) {
      await page.goto(`${origin}/?cue=${cue}&bell=info&update=1&assistant=completed`);
      await page.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').first().waitFor({ state: "attached" });
      await dressed();
      await expect(page.locator(".activity-bar .assistant-status")).toHaveAttribute("data-status", "completed");
      await expect(page.locator(".activity-bar .settings-update-dot")).toBeVisible();
      await expect(page.locator(".notification-center .notification-count")).toHaveText("1");
      await page.mouse.move(900, 850);
      await page.waitForTimeout(400);
      await clean();
      await page.screenshot({ path: out(`editor-${theme}-${cue}`), animations: "disabled" });
      const crop = async (y, height) => (await page.screenshot({ clip: { x: 0, y, width: 340, height }, animations: "disabled" })).toString("base64");
      crops.push([name, await crop(0, 230), await crop(740, 160)]);
      // What an open list does to the lit button: the open face is the existing pressed one.
      const bell = page.locator(".notification-center > button"), face = () => bell.evaluate(button => getComputedStyle(button).backgroundColor);
      const closed = await face();
      await bell.click();
      await page.mouse.move(900, 850);
      await expect(bell).toHaveAttribute("aria-expanded", "true");
      await page.waitForTimeout(300);
      (measured[theme].bellFace ??= {})[cue] = { closed, open: await face() };
    }
    // The four windows' left edges side by side, unscaled.
    await page.goto(`${origin}/cue-board`);
    await page.evaluate(([title, crops]) => {
      document.body.innerHTML = `<div id="strip" style="width:1420px;padding:12px;background:#808080;color:#fff;font:600 16px Pretendard Variable,sans-serif"><div style="margin-bottom:8px">${title} — 실제 Editor(1440×900) 왼쪽 340px의 위쪽과 아래쪽, 원래 크기</div><div style="display:flex;gap:12px">${crops.map(([name, ...parts]) => `<div>${name}${parts.map(data => `<img style="display:block;width:340px;margin-top:6px" src="data:image/png;base64,${data}">`).join("")}</div>`).join("")}</div></div>`;
      return Promise.all([...document.images].map(image => image.decode()));
    }, [title, crops]);
    await page.setViewportSize({ width: 1460, height: 1000 });
    await page.locator("#strip").screenshot({ path: out(`editor-compare-${theme}`) });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  return measured;
}
