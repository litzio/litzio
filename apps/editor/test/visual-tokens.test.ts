import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import * as ts from "typescript/unstable/ast";
import { API } from "typescript/unstable/sync";
import { fileURLToPath } from "node:url";
import { ACCENT_COLORS } from "../src/preferences.ts";
import { HIGHLIGHT_COLORS } from "../src/highlight-sets.ts";

function definitions(source: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const [, name, value] of source.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    assert.ok(!values.has(name), `duplicate token definition in scope: ${name}`);
    values.set(name, value.trim());
  }
  return values;
}

function accentPalettes(tokens: string): Map<string, Map<string, string>> {
  const scopes = new Map<string, Map<string, string>>();
  for (const [, selector, body] of tokens.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const key = selector!.trim();
    assert.match(key, /^:root(?:\[data-theme="dark"\])?(?:\[data-accent="[\w-]+"\])?(?:\[data-page="flat"\])?$|^:root\[data-activity-labels="hidden"\]$/, `unexpected product-token scope: ${key}`);
    assert.ok(!scopes.has(key), `duplicate scope: ${key}`);
    const values = definitions(body!);
    if (key.includes("data-accent")) {
      const preset = key.match(/data-accent="([\w-]+)"/)![1];
      assert.ok(ACCENT_COLORS.some(color => color === preset), `unknown accent scope: ${key}`);
      assert.deepEqual([...values.keys()].sort(), ["--id-color-interaction", "--id-color-accent-hover", "--id-color-surface-selected", "--id-color-surface-selected-hover"].sort());
    }
    scopes.set(key, values);
  }
  for (const scope of [":root", ':root[data-theme="dark"]']) {
    assert.equal(scopes.get(scope)!.get("--id-color-interaction"), "var(--id-color-accent-indigo)",
      "Before preferences load, both themes must use Indigo");
  }
  const palettes = new Map<string, Map<string, string>>();
  for (const theme of ["light", "dark"]) for (const preset of ACCENT_COLORS) {
    const themeScope = theme === "dark" ? ':root[data-theme="dark"]' : ":root";
    assert.ok(scopes.has(themeScope), `missing ${theme} roles`);
    const accentScope = `${themeScope}[data-accent="${preset}"]`;
    if (preset !== "indigo") assert.ok(scopes.has(accentScope), `missing ${theme}/${preset}`);
    palettes.set(`${theme}-${preset}`, new Map([...scopes.get(":root")!,
      ...(scopes.get(`:root[data-accent="${preset}"]`) ?? []),
      ...scopes.get(themeScope)!, ...(scopes.get(accentScope) ?? [])]));
  }
  for (const [name, values] of [...palettes]) {
    palettes.set(`${name}-flat`, new Map([...values, ...scopes.get(':root[data-page="flat"]')!]));
  }
  return palettes;
}

test("product tokens and Tailwind adapters have unique, acyclic definitions in every preset", () => {
  const tokens = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
  const adapters = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  const adapterValues = definitions(adapters);
  const palettes = accentPalettes(tokens);
  for (const palette of palettes.values()) {
    assert.equal(decodeURIComponent(palette.get("--id-image-select-chevron")!.match(/%23[\da-f]{6}/i)![0]),
      palette.get("--id-color-text-muted"), "select chevron follows the theme's readable secondary text");
    for (const name of adapterValues.keys()) assert.ok(!palette.has(name), `adapter overwrites product token: ${name}`);
    const values = new Map([...palette, ...adapterValues]);
    for (const name of values.keys()) {
      const visit = (current: string, path: string[]): void => {
        assert.ok(!path.includes(current), `token cycle: ${[...path, current].join(" → ")}`);
        const value = values.get(current);
        assert.ok(value, `undefined token ${current}`);
        for (const [, reference] of value.matchAll(/var\((--[\w-]+)/g)) visit(reference, [...path, current]);
      };
      visit(name, []);
    }
  }
  const values = new Map([...palettes.get("light-blue")!, ...adapterValues]);
  const productDefinitions = [...tokens.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)];
  const productNames = new Set(productDefinitions.map(([, name]) => name));
  for (const [, , value] of productDefinitions) {
    for (const [, reference] of value.matchAll(/var\((--[\w-]+)/g)) {
      // Check actual ownership: the product's --border-width is not the --border adapter.
      assert.ok(productNames.has(reference), `product values cannot depend on adapters: ${reference}`);
    }
  }
  assert.equal(values.get("--primary"), "var(--id-color-accent)");
  assert.equal(values.get("--id-color-border-focus"), "var(--id-color-interaction)");
  assert.equal(values.get("--ring"), "var(--id-color-border-focus)");
  assert.equal(values.get("--destructive"), "var(--id-color-danger)");
  // Primary actions, heading numbers and selection share the chosen accent.
  assert.equal(values.get("--id-color-accent"), "var(--id-color-interaction)");
  assert.equal(values.get("--id-color-document-heading-number"), "var(--id-color-interaction)");
  assert.equal(values.get("--id-color-text-selected"), "var(--id-color-accent-hover)");
  assert.equal(values.get("--id-color-info"), "var(--id-color-text-muted)");
  assert.notEqual(values.get("--id-color-danger"), values.get("--id-color-interaction"));
  for (const name of ["--font-family-document", "--id-color-document-heading-number"]) {
    assert.ok(values.has(name), `missing document token: ${name}`);
  }
  assert.equal(values.get("--color-primary"), "var(--primary)");
  assert.doesNotMatch(tokens + adapters, /!important/);
});

test("accent presets leave resolved native appearance roles unchanged", () => {
  const tokens = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
  const palettes = accentPalettes(tokens);
  for (const theme of ["light", "dark"]) for (const page of ["", "-flat"]) {
    const nativeColors = (accent: string) => {
      const values = palettes.get(`${theme}-${accent}${page}`)!;
      const resolve = (name: string): string => {
        const value = values.get(name)!;
        return value.replace(/var\((--[\w-]+)\)/g, (_, reference: string) => resolve(reference));
      };
      return ["canvas", "surface-subtle", "text"].map(role => resolve(`--id-color-${role}`));
    };
    for (const accent of ACCENT_COLORS) {
      assert.deepEqual(nativeColors(accent), nativeColors("blue"), `${theme}/${accent}${page}: native colors depend on accent`);
    }
  }
});

test("every accent preset meets text, primary-action, focus and control contrast requirements", () => {
  const tokens = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
  const palettes = accentPalettes(tokens);
  for (const [preset, values] of palettes) {
    const resolve = (name: string): string => {
      const value = values.get(`--id-color-${name}`);
      assert.ok(value, `${preset}: missing ${name}`);
      const reference = /^var\(--id-color-([\w-]+)\)$/.exec(value);
      return reference ? resolve(reference[1]!) : value;
    };
    const channels = (color: string) => {
      assert.match(color, /^#[\da-f]{6}$/i);
      return [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16) / 255);
    };
    const luminance = (rgb: number[]) => {
      return rgb.map(channel => {
        return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
      }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index]!, 0);
    };
    const check = (fg: string, bg: string, minimum: number, background = channels(resolve(bg))) => {
      const a = luminance(channels(resolve(fg))), b = luminance(background);
      const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      assert.ok(ratio >= minimum, `${preset}: ${fg} / ${bg} = ${ratio.toFixed(3)} < ${minimum}`);
    };
    // The translucent button tint composites in sRGB before computing relative luminance.
    const text = channels(resolve("text"));
    for (const role of ["button", "button-hover", "button-pressed"]) {
      const mix = /^color-mix\(in srgb, var\(--id-color-text\) (\d+)%, transparent\)$/.exec(resolve(role));
      assert.ok(mix, `${preset}: expected a translucent text tint for ${role}`);
      const alpha = Number(mix[1]) / 100;
      for (const bg of ["paper", "canvas", "surface", "surface-subtle", "surface-muted", "surface-hover", "surface-pressed",
        "surface-selected", "surface-selected-hover", "surface-warning", "surface-danger", "surface-success"]) {
        const face = channels(resolve(bg)).map((channel, i) => channel * (1 - alpha) + text[i]! * alpha);
        check("text", `${role} on ${bg}`, 4.5, face);
      }
    }
    for (const bg of ["paper", "surface", "surface-subtle", "surface-selected", "surface-selected-hover"]) {
      check("document-heading-number", bg, 4.5);
      check("text-selected", bg, 4.5);
    }
    for (const bg of ["accent", "accent-hover", "signal"]) check("text-on-accent", bg, 4.5);
    for (const bg of ["canvas", "paper", "surface", "surface-subtle", "surface-hover", "surface-pressed", "surface-selected", "surface-selected-hover"]) {
      check("border-focus", bg, 3);
      check("border-control", bg, 3);
      check("signal", bg, 3);
    }
    for (const bg of ["surface", "surface-subtle", "canvas"]) check("success", bg, 4.5);
    check("accent", "surface-selected", 4.5);
    for (const role of ["info", "danger", "warning", "success"]) check(role, `surface-${role}`, 4.5);
    for (const bg of ["paper", "canvas", "surface", "surface-subtle", "surface-muted", "surface-hover", "surface-pressed"])
      for (const fg of ["text", "text-muted", "text-subtle"]) check(fg, bg, 4.5);
    for (const fg of ["info", "warning", "danger"]) check(fg, "surface-muted", 4.5);
    // The Assistant transcript lies on the panel's surface or the tab's canvas.
    for (const bg of ["surface", "canvas"]) {
      for (const fg of ["text", "text-muted", "text-subtle", "danger", "warning", "accent"]) check(fg, bg, 4.5);
      for (const mark of ["border-control", "border-focus"]) check(mark, bg, 3);
    }
    // A message's bubble stands off both grounds, always toward the text color (#3061).
    const tint = Number(/ (\d+)%/.exec(resolve("assistant-bubble"))![1]) / 100;
    for (const bg of ["surface", "canvas"]) {
      const ground = channels(resolve(bg)), face = ground.map((channel, i) => channel * (1 - tint) + text[i]! * tint);
      check("text", `assistant-bubble on ${bg}`, 4.5, face);
      const a = luminance(face), b = luminance(ground);
      assert.ok((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 1.2, `${preset}: assistant-bubble does not stand off ${bg}`);
      assert.equal(a > b, luminance(text) > b, `${preset}: assistant-bubble on ${bg} leans away from the text`);
    }
    if (preset.startsWith("dark-")) for (const bg of ["paper", "surface-subtle"]) check("border", bg, 3);
    for (const kind of ["document", "pdf", "word", "spreadsheet", "slides", "audio", "image", "code", "archive", "other"]) {
      for (const bg of ["surface-subtle", "surface-hover"]) check(`explorer-file-${kind}`, bg, 3);
    }
    // Highlight set words (#2020) are document text on paper, including Flat.
    const light = palettes.get(preset.replace(/^dark-/u, "light-"))!;
    for (const color of HIGHLIGHT_COLORS) {
      check(`highlight-${color}`, "paper", 4.5);
      const paperRole = `highlight-${color}-paper`;
      assert.equal(resolve(paperRole), light.get(`--id-color-${paperRole}`), `${preset}: PDF palette follows the theme`);
      if (preset.startsWith("light-")) assert.equal(resolve(`highlight-${color}`), resolve(paperRole));
    }
  }
});

// Each entry permits one occurrence. Keep live regions for content that belongs in the transcript or preview.
const contentAlerts = new Map([
  ["shell/AssistantConversationView.tsx:assistant-compaction", "The summary result replaces its progress entry inside the scrolling transcript."],
  ["shell/AssistantConversationView.tsx:p", "A failed turn ends with its own transcript entry, above the separate composer."],
  ["shell/AssistantQuestion.tsx:p", "Answer delivery is recorded at the end of the question, after its controls inside the transcript."],
  ["shell/folder-browser.tsx:folder-picker-meta", "The directory result overlays the list without participating in layout."],
]);

// These are interaction owners/content affordances, not a file-wide permission to add actions.
// Keep the reasons aligned with Visual Language's B1 exceptions.
const nativeButtons = new Map([
  ["CommandMenu.tsx:command-menu-item", "Menu keyboard/selection owner; #516 owns its row treatment."],
  ["metadata-properties.tsx:metadata-label-button", "Content-sized block metadata; #847 preserves the out-of-flow gap without covering adjacent document text."],
  ["node-views/label-target-view.tsx:label-target-edit", "Content-sized monospace section metadata."],
  ["cross-reference.tsx:cross-reference-edit", "Tiny inline corner target must not cover adjacent text."],
  ["citation.tsx:cross-reference-edit", "Same inline corner exception for citations."],
  ["citation.tsx:citation-key-remove", "Chip-sized remove target preserves line height and neighboring keys."],
  ["shell/DocumentTabs.tsx:role=tab", "Roving tab keyboard owner in its 40px navigation row."],
  ["shell/DocumentTabs.tsx:document-tab-close", "28px close slot retains square tab-row geometry pending #515."],
  ["shell/DocumentPanel.tsx:document-outline-item", "Outline list navigation and independent focus owner."],
  ["shell/DocumentStart.tsx:document-start-folder", "Wrapping recent-folder list row, not a fixed action."],
  ["shell/Sidebar.tsx:sidebar-tree-item", "Recent-folder tree row retains navigation geometry."],
]);

test("UI consumers use shared colors, control geometry and reasoned native-button and alert exceptions", () => {
  const roots = [
    { root: new URL("../src/", import.meta.url), prefix: "", plugin: false },
  ];
  const failures: string[] = [];
  const seenAlerts = new Set<string>();
  const seenNative = new Set<string>();
  const controlClasses = new Set<string>();
  const api = new API();
  try {
    using snapshot = api.updateSnapshot({ openProjects: roots.map(({ root }) => fileURLToPath(new URL("../tsconfig.json", root))) });
    const project = snapshot.getProjects().find(p => p.configFileName.endsWith("/editor/tsconfig.json"));
    assert.ok(project, "Editor TypeScript project is required for JSX inspection");
    const color = /#[\da-f]{3,8}\b|%23[\da-f]{6}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|color)\([^)]*\)|\b(?:bg|text|border|ring)-(?:blue|red|gray|slate|zinc|neutral|stone|green|amber)-\d+/gi;
    const checkColors = (file: string, value: string, mechanism = "") => {
      for (const [literal] of value.matchAll(color)) {
        // Mask alpha and transparent ring bookkeeping paint no UI color.
        if (file === "styles.css" && ((mechanism === "mask-image" && literal === "#000") ||
          (mechanism === "--tw-ring-shadow" && literal === "#0000"))) continue;
        failures.push(`${file}: literal UI color ${literal}`);
      }
    };
    const cssExceptions = new Map([
      [".equation-input|min-height|5rem", "Multiline LaTeX field minimum, not a single-line control."],
      [".selection-toolbar.cross-reference-form|width|22rem", "Overlay width, not action geometry."],
    ]);
    // Gather actual JSX control classes before scanning CSS, including names without "button".
    for (const { root, prefix, plugin } of roots) {
      const files = readdirSync(root, { recursive: true, encoding: "utf8" }).sort((a, b) =>
        Number(a.endsWith(".css")) - Number(b.endsWith(".css")) || a.localeCompare(b));
      for (const name of files) {
        const relative = name.replaceAll("\\", "/");
        const file = prefix + relative;
        if (!(plugin ? /\.(css|tsx)$/ : /\.(css|tsx?)$/).test(file) || file === "styles/tokens.css") continue;
        const source = readFileSync(new URL(relative, root), "utf8");
        if (file !== "views/screen-ui.ts") assert.doesNotMatch(source, /\bsecondary\s*:|variant\s*=\s*["']secondary["']|(?:bg|text)-secondary|--(?:color-)?secondary\b/, `${file}: removed button variant/adapter`);
        if (file.endsWith(".css")) {
          const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
          for (const [, selectorText, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            const selector = selectorText.trim().replace(/\s+/g, " ");
            for (const [, property, raw] of body.matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)) {
              const value = raw.trim();
              checkColors(file, value, property);
              if (plugin) continue; // Plugin layout/native controls are outside the color contract.
              // Only control consumers; document/layout dimensions and multiline surfaces have other contracts.
              const hasControlClass = [...selector.matchAll(/\.([\w-]+)/g)].some(([, name]) => controlClasses.has(name));
              if ((!hasControlClass && !/button|input|select|\.form-|\.folder-picker-field/.test(selector)) ||
                !/^(?:(?:min-|max-)?(?:height|width)|border-radius)$/.test(property)) continue;
              if (/(?<![\w-])(?:[1-9]\d*(?:\.\d+)?|0?\.\d+)(?:px|rem)\b/.test(value) &&
                !cssExceptions.has(`${selector}|${property}|${value}`)) failures.push(`${file}: literal control size ${selector} { ${property}: ${value} }`);
            }
          }
          continue;
        }
        const ast = snapshot.getProjects().map(p => p.program.getSourceFile(fileURLToPath(new URL(relative, root)))).find(Boolean);
        assert.ok(ast, `TypeScript did not inspect ${file}`);
        const visit = (node: ts.Node): void => {
          if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) checkColors(file, node.text);
          if (!plugin && (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))) {
            const tag = node.tagName.getText(ast);
            const attribute = (key: string) => {
              const attr = node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(ast) === key);
              if (!attr || !ts.isJsxAttribute(attr)) return "";
              const init = attr.initializer;
              if (init && ts.isStringLiteral(init)) return init.text;
              if (init && ts.isJsxExpression(init) && init.expression && ts.isTemplateExpression(init.expression)) return init.expression.head.text;
              return "";
            };
            if (!file.startsWith("ui/") && !file.startsWith("components/ui/")) {
              const role = node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(ast) === "role");
              const init = role && ts.isJsxAttribute(role) && role.initializer;
              const expression = init && ts.isJsxExpression(init) && init.expression;
              const type = expression && project.checker.getTypeAtLocation(expression);
              const alternatives = type ? type.isUnionType() ? type.getTypes() : [type] : [];
              if (attribute("role") === "alert" || alternatives.some(t => t.isStringLiteralType() && t.value === "alert")) {
                const key = `${file}:${attribute("className").split(/\s/)[0] || tag}`;
                if (!contentAlerts.has(key) || seenAlerts.has(key)) {
                  failures.push(`${key}: use WithFieldError or FieldError for controls, InPlaceStatus for unavailable content. Keep the accessible announcement.`);
                }
                seenAlerts.add(key);
              }
            }
            if (tag === "button") {
              const identity = attribute("className").split(/\s/)[0] || `role=${attribute("role")}`;
              const key = `${file}:${identity}`;
              if (!nativeButtons.has(key)) failures.push(`${file}: native action button outside allowlist (${identity})`);
              seenNative.add(key);
            }
            if (["button", "Button", "input", "Input", "select"].includes(tag)) {
              for (const name of attribute("className").split(/\s+/)) if (/^[\w-]+$/.test(name)) controlClasses.add(name);
              // Check inline numeric geometry as well as arbitrary/fixed Tailwind control dimensions.
              for (const attr of node.attributes.properties) {
                if (!ts.isJsxAttribute(attr)) continue;
                const key = attr.name.getText(ast), text = attr.initializer?.getText(ast) ?? "";
                if (key === "style" && /\b(?:height|minHeight|maxHeight|width|minWidth|maxWidth|borderRadius)\s*:\s*(?:\d|["'`]\d+(?:px|rem))/.test(text)) failures.push(`${file}: literal inline control size ${text}`);
                if (key === "className" && /\b(?:h|min-h|max-h|size|rounded)-(?:\d+(?:\.\d+)?\b|\[[^\]]*\d+(?:px|rem)\b)/.test(text)) failures.push(`${file}: literal Tailwind control size ${text}`);
              }
            }
          }
          node.forEachChild(visit);
        };
        visit(ast);
      }
    }
    for (const key of contentAlerts.keys()) assert.ok(seenAlerts.has(key), `remove stale alert exception ${key}`);
    for (const key of nativeButtons.keys()) assert.ok(seenNative.has(key), `remove stale native-button exception ${key}`);
    assert.deepEqual(failures, []);
  } finally {
    api.close();
  }
});
