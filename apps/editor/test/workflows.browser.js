async (page, { expect, pluginFixture, screenshots, brand }) => {
  if (!screenshots) {
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
    const clock = await page.evaluate(() => {
      // Skew this page's clock while the Host and the shared browser context keep their own clocks.
      const fixed = Date.UTC(2000, 0, 1);
      globalThis.Date = new Proxy(Date, {
        apply: target => new target(fixed).toString(),
        construct: (target, args, constructor) => Reflect.construct(target, args.length ? args : [fixed], constructor),
        get: (target, key, receiver) => key === "now" ? () => fixed : Reflect.get(target, key, receiver),
      });
      return { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, now: new Date().toISOString() };
    });
    expect(clock).toEqual({ zone: "UTC", now: "2000-01-01T00:00:00.000Z" });
  }
  const origin = await page.evaluate(() => location.origin);
  const post = async (route, data) => {
    const response = await page.request.post(origin + route, { data, headers: { Origin: origin, Connection: "close" } });
    const result = await response.json();
    expect(result.receipt?.outcome, result.error ?? result.message ?? JSON.stringify(result)).toBe("success");
    return result;
  };
  const workflow = data => post("/api/workflows", data);

  const activity = page.getByTestId("activity-bar");
  const open = activity.getByRole("button", { name: "Workflows", exact: true });
  const panel = page.getByRole("tabpanel", { name: "Workflows" });
  const center = page.locator(".notification-center");
  const bell = center.getByRole("button", { name: "Notifications", exact: true });
  const card = center.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Open Workflows", exact: true }) });
  const waiting = panel.getByRole("region", { name: "Waiting for you", exact: true });
  const runs = panel.getByRole("region", { name: "Runs", exact: true });
  const capture = async (name, width = 1440, height = 900, theme = "light") => {
    if (!screenshots) return;
    await page.setViewportSize({ width, height });
    await page.locator("html").evaluate((html, mode) => { html.dataset.theme = mode; }, theme);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `tmp/workflows-2390/${name}.png`,
      style: ".activity-bar-status { visibility: hidden !important; }" });
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  await open.click();
  await expect(panel.getByText("No workflows", { exact: true })).toBeVisible();
  await capture("empty-1440-light");
  await page.getByRole("button", { name: "Close Workflows", exact: true }).click();

  const approval = { id: "review", kind: "approval", title: "Approve the meeting notes", message: "Check the draft before passing it on." };
  const operation = "fixture.workflow.prepare";
  const definition = { id: "meeting", name: "Meeting notes", steps: [
    { id: "prepare", kind: "plugin", operation, input: { name: "{{trigger.name}}", file: "{{trigger.file}}" } },
    approval,
  ] };
  await post("/api/plugins", { action: "install", directory: pluginFixture.directory });
  await workflow({ action: "register", definition });
  await open.click();
  await panel.getByRole("button", { name: "Run Meeting notes", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Run Meeting notes", exact: true });
  await expect(form.getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
  await capture("inputs-1440-light");
  await form.getByRole("button", { name: "File Choose file", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Choose file", exact: true });
  await picker.getByRole("button", { name: "Edit path", exact: true }).click();
  const separator = pluginFixture.folder.includes("\\") ? "\\" : "/";
  await picker.getByRole("combobox", { name: "File path" }).fill(pluginFixture.folder + separator);
  await picker.getByRole("option", { name: /sample\.wav/ }).click();
  await picker.getByTestId("folder-open").click();
  await expect(form.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("sample");
  await form.getByRole("textbox", { name: "Name", exact: true }).fill("Weekly review");
  await form.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(form).toBeHidden();
  await expect(waiting.getByText(approval.title, { exact: true })).toBeVisible();
  await expect(runs.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(runs.getByRole("button", { name: "Reject", exact: true })).toHaveCount(0);
  await expect(runs.getByRole("button", { name: "Cancel run", exact: true })).toBeVisible();
  await expect(runs.locator("time")).toHaveText(/^\d{1,2}:\d{2} [AP]M$/);
  await expect(card).toHaveCount(1);
  const { runs: started } = await workflow({ action: "runs" });
  const { run } = await workflow({ action: "run-show", run: started[0].id });
  expect(run.trigger).toEqual({ name: "Weekly review", file: pluginFixture.folder + separator + "sample.wav" });
  await bell.click();
  await capture("list-1440-light");
  await capture("list-1440-dark", 1440, 900, "dark");
  await capture("list-1920-light", 1920, 1080);
  await waiting.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(runs.getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(waiting).toBeHidden();
  await expect(bell).toHaveAccessibleDescription("Notifications: none");
  await runs.getByRole("button", { name: "Meeting notes", exact: true }).click();
  await expect(panel.getByText("Weekly review", { exact: true })).toBeVisible();
  const steps = panel.getByRole("region", { name: "Steps", exact: true });
  await expect(steps.locator("time")).toHaveCount(2);
  await expect(steps.getByText(/^\d+ (sec|min)$/)).toHaveCount(2);
  await panel.getByRole("button", { name: "Back to Runs", exact: true }).click();
  await expect(runs.getByRole("button", { name: "Meeting notes", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Close Workflows", exact: true }).click();

  // Seed a wait through the public Host operation while the tab is closed.
  const { run: second } = await workflow({ action: "start", id: definition.id, input: run.trigger });
  await expect(center).toHaveAttribute("data-presentation", "automatic", { timeout: 20_000 });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(approval.title);
  await capture("notification-1440-light");
  await card.getByRole("button", { name: "Open Workflows", exact: true }).click();
  await expect(panel).toBeVisible();
  await expect(waiting.getByText(approval.title, { exact: true })).toBeVisible();
  await expect(card).toHaveCount(1);

  const clean = async () => {
    await workflow({ action: "cancel", run: second.id });
    await workflow({ action: "remove", id: definition.id });
    await post("/api/plugins", { action: "unregister", id: "fixture.workflow" });
  };
  if (!screenshots) { await clean(); return; }
  if (await center.getAttribute("data-presentation") !== "closed") await bell.click();
  const failed = { id: "unavailable", name: "Recording check", steps: [
    { id: "prepare", kind: "plugin", operation, input: { name: "Unavailable recording" } },
  ] };
  await workflow({ action: "register", definition: failed });
  await workflow({ action: "start", id: failed.id });
  await runs.getByRole("button", { name: failed.name, exact: true }).click();
  await expect(panel.getByRole("region", { name: "Steps" }).getByText(/Plugin operation failed/)).toBeVisible();
  await capture("detail-failed-1440-light");

  await page.evaluate(prefix => localStorage.setItem(prefix + ".uiLanguage", "ko"), brand.storagePrefix);
  await page.setViewportSize({ width: 640, height: 900 });
  await page.reload();
  await activity.getByRole("button", { name: "업무 흐름", exact: true }).click();
  const korean = page.getByRole("tabpanel", { name: "업무 흐름" });
  await expect(korean.getByRole("button", { name: "승인", exact: true }).first()).toBeVisible();
  const koreanBell = center.getByRole("button", { name: "알림", exact: true });
  if (await center.getAttribute("data-presentation") === "automatic") await koreanBell.click();
  await capture("list-ko-640-dark", 640, 900, "dark");
  await workflow({ action: "remove", id: failed.id });
  await clean();
}
