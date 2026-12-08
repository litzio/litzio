// The document strand: a small document model rendered twice, as the page a person
// sees and as the Markdown that would be saved. It follows the product's rules that
// matter for the point being made: numbers and references are derived from order,
// and the saved table is padded to column width so one cell edit is one changed line.

const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const escapeHtml = text => String(text).replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));

const MATH = {
  gains: {
    tex: 'K_p=L\\omega_c,\\qquad K_i=R\\omega_c.',
    mathml: '<math display="block"><msub><mi>K</mi><mi>p</mi></msub><mo>=</mo><mi>L</mi><msub><mi>ω</mi><mi>c</mi></msub><mo>,</mo><mspace width="2em"/><msub><mi>K</mi><mi>i</mi></msub><mo>=</mo><mi>R</mi><msub><mi>ω</mi><mi>c</mi></msub></math>',
  },
  plant: {
    tex: 'G(s)=\\frac{1}{Ls+R}',
    mathml: '<math display="block"><mi>G</mi><mo stretchy="false">(</mo><mi>s</mi><mo stretchy="false">)</mo><mo>=</mo><mfrac><mn>1</mn><mrow><mi>L</mi><mi>s</mi><mo>+</mo><mi>R</mi></mrow></mfrac></math>',
  },
};

const FIGURES = {
  loop: {
    path: './assets/current-loop.svg',
    alt: '전류 지령과 측정값의 차이가 PI 제어기로 들어가고, 전압 지령이 RL 플랜트를 구동하며 측정 전류가 되먹임된다.',
    svg: `<svg viewBox="0 0 560 150" role="img" aria-label="전류 루프 블록선도" fill="none" stroke="#221c20" stroke-width="1.6" font-family="inherit">
      <path d="M20 60h62M118 60h52M260 60h50M400 60h120M470 60v62H100V78" />
      <path d="M76 55l8 5-8 5M164 55l8 5-8 5M304 55l8 5-8 5M512 55l8 5-8 5M95 86l5-8 5 8" fill="#221c20" />
      <circle cx="100" cy="60" r="18" fill="#fff" /><path d="M92 60h16M100 52v16" />
      <rect x="172" y="38" width="88" height="44" rx="6" fill="#fbeff3" stroke="#a50034" />
      <rect x="312" y="38" width="88" height="44" rx="6" fill="#fff" />
      <g fill="#221c20" stroke="none" font-size="14" text-anchor="middle"><text x="216" y="65">PI</text><text x="356" y="65">1/(Ls+R)</text><text x="34" y="48" font-style="italic">i*</text><text x="498" y="48" font-style="italic">i</text><text x="86" y="96">−</text></g>
    </svg>`,
  },
  stage: {
    path: './assets/power-stage.svg',
    alt: '직류 전원, 스위치, 다이오드, 인덕터와 저항 부하로 이루어진 벅 변환기 전력단.',
    svg: `<svg viewBox="0 0 560 150" role="img" aria-label="벅 변환기 전력단" fill="none" stroke="#221c20" stroke-width="1.6" font-family="inherit">
      <path d="M60 40h70M130 40l34-14M168 40h62M230 40h30M260 40c6-16 20-16 26 0c6-16 20-16 26 0c6-16 20-16 26 0h110M448 40v24M448 106v14H60V82M60 58V40M230 40v30M230 92v28" />
      <path d="M48 58h24M54 66h12M48 74h24M54 82h12" /><path d="M218 92h24l-12-22z" fill="#221c20" /><path d="M218 70h24" />
      <rect x="436" y="64" width="24" height="42" rx="3" fill="#fff" />
      <circle cx="130" cy="40" r="3" fill="#221c20" /><circle cx="168" cy="40" r="3" fill="#221c20" /><circle cx="230" cy="40" r="2.6" fill="#221c20" />
      <g fill="#221c20" stroke="none" font-size="14" text-anchor="middle"><text x="30" y="74">V<tspan font-size="10" dy="3">dc</tspan></text><text x="149" y="18">S</text><text x="208" y="88">D</text><text x="300" y="20" font-style="italic">L</text><text x="484" y="90" font-style="italic">R</text></g>
    </svg>`,
  },
};

const symbol = (tex, html) => ({ tex, html });
const initialBlocks = () => [
  { id: 'title', type: 'h1', text: '48 V 전력 변환기의 전류 제어 설계' },
  { id: 'h-req', type: 'h2', text: '설계 조건' },
  { id: 'p-req', type: 'p', parts: [{ ref: 'tbl-ratings', role: 'numref' }, '의 값은 하나의 공칭 운전점을 정의한다. 수치는 설명을 위한 설계 입력이다.'] },
  {
    id: 'table', type: 'table', label: 'tbl-ratings', caption: '전류 루프 계산에 사용하는 공칭 입력',
    head: ['항목', '기호', '공칭값'],
    rows: [
      ['직류 입력 전압', symbol('V_{\\mathrm{dc}}', '<i>V</i><sub>dc</sub>'), '48 V'],
      ['필터 인덕턴스', symbol('L', '<i>L</i>'), '2 mH'],
      ['직렬 저항', symbol('R', '<i>R</i>'), '0.10 Ω'],
      ['제어 주파수', symbol('f_s', '<i>f</i><sub>s</sub>'), '20 kHz'],
      ['목표 대역폭', symbol('f_c', '<i>f</i><sub>c</sub>'), '500 Hz'],
    ],
  },
  { id: 'h-model', type: 'h2', text: '플랜트와 제어 법칙' },
  { id: 'p-model', type: 'p', parts: [{ ref: 'fig-loop', role: 'numref' }, '의 전류 루프에서 PI 영점으로 플랜트의 극점을 상쇄한다. 이득은 ', { ref: 'eq-gains', role: 'eq' }, '으로 정한다.'] },
  { id: 'fig-loop', type: 'figure', label: 'fig-loop', figure: 'loop', caption: 'PWM 정규화 전의 전압 단위로 표현한 전류 루프.' },
  { id: 'eq-gains', type: 'math', label: 'eq-gains', math: 'gains' },
];

const ADDITIONS = {
  equation: {
    after: 'h-model',
    blocks: [
      { id: 'p-plant', type: 'p', parts: ['전압 지령에서 전류까지의 플랜트는 다음과 같이 근사한다.'] },
      { id: 'eq-plant', type: 'math', label: 'eq-plant', math: 'plant' },
    ],
    insight: '수식을 앞에 넣자 뒤의 수식이 식 (2)가 되고, 본문의 참조도 따라 바뀌었습니다. 원문에서는 넣은 줄만 늘었습니다.',
  },
  figure: {
    after: 'table',
    blocks: [{ id: 'fig-stage', type: 'figure', label: 'fig-stage', figure: 'stage', caption: '벅 변환기의 전력단.' }],
    insight: '그림을 앞에 넣자 전류 루프 그림이 그림 2가 되었습니다. 원문의 참조는 번호가 아니라 이름표라서 그대로입니다.',
  },
};
const EXTRA_ROW = ['샘플 주기', symbol('T_s', '<i>T</i><sub>s</sub>'), '50 μs'];

// ── numbering ──
function numberBlocks(blocks) {
  const numbers = new Map();
  let heading = 0;
  let figure = 0;
  let table = 0;
  let equation = 0;
  for (const block of blocks) {
    if (block.type === 'h2') numbers.set(block.id, String(heading += 1));
    if (block.type === 'figure') numbers.set(block.label, `그림 ${figure += 1}`);
    if (block.type === 'table') numbers.set(block.label, `표 ${table += 1}`);
    if (block.type === 'math') numbers.set(block.label, `식 (${equation += 1})`);
  }
  return numbers;
}

// ── saved text ──
const cellText = cell => (typeof cell === 'string' ? cell : `$${cell.tex}$`);
function tableLines(block) {
  const rows = [block.head, ...block.rows].map(row => row.map(cellText));
  const widths = block.head.map((_, column) => Math.max(3, ...rows.map(row => row[column].length)));
  const rightAligned = column => column === block.head.length - 1;
  const line = row => `| ${row.map((text, column) => (rightAligned(column) ? text.padStart(widths[column]) : text.padEnd(widths[column]))).join(' | ')} |`;
  const rule = `| ${widths.map((width, column) => (rightAligned(column) ? `${'-'.repeat(width - 1)}:` : '-'.repeat(width))).join(' | ')} |`;
  return [line(rows[0]), rule, ...rows.slice(1).map(line)];
}

function serialize(blocks) {
  const lines = [
    '---', 'numbering:', '  headings: true', '  figure:', "    template: '그림 %s'", '  table:', "    template: '표 %s'", '  equation:', "    template: '식 (%s)'", '---', '',
  ];
  const partText = part => (typeof part === 'string' ? part : `{${part.role}}\`${part.ref}\``);
  for (const block of blocks) {
    if (block.type === 'h1') lines.push(`# ${block.text}`);
    if (block.type === 'h2') lines.push(`## ${block.text}`);
    if (block.type === 'p') lines.push(block.parts.map(partText).join(''));
    if (block.type === 'table') lines.push(`:::{table} ${block.caption}`, `:name: ${block.label}`, '', ...tableLines(block), ':::');
    if (block.type === 'figure') {
      const figure = FIGURES[block.figure];
      lines.push(`:::{figure} ${figure.path}`, `:name: ${block.label}`, `:alt: ${figure.alt}`, '', block.caption, ':::');
    }
    if (block.type === 'math') lines.push('```{math}', `:label: ${block.label}`, '', MATH[block.math].tex, '```');
    lines.push('');
  }
  lines.pop();
  return lines;
}

function highlight(line, index, frontMatterEnd) {
  const safe = escapeHtml(line);
  if (index <= frontMatterEnd) return `<span class="tok-dim">${safe || ' '}</span>`;
  if (/^(:::|```)/.test(line)) return `<span class="tok-dir">${safe}</span>`;
  if (/^:[a-z]+:/.test(line)) return safe.replace(/^(:[a-z]+:)/, '<span class="tok-label">$1</span>');
  return safe.replace(/\{(numref|eq)\}`[^`]+`/g, match => `<span class="tok-role">${match}</span>`) || ' ';
}

// Lines of `next` that are not part of the longest common subsequence with `previous`.
function changedLines(previous, next) {
  const rows = previous.length;
  const columns = next.length;
  const table = Array.from({ length: rows + 1 }, () => new Uint16Array(columns + 1));
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      table[row][column] = previous[row] === next[column] ? table[row + 1][column + 1] + 1 : Math.max(table[row + 1][column], table[row][column + 1]);
    }
  }
  const changed = new Set();
  let row = 0;
  let column = 0;
  while (column < columns) {
    if (row < rows && previous[row] === next[column]) { row += 1; column += 1; }
    else if (row < rows && table[row + 1][column] >= table[row][column + 1]) row += 1;
    else { changed.add(column); column += 1; }
  }
  return changed;
}

export function init(root) {
  const view = root.querySelector('[data-doc-view]');
  const source = root.querySelector('[data-doc-source]');
  const stat = root.querySelector('[data-doc-stat]');
  const insight = root.querySelector('[data-doc-insight]');
  const buttons = Object.fromEntries([...root.querySelectorAll('[data-doc-action]')].map(button => [button.dataset.docAction, button]));
  const firstInsight = insight.textContent;

  let blocks = initialBlocks();
  let done = new Set();
  let baseline = serialize(blocks);
  let numbers = numberBlocks(blocks);

  const box = source.closest('pre');
  const markCuts = () => {
    box.classList.toggle('cut-top', box.scrollTop > 1);
    box.classList.toggle('cut-bottom', box.scrollTop + box.clientHeight < box.scrollHeight - 1);
  };
  box.addEventListener('scroll', markCuts, { passive: true });
  window.addEventListener('resize', markCuts);

  function renderSource(scroll) {
    const lines = serialize(blocks);
    const changed = changedLines(baseline, lines);
    const frontMatterEnd = lines.indexOf('---', 1);
    source.innerHTML = lines.map((line, index) => `<span class="ln${line.startsWith('|') ? ' is-table' : ''}${changed.has(index) ? ' add' : ''}">${highlight(line, index, frontMatterEnd)}</span>`).join('');
    stat.textContent = changed.size ? `Markdown · ${lines.length}줄 · 바뀐 줄 ${changed.size}` : `Markdown · ${lines.length}줄`;
    if (scroll && changed.size) {
      // Stop on a line boundary, one fade height below the top edge, so no line is cut in half.
      const lineTop = line => line.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      const aim = lineTop(source.querySelector('.ln.add')) - box.clientHeight * 0.3;
      const tops = [...source.children].map(lineTop);
      const start = tops.filter(top => top <= aim).pop() ?? 0;
      const fade = 2.2 * parseFloat(getComputedStyle(box).fontSize);
      box.scrollTo({ top: Math.max(0, start - fade), behavior: reduceQuery.matches ? 'auto' : 'smooth' });
    }
    markCuts();
    return changed.size;
  }

  function renderView(fresh = new Set()) {
    const before = numbers;
    numbers = numberBlocks(blocks);
    const moved = label => before.has(label) && before.get(label) !== numbers.get(label);
    const isNew = block => (fresh.has(block.id) ? ' is-new' : '');
    const flash = label => (moved(label) ? ' flash' : '');
    const html = blocks.map(block => {
      if (block.type === 'h1') return `<h4>${escapeHtml(block.text)}</h4>`;
      if (block.type === 'h2') return `<h5><span class="num">${numbers.get(block.id)}</span>${escapeHtml(block.text)}</h5>`;
      if (block.type === 'p') {
        return `<p class="${isNew(block).trim()}">${block.parts.map(part => (typeof part === 'string' ? escapeHtml(part) : `<span class="ref${flash(part.ref)}" data-ref="${part.ref}">${numbers.get(part.ref)}</span>`)).join('')}</p>`;
      }
      if (block.type === 'table') {
        const head = `<tr>${block.head.map((text, column) => `<th${column === 2 ? ' class="r"' : ''}>${escapeHtml(text)}</th>`).join('')}</tr>`;
        const body = block.rows.map((row, index) => `<tr class="${fresh.has(`row-${index}`) ? 'is-new' : ''}"><td>${escapeHtml(row[0])}</td><td>${row[1].html}</td><td class="r" contenteditable="plaintext-only" spellcheck="false" role="textbox" aria-label="${escapeHtml(row[0])} 값" data-row="${index}">${escapeHtml(row[2])}</td></tr>`).join('');
        return `<table><thead>${head}</thead><tbody>${body}</tbody></table><p class="caption"><span class="cap-num${flash(block.label)}">${numbers.get(block.label)}.</span> ${escapeHtml(block.caption)}</p>`;
      }
      if (block.type === 'figure') {
        return `<div class="${isNew(block).trim()}"><div class="fig">${FIGURES[block.figure].svg}</div><p class="caption"><span class="cap-num${flash(block.label)}">${numbers.get(block.label)}.</span> ${escapeHtml(block.caption)}</p></div>`;
      }
      if (block.type === 'math') {
        return `<div class="eq${isNew(block)}">${MATH[block.math].mathml}<span class="eq-num${flash(block.label)}">${numbers.get(block.label).replace('식 ', '')}</span></div>`;
      }
      return '';
    }).join('');
    view.innerHTML = html;
    window.setTimeout(() => view.querySelectorAll('.flash').forEach(node => node.classList.remove('flash')), 1800);
  }

  function setButtons() {
    buttons.equation.disabled = done.has('equation');
    buttons.figure.disabled = done.has('figure');
    buttons.row.disabled = done.has('row');
  }

  function apply(action) {
    if (action === 'reset') {
      blocks = initialBlocks();
      done = new Set();
      baseline = serialize(blocks);
      numbers = numberBlocks(blocks);
      renderView();
      renderSource(false);
      box.scrollTo({ top: 0 });
      insight.textContent = firstInsight;
      setButtons();
      return;
    }
    if (done.has(action)) return;
    baseline = serialize(blocks);
    done.add(action);
    if (action === 'row') {
      const table = blocks.find(block => block.type === 'table');
      table.rows.push([...EXTRA_ROW]);
      renderView(new Set([`row-${table.rows.length - 1}`]));
      renderSource(true);
      insight.textContent = '행을 더했고, 원문에도 표의 한 줄이 늘었습니다. 다른 줄은 건드리지 않았습니다.';
    } else {
      const addition = ADDITIONS[action];
      const at = blocks.findIndex(block => block.id === addition.after) + 1;
      const added = addition.blocks.map(block => ({ ...block }));
      blocks.splice(at, 0, ...added);
      renderView(new Set(added.map(block => block.id)));
      renderSource(true);
      insight.textContent = addition.insight;
    }
    setButtons();
  }

  root.addEventListener('click', event => {
    const button = event.target.closest('[data-doc-action]');
    if (button) apply(button.dataset.docAction);
  });

  // Editing a value in place: only the model and the saved text are refreshed, so the caret stays put.
  view.addEventListener('focusin', event => {
    if (event.target.matches?.('td[data-row]')) baseline = serialize(blocks);
  });
  view.addEventListener('keydown', event => {
    if (event.target.matches?.('td[data-row]') && (event.key === 'Enter' || event.key === 'Escape')) {
      event.preventDefault();
      event.target.blur();
    }
  });
  view.addEventListener('input', event => {
    const cell = event.target.closest?.('td[data-row]');
    if (!cell) return;
    const table = blocks.find(block => block.type === 'table');
    const text = cell.textContent.replace(/[\n\r|]/g, ' ').trim().slice(0, 24);
    table.rows[Number(cell.dataset.row)][2] = text;
    const count = renderSource(true);
    if (count === 1) insight.textContent = '한 칸을 고쳤고, 원문에서도 그 한 줄만 바뀌었습니다. 변경 내용을 그대로 검토할 수 있습니다.';
    else if (count > 1) insight.textContent = '값이 길어져 열이 넓어졌습니다. 리치오는 표를 열 너비에 맞춰 저장하므로 이때는 표의 줄 맞춤이 함께 바뀝니다.';
  });

  renderView();
  renderSource(false);
  setButtons();
}
