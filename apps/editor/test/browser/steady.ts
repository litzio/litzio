import type { Locator } from "@playwright/test";

/** Pass the region or controls that should stay put. Also track controls inside the region. */
export async function expectSteadyLayout(region: Locator, action: () => Promise<unknown>) {
  const page = region.page();
  // Resolve once. Insertion, removal or reordering must never pair two different DOM nodes.
  const elements = await region.or(region.locator("input, select, textarea, button")).elementHandles();
  const measure = () => page.evaluate(nodes => nodes.map((node, index) => {
    if (!(node instanceof Element) || !node.isConnected) return null;
    const { x, y, width, height } = node.getBoundingClientRect();
    if (!width || !height || getComputedStyle(node).visibility === "hidden") return null;
    const name = node.getAttribute("aria-label") || node.getAttribute("data-testid") || `${node.tagName} #${index + 1}`;
    return { name, rect: [x, y, width, height] };
  }), elements);
  try {
    const before = await measure();
    if (!before.some(Boolean)) throw Error(`No visible targets in ${region}`);
    const failures: string[] = [];
    let maximum = 0;
    await action();
    for (const delay of [0, 700]) {
      if (delay) await page.waitForTimeout(delay);
      const after = await measure();
      before.forEach((start, index) => {
        const end = after[index];
        if (!start || !end) return;
        const delta = start.rect.map((v, k) => end.rect[k] - v);
        maximum = Math.max(maximum, ...delta.map(Math.abs));
        if (delta.some(d => Math.abs(d) > 1)) {
          failures.push(`+${delay}ms ${start.name} [x,y,w,h] ${delta.join(",")}px`);
        }
      });
    }
    if (failures.length) throw Error(`${region} shifted\n${failures.join("\n")}`);
    return maximum;
  } finally {
    await Promise.all(elements.map(element => element.dispose()));
  }
}
