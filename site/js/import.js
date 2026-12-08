// Document import, replayed on one synthetic page: the original, the structure the
// plugin reads from it, the saved document, and the compare view where each block
// is checked against its source. The page content is made up for this site.

const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

const KINDS = {
  heading: ['제목', '#8a3f85'],
  text: ['문단', '#3566c9'],
  table: ['표', '#1c8a5c'],
  figure: ['그림', '#b3610a'],
  formula: ['수식', '#b0336d'],
  note: ['각주', '#5e6470'],
  skip: ['제외', '#786e73'],
};

const CURVE = `<svg viewBox="0 0 300 150" role="img" aria-label="부하율에 따른 효율 곡선" fill="none" stroke="#222" stroke-width="1.4" font-family="inherit">
  <path d="M40 16v104h244" /><path d="M40 94h244M40 68h244M40 42h244" stroke="#bbb" stroke-width=".7" stroke-dasharray="3 3" />
  <path d="M52 104C82 54 120 36 166 32s86 6 112 14" stroke="#a50034" stroke-width="2.2" />
  <g fill="#a50034" stroke="none"><circle cx="100" cy="52" r="3.4" /><circle cx="160" cy="33" r="3.4" /><circle cx="220" cy="36" r="3.4" /><circle cx="278" cy="46" r="3.4" /></g>
  <g fill="#444" stroke="none" font-size="10" text-anchor="middle"><text x="100" y="134">25</text><text x="160" y="134">50</text><text x="220" y="134">75</text><text x="278" y="134">100</text><text x="26" y="45">96</text><text x="26" y="71">94</text><text x="26" y="97">92</text></g>
</svg>`;

const TABLE_ROWS = [['전기', '입력 전압', '400 V'], ['전기', '출력 전압', '48 V'], ['환경', '부하율', '25, 50, 75, 100 %'], ['환경', '주위 온도', '25 °C']];
const TABLE_HEAD = '<thead><tr><th>구분</th><th>항목</th><th>조건</th></tr></thead>';
// The source merges the first column; the saved table repeats the value in each row.
const sourceTable = `<table>${TABLE_HEAD}<tbody>${TABLE_ROWS.map((row, index) => `<tr>${index % 2 === 0 ? `<td rowspan="2">${row[0]}</td>` : ''}<td>${row[1]}</td><td>${row[2]}</td></tr>`).join('')}</tbody></table>`;
const savedTable = `<table>${TABLE_HEAD}<tbody>${TABLE_ROWS.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

// One entry per block of the source page; `doc` is what it becomes in the saved document.
const BLOCKS = [
  { id: 'run', kind: 'skip', tag: '제외 · 머리말', pdf: '<div class="run"><span>DC-DC 컨버터 시험 절차서</span><span>개정 B</span></div>' },
  { id: 'head', kind: 'heading', pdf: '<div class="ph">3.2 효율 측정</div>', doc: '<h4>3.2 효율 측정</h4>' },
  {
    id: 'para', kind: 'text',
    pdf: '<div class="pp">효율은 정격 입력 전압에서 부하율을 25 %씩 높이며 측정한다. 각 지점에서 열적 평형<sup>1</sup>에 이른 뒤 5분 동안의 평균값을 기록하며, 측정 조건은 표 4를 따른다.</div>',
    doc: '<p>효율은 정격 입력 전압에서 부하율을 25 %씩 높이며 측정한다. 각 지점에서 열적 평형<sup><a>[1]</a></sup>에 이른 뒤 5분 동안의 평균값을 기록하며, 측정 조건은 표 4를 따른다.</p>',
  },
  {
    id: 'table', kind: 'table', flag: '병합 칸을 풀어 적었습니다.',
    pdf: `<div class="pcap">표 4 효율 측정 조건</div>${sourceTable}`,
    doc: `${savedTable}<p class="caption"><span class="cap-num">표 4.</span> 효율 측정 조건</p>`,
  },
  {
    id: 'figure', kind: 'figure',
    pdf: `<div class="pfig">${CURVE}</div><div class="pcap">그림 7 부하율에 따른 효율</div>`,
    doc: `<div class="fig">${CURVE}</div><p class="caption"><span class="cap-num">그림 7.</span> 부하율에 따른 효율</p>`,
  },
  {
    id: 'formula', kind: 'formula', flag: '수식을 그림으로 둠',
    pdf: '<div class="pformula">η = P<sub>out</sub> / P<sub>in</sub> × 100 %</div>',
    doc: '<div class="imgblock">η = P<sub>out</sub> / P<sub>in</sub> × 100 %</div>',
  },
  {
    id: 'note', kind: 'note',
    pdf: '<div class="pnote"><sup>1</sup> 30분 동안 온도 변화가 1 °C 이내인 상태.</div>',
    doc: '<p class="endnote"><b>[1]</b> 30분 동안 온도 변화가 1 °C 이내인 상태.</p>',
  },
  { id: 'foot', kind: 'skip', tag: '제외 · 꼬리말', pdf: '<div class="foot">— 4 —</div>' },
];

const HINTS = [
  '글자 층이 있는 PDF 한 쪽입니다. 그대로는 고칠 수 없습니다.',
  '글자의 위치와 크기, 선으로 제목·문단·표·그림·수식·각주를 가려냅니다. 머리말과 꼬리말은 본문에서 뺍니다.',
  '블록마다 리치오 문서의 요소로 저장합니다. 표와 그림의 번호는 원문 그대로입니다.',
  '원본이나 문서의 블록을 눌러 짝을 확인하세요. 주황 표시는 사람이 확인할 곳입니다.',
];

export function init(root) {
  const pdf = root.querySelector('[data-import-pdf]');
  const doc = root.querySelector('[data-import-doc]');
  const stage = root.querySelector('[data-import-stage]');
  const ribbon = root.querySelector('[data-import-ribbon]');
  const hint = root.querySelector('[data-import-hint] span:last-child');
  const tools = root.querySelector('[data-import-tools]');
  const count = root.querySelector('[data-import-count]');
  const progress = root.querySelector('[data-import-progress]');
  const review = root.querySelector('[data-import-review]');
  const okButton = root.querySelector('[data-import-ok]');
  const tabs = [...root.querySelectorAll('[data-step]')];
  const flags = BLOCKS.filter(block => block.flag).map(block => block.id);
  const cleared = new Set();
  let step = 0;
  let selected = null;
  let reviewed = false;
  let timer = 0;
  let touched = false;
  let armed = false;

  pdf.innerHTML = `${BLOCKS.map((block, index) => {
    const [label, color] = KINDS[block.kind];
    const classes = ['pb', block.flag ? 'is-flag' : '', block.kind === 'skip' ? 'is-excluded' : ''].filter(Boolean).join(' ');
    const interactive = block.doc ? ' tabindex="-1" role="button"' : '';
    return `<div class="${classes}" data-block="${block.id}" style="--k:${color}; transition-delay:${index * 70}ms"${interactive}><span class="tag">${block.tag ?? label}</span>${block.pdf}</div>`;
  }).join('')}<span class="review-stamp" aria-hidden="true">검수함</span>`;
  doc.innerHTML = BLOCKS.filter(block => block.doc).map(block => `<div class="db" data-block="${block.id}" style="--k:${KINDS[block.kind][1]}" tabindex="-1" role="button">${block.doc}${block.flag ? `<span class="flagnote">확인할 곳 · ${block.flag}</span>` : ''}</div>`).join('');
  const pdfBlock = id => pdf.querySelector(`[data-block="${id}"]`);
  const docBlock = id => doc.querySelector(`[data-block="${id}"]`);

  function drawRibbon() {
    ribbon.innerHTML = '';
    if (step !== 3 || !selected) return;
    const from = pdfBlock(selected)?.getBoundingClientRect();
    const to = docBlock(selected)?.getBoundingClientRect();
    if (!from || !to || to.left <= from.right) return;
    const base = stage.getBoundingClientRect();
    const x1 = from.right - base.left + 3;
    const x2 = to.left - base.left - 3;
    const mid = (x1 + x2) / 2;
    const [y1, y2, y3, y4] = [from.top - base.top, to.top - base.top, to.bottom - base.top, from.bottom - base.top];
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}V${y3}C${mid} ${y3} ${mid} ${y4} ${x1} ${y4}Z`);
    path.style.setProperty('--k', KINDS[BLOCKS.find(block => block.id === selected).kind][1]);
    ribbon.append(path);
  }

  function select(id) {
    selected = id;
    for (const node of root.querySelectorAll('[data-block]')) node.classList.toggle('is-sel', node.dataset.block === id);
    okButton.disabled = !flags.includes(id) || cleared.has(id);
    drawRibbon();
  }

  function refreshCount() {
    const left = flags.length - cleared.size;
    count.textContent = left ? `확인할 곳 ${left}곳 남음` : '확인할 곳을 모두 봤습니다';
    progress.textContent = `검수 ${reviewed ? 1 : 0} / 12쪽`;
    review.setAttribute('aria-pressed', String(reviewed));
    review.textContent = reviewed ? '검수함 표시 지우기' : '이 쪽을 검수함으로 표시';
    pdf.classList.toggle('is-reviewed', reviewed);
  }

  function go(next, byUser) {
    if (byUser) { touched = true; window.clearTimeout(timer); }
    step = next;
    tabs.forEach((tab, index) => {
      tab.setAttribute('aria-selected', String(index === step));
      tab.tabIndex = index === step ? 0 : -1;
      tab.classList.toggle('is-done', index < step);
    });
    hint.textContent = HINTS[step];
    pdf.classList.toggle('is-analyzed', step >= 1);
    pdf.classList.toggle('is-compare', step === 3);
    doc.classList.toggle('is-compare', step === 3);
    const blocks = [...doc.querySelectorAll('.db')];
    blocks.forEach((node, index) => {
      node.style.transitionDelay = step === 2 ? `${index * 160}ms` : '0ms';
      node.classList.toggle('is-in', step >= 2);
      node.tabIndex = step === 3 ? 0 : -1;
    });
    for (const node of pdf.querySelectorAll('.pb[role]')) node.tabIndex = step === 3 ? 0 : -1;
    tools.hidden = step !== 3;
    if (step === 3) {
      refreshCount();
      // Wait for the blocks to settle before measuring for the ribbon.
      window.setTimeout(() => select(selected ?? flags.find(id => !cleared.has(id)) ?? 'table'), reduceQuery.matches ? 0 : 560);
    } else {
      select(null);
    }
    window.clearTimeout(timer);
    if (armed && !touched && step < 3) timer = window.setTimeout(() => go(step + 1, false), step === 0 ? 1700 : 2300);
  }

  function nextFlag(direction) {
    const index = flags.indexOf(selected);
    const next = index < 0 ? (direction > 0 ? 0 : flags.length - 1) : (index + direction + flags.length) % flags.length;
    select(flags[next]);
    docBlock(flags[next]).scrollIntoView?.({ block: 'nearest', behavior: reduceQuery.matches ? 'auto' : 'smooth' });
  }

  root.addEventListener('click', event => {
    const tab = event.target.closest('[data-step]');
    if (tab) return go(Number(tab.dataset.step), true);
    if (event.target.closest('[data-import-prev]')) return nextFlag(-1);
    if (event.target.closest('[data-import-next]')) return nextFlag(1);
    if (event.target.closest('[data-import-ok]')) {
      if (!selected || !flags.includes(selected)) return undefined;
      cleared.add(selected);
      pdfBlock(selected).classList.add('is-cleared');
      docBlock(selected).classList.add('is-cleared');
      docBlock(selected).querySelector('.flagnote').textContent = '이상 없음으로 확인함';
      refreshCount();
      const rest = flags.find(id => !cleared.has(id));
      if (rest) select(rest); else okButton.disabled = true;
      return undefined;
    }
    if (event.target.closest('[data-import-review]')) {
      reviewed = !reviewed;
      return refreshCount();
    }
    const block = event.target.closest('[data-block]');
    if (block && step === 3 && docBlock(block.dataset.block)) select(block.dataset.block);
    return undefined;
  });
  root.addEventListener('keydown', event => {
    const block = event.target.closest?.('[data-block]');
    if (block && step === 3 && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      if (docBlock(block.dataset.block)) select(block.dataset.block);
      return;
    }
    const index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!move) return;
    event.preventDefault();
    const next = (index + move + tabs.length) % tabs.length;
    go(next, true);
    tabs[next].focus();
  });
  root.addEventListener('pointerdown', () => { touched = true; window.clearTimeout(timer); });
  window.addEventListener('resize', drawRibbon);
  if ('ResizeObserver' in window) new ResizeObserver(drawRibbon).observe(stage);

  refreshCount();
  // Under reduced motion the page opens on the finished compare view.
  if (reduceQuery.matches || !('IntersectionObserver' in window)) { touched = true; go(3, false); return; }
  go(0, false);
  // The steps start to advance once the demo is actually on screen.
  const watcher = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    watcher.disconnect();
    armed = true;
    if (!touched) go(step, false);
  }, { threshold: 0.45 });
  watcher.observe(stage);
}
