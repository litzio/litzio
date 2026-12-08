// The assistant strand: a replay of one small job. No model is called; the commands
// and their output are the real CLI's, run on a copy of the bundled Korean sample.

const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const BEFORE = '500 Hz';
const AFTER = '800 Hz';

const STEPS = [
  { kind: 'me', html: '표 1의 목표 대역폭을 800 Hz로 올리고, 문서가 온전한지 검사해 줘.' },
  { kind: 'ai', html: '표의 구조와 고칠 칸의 위치를 먼저 확인합니다.' },
  {
    kind: 'tool',
    html: '<b>$ litzio inspect 설계노트.md</b>\n<span class="dim">...</span>\n6 table numbers=table:1\n<span class="dim">...</span>\n  6,5,0 cell header=false textEditable=true text="목표 대역폭"\n  6,5,2 cell header=false textEditable=true text="500 Hz"',
  },
  {
    kind: 'tool',
    html: '<b>$ litzio update-table-cell 설계노트.md --path 6,5,2 --text "800 Hz"</b>\n<b>$ git diff -U0 설계노트.md</b>\n<span class="del">-| 목표 대역폭   | $f_c$             | 500 Hz |</span>\n<span class="add">+| 목표 대역폭   | $f_c$             | 800 Hz |</span>',
    effect: 'edit',
  },
  { kind: 'tool', html: '<b>$ litzio check 설계노트.md</b>\nstructure valid\n<span class="dim">...</span>\nnumbering: automatic\nwriteability ok' },
  { kind: 'ai', html: '목표 대역폭을 800 Hz로 고쳤습니다. 표에서 그 한 칸만 바뀌었고, 문서 검사를 통과했습니다.' },
  { kind: 'receipt', html: '<span>바뀐 파일 1개</span><code>설계노트.md</code><span>· 표 1의 칸 1곳</span>', effect: 'done' },
];

const docHtml = value => `
  <h5><span class="num">1</span>설계 조건</h5>
  <table>
    <thead><tr><th>항목</th><th>기호</th><th class="r">공칭값</th></tr></thead>
    <tbody>
      <tr><td>직류 입력 전압</td><td><i>V</i><sub>dc</sub></td><td class="r">48 V</td></tr>
      <tr><td>필터 인덕턴스</td><td><i>L</i></td><td class="r">2 mH</td></tr>
      <tr><td>직렬 저항</td><td><i>R</i></td><td class="r">0.10 Ω</td></tr>
      <tr><td>제어 주파수</td><td><i>f</i><sub>s</sub></td><td class="r">20 kHz</td></tr>
      <tr><td>목표 대역폭</td><td><i>f</i><sub>c</sub></td><td class="r"><span data-cell>${value}</span></td></tr>
    </tbody>
  </table>
  <p class="caption"><span class="cap-num">표 1.</span> 전류 루프 계산에 사용하는 공칭 입력</p>
  <p><span class="ref">표 1</span>의 값은 하나의 공칭 운전점을 정의한다. 계산한 대역폭은 조정 목표이며, 실제로 달성한 대역폭은 측정한 루프 응답으로 확인한다.</p>
  <h5><span class="num">2</span>플랜트와 제어 법칙</h5>
  <p>이상화 모델에서는 PI 영점으로 공칭 플랜트의 극점을 상쇄한다. 이득은 <span class="ref">식 (1)</span>로 정한다.</p>
  <div class="eq"><math display="block"><msub><mi>K</mi><mi>p</mi></msub><mo>=</mo><mi>L</mi><msub><mi>ω</mi><mi>c</mi></msub><mo>,</mo><mspace width="2em"/><msub><mi>K</mi><mi>i</mi></msub><mo>=</mo><mi>R</mi><msub><mi>ω</mi><mi>c</mi></msub></math><span class="eq-num">(1)</span></div>`;

export function init(root) {
  const log = root.querySelector('[data-replay-log]');
  const play = root.querySelector('[data-replay-play]');
  const undo = root.querySelector('[data-replay-undo]');
  const doc = root.querySelector('[data-replay-doc]');
  let run = 0;

  const placeholder = () => { log.innerHTML = '<li class="placeholder">‘맡겨 보기’를 누르면 비서가 표의 한 칸을 고치고 검사하는 과정을 재생합니다.</li>'; };
  const setCell = (value, mark) => {
    const cell = doc.querySelector('[data-cell]');
    cell.textContent = value;
    cell.classList.toggle('hit', mark);
    if (mark) window.setTimeout(() => cell.classList.remove('hit'), 2200);
  };
  const add = step => {
    const item = document.createElement('li');
    item.className = step.kind;
    item.innerHTML = step.html;
    log.append(item);
    log.scrollTop = log.scrollHeight;
    if (step.effect === 'edit') setCell(AFTER, true);
    if (step.effect === 'done') undo.disabled = false;
  };
  const wait = ms => new Promise(resolve => window.setTimeout(resolve, reduceQuery.matches ? 0 : ms));

  async function start() {
    const mine = run += 1;
    log.innerHTML = '';
    undo.disabled = true;
    play.disabled = true;
    setCell(BEFORE, false);
    for (const step of STEPS) {
      await wait(step.kind === 'me' ? 150 : step.kind === 'tool' ? 950 : 750);
      if (mine !== run) return;
      add(step);
    }
    play.disabled = false;
    play.textContent = '다시 재생';
  }

  play.addEventListener('click', start);
  undo.addEventListener('click', () => {
    run += 1;
    setCell(BEFORE, true);
    undo.disabled = true;
    play.disabled = false;
    add({ kind: 'ai', html: '되돌렸습니다. 설계노트.md가 비서가 고치기 전의 내용으로 돌아갔습니다.' });
  });

  doc.innerHTML = docHtml(BEFORE);
  placeholder();
  // Plays once by itself when it comes into view; never under reduced motion.
  if ('IntersectionObserver' in window && !reduceQuery.matches) {
    const watcher = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      watcher.disconnect();
      if (run === 0) start();
    }, { threshold: 0.6 });
    watcher.observe(root);
  }
}
