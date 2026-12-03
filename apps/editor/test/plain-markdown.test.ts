import { test } from "node:test";
import assert from "node:assert/strict";
import { renderPlainMarkdown } from "../src/plain-markdown.ts";

test("untrusted Markdown cannot introduce active HTML or unsafe destinations", () => {
  const html = renderPlainMarkdown(`<script>alert(1)</script>
<img src=x onerror=alert(1)>
<iframe src="https://example.com"></iframe><object data="x"></object>

[x](javascript:alert%281%29) ![x](javascript:alert%281%29)
[x](other.md) ![x](file:///secret.png) ![x](//example.com/a.png)

$\\href{javascript:alert(1)}{bad}$
`, "/root/readme.md");
  assert.doesNotMatch(html, /<(script|iframe|object|img)\b/i);
  assert.doesNotMatch(html, /(?:href|src)="(?:javascript:|file:|other.md|\/\/)/i);
  assert.doesNotMatch(html, /<[^>]+\sonerror=/i);
});

test("reading extensions and Host-relative images preserve display only", () => {
  const html = renderPlainMarkdown("# Title\n\n> Quote\n\n$$\nx+1\n$$\n\n| A |\n| --- |\n| B |\n\n- [x] Done\n\n$x+1$[^n]\n\n[^n]: Note\n\n![alt](../image.svg)\n\n```mermaid\ngraph LR\n```", "/root/readme.md");
  for (const expected of ['<h1', '<table', 'disabled=""', 'class="katex"', 'footnote', '/document/..%2Fimage.svg?path=%2Froot%2Freadme.md', 'language-mermaid', 'class="quote"', 'class="table-scroll"', 'class="equation-math"', 'class="code-block-controls"']) assert.ok(html.includes(expected), expected);
});

import { renderAssistantMarkdown } from "../src/plain-markdown.ts";

test("assistant display isolates footnotes and excludes images and unsafe navigation", () => {
  const source = '**Answer**[^n]\n\n[^n]: note\n\n![remote](https://example.com/a.png) ![local](a.png)\n\n<script>bad</script> [file](file:///report.md#L12) [relative](./a.md) [bad](javascript:alert%281%29) [ok](https://example.com)';
  const first = renderAssistantMarkdown(source, 'answer-a');
  const second = renderAssistantMarkdown(source, 'answer-b');
  assert.match(first, /<strong>Answer<\/strong>/);
  assert.match(first, /id="fnanswer-a-1"/);
  assert.match(first, /href="#fnanswer-a-1"/);
  assert.doesNotMatch(second, /fnanswer-a-/);
  assert.doesNotMatch(first, /<(img|script)\b|href="(?:file:|javascript:|\.\/)/);
  assert.match(first, /<a href="#" data-assistant-file-path="\/report.md">file<\/a>/);
  assert.match(first, /href="https:\/\/example.com"/);
});

test("assistant rerenders cumulative incomplete code and math without losing source", () => {
  assert.match(renderAssistantMarkdown('```js\nconst x = 1', 'a'), /const x = 1/);
  assert.match(renderAssistantMarkdown('```js\nconst x = 1;\n```\n\n$x', 'a'), /\$x/);
  assert.match(renderAssistantMarkdown('```js\nconst x = 1;\n```\n\n$x^2$', 'a'), /class="katex"/);
  assert.match(renderAssistantMarkdown('$\\notACommand{x}$', 'a'), /\\notACommand/);
});

test("assistant bracket math shares dollar rendering while code and plain reading stay literal", () => {
  for (const [bracket, dollar] of [
    [String.raw`\(x^2\)`, '$x^2$'],
    [String.raw`\[
x^2
\]`, '$$\nx^2\n$$'],
  ]) {
    assert.equal(renderAssistantMarkdown(bracket, 'a'), renderAssistantMarkdown(dollar, 'a'));
    assert.doesNotMatch(renderPlainMarkdown(bracket, '/readme.md'), /class="katex"/);
  }
  assert.doesNotMatch(renderAssistantMarkdown(String.raw`\[
" onmouseover="bad
\]`, 'a'), /<div[^>]*onmouseover/);
  const code = String.raw`\(x\) \[y\]`;
  const html = renderAssistantMarkdown('`' + code + '`\n\n```tex\n' + code + '\n```\n\n    ' + code, 'a');
  assert.doesNotMatch(html, /class="katex"/);
  assert.ok(html.includes(code));
  assert.doesNotMatch(renderAssistantMarkdown(String.raw`\(x`, 'a'), /class="katex"/);
});
