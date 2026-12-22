// The plugin strand: a Litz cross-section whose four bundles are what a plugin carries.
// The excerpts are abridged from the published LitzSim plugin (litzio/litzsim, plugin/).

const NS = 'http://www.w3.org/2000/svg';
const CENTER = 210;

const LAYERS = [
  {
    id: 'screen', label: '화면', color: 'var(--p-import)', at: [-1, -1],
    title: '자기 화면을 가져옵니다',
    text: '플러그인은 자기 일에 맞는 화면을 직접 만듭니다. 리치오의 부품으로 지으면 본체와 같은 모양이 되고, 파일 종류에 붙어 탐색기에서 바로 열립니다.',
    code: `<span class="c">// litzsim/plugin/litzio-plugin.json (발췌)</span>
{
  <span class="k">"id"</span>: <span class="s">"local.litzsim"</span>,
  <span class="k">"name"</span>: <span class="s">"LitzSim"</span>,
  <span class="k">"screen"</span>: <span class="s">"screen.jsx"</span>,
  <span class="k">"fileActions"</span>: [
    { <span class="k">"id"</span>: <span class="s">"open-circuit"</span>, <span class="k">"label"</span>: <span class="s">"LitzSim에서 회로 열기"</span>,
      <span class="k">"extensions"</span>: [<span class="s">".litzsim"</span>], <span class="k">"openByDefault"</span>: true }
  ]
}`,
  },
  {
    id: 'ops', label: '처리 코드', color: 'var(--p-sim)', at: [1, -1],
    title: '일은 ‘작업’이 합니다',
    text: '회로 해석 같은 실제 처리는 플러그인의 처리 코드가 맡고, 밖에서 부를 일은 작업으로 선언합니다. 명령줄도, 비서도 같은 작업을 부릅니다.',
    code: `<span class="c">// litzsim/plugin/litzio-plugin.json (발췌)</span>
<span class="k">"entry"</span>: <span class="s">"host.mjs"</span>,
<span class="k">"operations"</span>: [{
  <span class="k">"id"</span>: <span class="s">"list-open-circuits"</span>,
  <span class="k">"effect"</span>: <span class="s">"read"</span>,
  <span class="k">"assistant"</span>: true,
  ...
}]

<span class="c"># 명령줄에서도 같은 작업을</span>
litzio operation invoke local.litzsim.list-open-circuits \\
  --input 입력.json --host &lt;Host 주소&gt; --json`,
  },
  {
    id: 'skill', label: '비서 지침', color: 'var(--mint)', at: [-1, 1],
    title: '비서에게 일하는 법을 알려 줍니다',
    text: '지침(스킬)은 그 분야의 순서와 판단 기준을 적은 글입니다. 설치하면 비서가 필요할 때 읽고 따릅니다. 언제 사람에게 확인하는지도 여기에 적습니다.',
    code: `<span class="c">// litzsim/plugin/litzio-plugin.json (발췌)</span>
<span class="k">"skills"</span>: [{ <span class="k">"id"</span>: <span class="s">"cli"</span>, <span class="k">"directory"</span>: <span class="s">"bin"</span> }]

<span class="c"># litzsim/plugin/bin/SKILL.md (발췌)</span>
---
<span class="k">name</span>: <span class="s">"회로 편집·해석"</span>
<span class="k">description</span>: <span class="s">"저장된 .litzsim 회로를 편집하고 ..."</span>
---
회로 파일을 직접 수정하지 말고 CLI 편집 연산을 사용한다.
<span class="s">대상의 \`dirty\`가 참이면 사용자에게 저장을 요청한 뒤 진행한다.</span>`,
  },
  {
    id: 'data', label: '자료와 설정', color: 'var(--sky)', at: [1, 1],
    title: '자료와 기록을 함께 다룹니다',
    text: '예제 회로와 해석 엔진처럼 함께 받는 자료는 플러그인 폴더에 담고, 최근 연 회로 같은 기록은 Host가 플러그인마다 주는 저장소에 둡니다. 설정과 비밀값이 필요한 플러그인은 선언에 적어 설정 화면에서 받습니다.',
    code: `<span class="c">// litzsim/plugin/host.mjs (발췌)</span>
<span class="k">export async function</span> activate({ storage } = {}) {
  <span class="k">const</span> recent = recentCircuits(storage);
  <span class="k">const</span> executable = fileURLToPath(<span class="k">new</span> URL(<span class="s">"./bin/litzsim.exe"</span>, <span class="k">import</span>.meta.url));
  <span class="k">const</span> examples = fileURLToPath(<span class="k">new</span> URL(<span class="s">"./examples/"</span>, <span class="k">import</span>.meta.url));
  ...`,
  },
];

const el = (name, attrs = {}) => {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
};

function drawSection(svg) {
  svg.append(el('circle', { cx: CENTER, cy: CENTER, r: 196, fill: '#171216', stroke: 'rgba(255,238,244,.2)', 'stroke-width': 1.5 }));
  svg.append(el('circle', { cx: CENTER, cy: CENTER, r: 186, fill: 'none', stroke: 'rgba(232,167,110,.35)', 'stroke-width': 1, 'stroke-dasharray': '2 7' }));
  const bundles = new Map();
  for (const layer of LAYERS) {
    const cx = CENTER + layer.at[0] * 78;
    const cy = CENTER + layer.at[1] * 78;
    const group = el('g', { class: 'bundle', 'data-layer': layer.id, style: `--dx:${layer.at[0] * 9}px; --dy:${layer.at[1] * 9}px; color:${layer.color}` });
    group.append(el('circle', { cx, cy, r: 70, fill: 'rgba(255,255,255,.035)', stroke: 'currentColor', 'stroke-opacity': 0.35 }));
    for (let index = 0; index < 7; index += 1) {
      const angle = (index - 1) * (Math.PI / 3) + Math.PI / 6;
      const x = index === 0 ? cx : cx + Math.cos(angle) * 44;
      const y = index === 0 ? cy : cy + Math.sin(angle) * 44;
      // Each strand is copper under its own coloured insulation.
      group.append(el('circle', { cx: x, cy: y, r: 20, fill: 'currentColor', 'fill-opacity': 0.22, stroke: 'currentColor', 'stroke-width': 2.5 }));
      group.append(el('circle', { cx: x, cy: y, r: 11, fill: '#e8a76e', 'fill-opacity': index === 0 ? 0 : 0.9 }));
    }
    group.append(el('rect', { x: cx - 50, y: cy - 16, width: 100, height: 32, rx: 16, fill: '#0d0a0c', stroke: 'currentColor', 'stroke-width': 1.5 }));
    const label = el('text', { x: cx, y: cy + 5.5 });
    label.textContent = layer.label;
    group.append(label);
    svg.append(group);
    bundles.set(layer.id, group);
  }
  svg.append(el('circle', { cx: CENTER, cy: CENTER, r: 9, fill: '#a50034' }));
  return bundles;
}

export function init(root) {
  const svg = root.querySelector('[data-anatomy-svg]');
  const body = root.querySelector('[data-anatomy-body]');
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const bundles = drawSection(svg);

  function select(id, focus) {
    const layer = LAYERS.find(item => item.id === id) ?? LAYERS[0];
    for (const tab of tabs) {
      const on = tab.dataset.layer === layer.id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on) {
        body.setAttribute('aria-labelledby', tab.id);
        if (focus) tab.focus();
      }
    }
    for (const [key, group] of bundles) {
      group.classList.toggle('is-on', key === layer.id);
      group.classList.toggle('is-dim', key !== layer.id);
    }
    body.innerHTML = `<h3>${layer.title}</h3><p>${layer.text}</p><pre tabindex="0"><code>${layer.code}</code></pre>`;
  }

  root.addEventListener('click', event => {
    const target = event.target.closest('[data-layer]');
    if (target) select(target.dataset.layer, false);
  });
  root.querySelector('[role="tablist"]').addEventListener('keydown', event => {
    const index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (event.key === 'Home') { event.preventDefault(); select(tabs[0].dataset.layer, true); }
    else if (event.key === 'End') { event.preventDefault(); select(tabs.at(-1).dataset.layer, true); }
    else if (move) { event.preventDefault(); select(tabs[(index + move + tabs.length) % tabs.length].dataset.layer, true); }
  });
  select('screen', false);
}
