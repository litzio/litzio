import path from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import type { Editor } from "@tiptap/core";

/** A click that closes its own page completes when the page emits close. */
export async function clickAndWaitForPageClose(locator: Locator): Promise<void> {
  const page = locator.page();
  const closed = page.waitForEvent("close");
  await Promise.all([
    closed,
    locator.click({ noWaitAfter: true }).catch(async (error: unknown) => {
      // The page can close after the input was delivered but before Playwright acknowledges it.
      // Playwright's client can report the protocol's TargetClosedError as a plain Error.
      if (!(error instanceof Error && (error.name === "TargetClosedError" ||
        error.message.split("\n", 1)[0] === "locator.click: Target page, context or browser has been closed"))) throw error;
      await closed;
      if (!page.isClosed()) throw error;
    }),
  ]);
}

/** Wait for the workbench to regain its controls after the settings close transition. */
export async function closeSettingsDialog(page: Page): Promise<void> {
  const dialog = page.getByTestId("settings-dialog");
  await dialog.locator('[data-slot="dialog-close"]').click();
  await dialog.waitFor({ state: "detached" });
}

/** The composer's model menu. It stays open after a choice, so `choose` closes it as a person would. */
export function modelMenu(panel: Locator) {
  const button = panel.getByRole("button", { name: /^(Model settings|모델 설정)$/ });
  const menu = panel.page().getByRole("menu", { name: /^(Model settings|모델 설정)$/ });
  const group = (name: string) => menu.getByRole("group", { name, exact: true });
  const option = (groupName: string, name: string) => group(groupName).getByRole("menuitemradio", { name, exact: true });
  const open = async () => { await button.click(); await expect(menu).toBeVisible(); };
  const close = async () => { await menu.press("Escape"); await expect(menu).toHaveCount(0); };
  return {
    button, menu, group, option, open, close,
    name: button.locator(".assistant-model-name"), effort: button.locator(".assistant-model-detail"),
    async choose(groupName: string, name: string) {
      await open();
      await option(groupName, name).click();
      await expect(option(groupName, name)).toHaveAttribute("aria-checked", "true");
      await expect(menu).toBeVisible();
      await close();
    },
  };
}

/** Resize completion may precede matchMedia delivery and the responsive React commit. */
export async function waitForExplorerLayout(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const shell = document.querySelector('.app-shell');
    const breakpoint = getComputedStyle(document.documentElement).getPropertyValue('--layout-navigation-overlay-breakpoint').trim();
    return shell && breakpoint && shell.classList.contains('app-shell--navigation-overlay') === matchMedia(`(width < ${breakpoint})`).matches;
  });
}

/** Follow the empty-state entry or an opened folder's menu, retaining its focus return target. */
export async function openFolderPicker(page: Page, language = "en"): Promise<void> {
  await page.bringToFront();
  await waitForExplorerLayout(page);
  const sidebar = page.getByTestId("sidebar");
  const expand = page.getByTestId("activity-bar").getByRole("button", { name: language === "ko" ? "탐색기 펼치기" : "Expand Explorer", exact: true });
  if (await expand.isVisible()) await expand.click();
  const name = language === "ko" ? "폴더 열기…" : "Open folder…";
  const folders = sidebar.getByTestId("folder");
  if (await folders.count()) {
    await folders.first().getByRole("button", { name: language === "ko" ? "더 많은 작업" : "More actions", exact: true }).click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  } else await sidebar.getByRole("button", { name, exact: true }).click();
  await page.getByRole("listbox").waitFor();
  await page.getByRole("dialog").getByRole("button", { name: language === "ko" ? "경로 입력" : "Edit path", exact: true }).click();
  await page.getByTestId("folder-path").waitFor();
}

/** Open (add) the file's folder through the picker, then choose the file in that folder's tree. An existing tab is activated without rereading its content. */
export async function openDocument(page: Page, file: string): Promise<void> {
  const sidebar = page.getByTestId("sidebar");
  // The picker helper waits for responsive layout, then expands through the rail.
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(path.dirname(file) + path.sep);
  await expect(page.getByTestId("folder-open")).toBeEnabled();
  await page.getByTestId("folder-open").click();
  await page.getByRole("dialog", { name: "Open folder", exact: true }).waitFor({ state: "detached" });
  // The chosen directory may now live inside an already-open ancestor (#702).
  await sidebar.locator(`[role="treeitem"][data-path=${JSON.stringify(file)}]`).click();
}

/** Wait for Reload's modal/menu focus handoff; callers still answer dirty-tab confirmation. */
export async function reloadDocument(page: Page): Promise<void> {
  await page.getByRole("button", { name: "File actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Reload", exact: true }).click();
  await page.getByRole("menu").waitFor({ state: "detached" });
  await page.waitForFunction(() => {
    // Stateful panels may retain a hidden dialog between openings. Only a visible
    // modal participates in Reload's loading/discard and focus-return lifecycle.
    const dialog = Array.from(document.querySelectorAll('[role="dialog"]'))
      .find(element => element.getClientRects().length > 0);
    if (dialog) {
      // A loading modal must finish, but an interactive discard prompt belongs to the caller.
      // Closing popups remain mounted with enabled buttons until final focus is handed back.
      if (!dialog.hasAttribute("data-open")) return false;
      const keepEditing = Array.from(dialog.querySelectorAll("button"))
        .find(button => button.textContent === "Keep editing");
      return keepEditing && !keepEditing.disabled && dialog.contains(document.activeElement);
    }
    return document.activeElement?.matches('button[aria-label="File actions"]');
  });
}

export const activeDocument = (page: Page) => page.locator('[data-document-tab][data-active="true"]');

/** A form can disappear before its scheduled return to the editor has taken focus. */
export async function waitForEditorFocus(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const element = document.querySelector<HTMLElement & { editor?: Editor }>('[data-document-tab][data-active="true"] .document-editor');
    const editor = element?.editor;
    return editor && !editor.isDestroyed && editor.view.hasFocus();
  });
}

/** Open a successful document and wait for its exact active path before using the editor. */
export async function openPath(page: Page, file: string): Promise<void> {
  await openDocument(page, file);
  await waitForActivePath(page, file);
  await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({ state: "attached" });
}

/** Wait after a scoped tree selection without reopening or changing its folder access. */
export async function waitForActivePath(page: Page, file: string): Promise<void> {
  // The click can finish while the previous document is still active and ready.
  await page.waitForFunction(file => document.querySelector('[data-testid="current-file"]')?.getAttribute('title') === file, file);
}

/** Open the window list through its real keyboard action, without outside-pointer applying a property draft. */
export async function showNotifications(page: Page): Promise<void> {
  const toggle = page.locator('.notification-center > button');
  await expect(toggle).toBeVisible();
  await expect(toggle).toContainText(/[1-9]\d*/);
  const previousFocus = (await page.evaluateHandle(() => document.activeElement)).asElement();
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.press('Enter');
  await expect(page.locator('.notification-center #notification-list')).toBeVisible();
  // Resume the actual pre-inspection focus, including an incorrectly focused element if the action failed.
  if (previousFocus && await previousFocus.evaluate(element => element.isConnected)) await previousFocus.focus();
  await previousFocus?.dispose();
}
