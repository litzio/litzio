import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export function writeHtmlPreviewFixture(folder: string, cdn = false) {
  mkdirSync(folder, { recursive: true });
  const report = path.join(folder, "converter-report.html");
  writeFileSync(report, `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Converter validation</title>
${cdn ? '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600;700&display=swap"><script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.9/dist/chart.umd.min.js"></script>' : ""}
<style>
  :root { color-scheme: light dark; font-family: "DM Sans", system-ui, sans-serif; }
  body { margin: 0; background: light-dark(#f5f7fa,#141920); color: light-dark(#182331,#e5edf6); }
  main { max-width: 1040px; padding: 64px 40px; margin: auto; }
  h1 { font-size: 44px; margin-block: 8px 10px; letter-spacing: -.04em; }
  p { line-height: 1.55; } header { border-bottom: 1px solid #8697ad77; padding-bottom: 24px; }
  nav { display: flex; gap: 8px; margin-block: 24px; }
  button, details { font: inherit; border: 1px solid #8697ad77; border-radius: 8px; padding: 10px 16px; }
  button[aria-selected=true] { background: #205bc0; color: white; }
  section { background: light-dark(white,#202833); border-radius: 12px; padding: 26px; min-height: 260px; }
  canvas { max-height: 320px; } details { margin-top: 24px; }
</style>
<main><header><span>Bench validation · 48 V to 12 V</span><h1>Converter validation</h1>
<p>Efficiency, load response and operating margin across four points on the bench.</p></header>
<nav role="tablist" aria-label="Report sections"><button role="tab" id="results">Efficiency</button><button role="tab" id="method">Test method</button></nav>
<section id="summary"><h2>Efficiency by load</h2><canvas id="chart" aria-label="Efficiency at four load points"></canvas></section>
<section id="setup" hidden><h2>Test method</h2><p>Each load held steady for 60 seconds before measurement. Measurements shown are synthetic.</p></section>
<details><summary>Measurement notes</summary><p>Input voltage was held at 48 V. Output current ranged from 1 to 8 A.</p></details></main>
<script>
  const select = tab => {
    results.setAttribute("aria-selected", tab === "results");
    method.setAttribute("aria-selected", tab === "method");
    summary.hidden = tab !== "results"; setup.hidden = tab !== "method";
    localStorage.setItem("report-tab", tab);
  };
  select(localStorage.getItem("report-tab") || "results");
  results.onclick = () => select("results"); method.onclick = () => select("method");
  if (window.Chart) {
    const theme = matchMedia("(prefers-color-scheme: dark)");
    const graph = new Chart(chart, {type:"line", data:{labels:["1 A","2 A","4 A","8 A"],
      datasets:[{label:"Efficiency (%)",data:[88.1,91.4,94.2,93.8],borderColor:"#5186e8",pointRadius:5}]},
      options:{animation:false,scales:{y:{min:85,max:100}}}});
    const recolor = () => {
      const label = theme.matches ? "#c3d1e4" : "#405575";
      const grid = theme.matches ? "#8ea6c033" : "#40557522";
      graph.options.plugins.legend.labels.color = label;
      for (const axis of ["x","y"]) {
        graph.options.scales[axis].ticks.color = label;
        graph.options.scales[axis].grid.color = grid;
      }
      graph.update();
    };
    recolor();
    theme.addEventListener("change", recolor);
  }
  document.body.dataset.chart = String(Boolean(window.Chart));
</script></html>`);
  writeFileSync(path.join(folder, "wiring.html"), `<!doctype html><html lang="en"><meta charset="utf-8">
    <link rel="stylesheet" href="layout.css"><title>Wiring reference</title>
    <main><h1>Wiring reference</h1><p>Bench connection diagram for the 48 V converter.</p>
    <img src="wiring.svg" alt="Converter bench connections"></main></html>`);
  writeFileSync(path.join(folder, "layout.css"), "body{margin:0;background:#eff3f8;color:#1d314a;font:19px system-ui}main{max-width:940px;margin:60px auto;padding:32px;background:white;border-radius:16px}img{display:block;width:100%;margin:30px 0}");
  writeFileSync(path.join(folder, "wiring.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 240">
    <rect width="920" height="240" rx="16" fill="#eef4ff"/><g fill="white" stroke="#2e5994" stroke-width="2">
    <rect x="36" y="64" width="224" height="108" rx="12"/><rect x="348" y="64" width="224" height="108" rx="12"/>
    <rect x="660" y="64" width="224" height="108" rx="12"/><path d="M260 118h88m224 0h88"/></g>
    <g font-family="system-ui" font-size="22" fill="#1d314a" text-anchor="middle">
    <text x="148" y="127">48 V supply</text><text x="460" y="127">Buck converter</text><text x="772" y="127">Electronic load</text></g></svg>`);
  return { folder, report };
}
