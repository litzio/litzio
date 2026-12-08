// A buck converter solved in the page so the idea of LitzSim can be touched.
// Deliberately small: ideal switch and diode, two states (inductor current, capacitor
// voltage), fixed step. It is not LitzSim's engine and makes no accuracy claim.

const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const AMBER = '#ffb65c';
const BLUE = '#8fb8ff';
const GRID = 'rgba(255,238,244,.09)';
const AXIS = 'rgba(255,238,244,.5)';
const SUBSTEPS = 24;

const CONTROLS = [
  { key: 'vin', label: '입력 전압', min: 6, max: 48, step: 1, value: 12, show: v => `${v} V` },
  { key: 'duty', label: '듀티비', min: 0.1, max: 0.9, step: 0.01, value: 0.42, show: v => v.toFixed(2) },
  { key: 'fsw', label: '스위칭 주파수', min: 20, max: 200, step: 10, value: 100, show: v => `${v} kHz` },
  { key: 'l', label: '인덕턴스 L1', min: 22, max: 470, step: 2, value: 100, show: v => `${v} µH` },
  { key: 'c', label: '커패시턴스 C1', min: 22, max: 680, step: 2, value: 220, show: v => `${v} µF` },
  { key: 'r', label: '부하 저항', min: 0.5, max: 30, step: 0.5, value: 5, show: v => `${v.toFixed(1)} Ω` },
];

function simulate(params) {
  const L = params.l * 1e-6;
  const C = params.c * 1e-6;
  const period = 1 / (params.fsw * 1e3);
  // Long enough to see the start-up ring die down, on a round number of milliseconds.
  const natural = 2 * Math.PI * Math.sqrt(L * C);
  const total = Math.min(0.03, Math.max(0.004, Math.ceil(natural * 9 * 500) / 500));
  const cycles = Math.round(total / period);
  const stepAt = params.step ? Math.round(cycles * 0.6) : Infinity;
  const columns = 720;
  const perColumn = cycles / columns;
  const env = { vMin: new Float32Array(columns).fill(Infinity), vMax: new Float32Array(columns).fill(-Infinity), iMin: new Float32Array(columns).fill(Infinity), iMax: new Float32Array(columns).fill(-Infinity) };
  const tailCycles = 3;
  const tail = { i: [], v: [], gate: [] };
  const dtOn = (params.duty * period) / SUBSTEPS;
  const dtOff = ((1 - params.duty) * period) / SUBSTEPS;
  let current = 0;
  let voltage = 0;
  let discontinuous = false;
  let sumV = 0;
  let count = 0;

  for (let cycle = 0; cycle < cycles; cycle += 1) {
    const R = cycle >= stepAt ? params.r / 2 : params.r;
    const column = Math.min(columns - 1, Math.floor(cycle / perColumn));
    const inTail = cycle >= cycles - tailCycles;
    for (let sub = 0; sub < SUBSTEPS * 2; sub += 1) {
      const on = sub < SUBSTEPS;
      const dt = on ? dtOn : dtOff;
      // Switch on: the inductor sees Vin - vC. Off: the diode carries it until the current reaches zero.
      current += (dt * ((on ? params.vin : 0) - voltage)) / L;
      if (!on && current < 0) {
        current = 0;
        if (inTail) discontinuous = true;
      }
      voltage += (dt * (current - voltage / R)) / C;
      if (voltage < env.vMin[column]) env.vMin[column] = voltage;
      if (voltage > env.vMax[column]) env.vMax[column] = voltage;
      if (current < env.iMin[column]) env.iMin[column] = current;
      if (current > env.iMax[column]) env.iMax[column] = current;
      if (inTail) {
        tail.i.push(current);
        tail.v.push(voltage);
        tail.gate.push(on ? 1 : 0);
        sumV += voltage * dt;
        count += dt;
      }
    }
  }
  const tailMin = values => Math.min(...values);
  const tailMax = values => Math.max(...values);
  return {
    total, period, columns, env, tail, tailCycles, stepAt: params.step ? 0.6 : null,
    vout: sumV / count,
    rippleI: tailMax(tail.i) - tailMin(tail.i),
    rippleV: tailMax(tail.v) - tailMin(tail.v),
    discontinuous,
  };
}

const niceMax = value => {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const scaled = value / power;
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10) * power;
};
const trim = value => (Math.abs(value) >= 100 ? value.toFixed(0) : Math.abs(value) >= 10 ? value.toFixed(1) : value.toFixed(2)).replace(/\.?0+$/, '') || '0';

function prepare(canvas) {
  const rect = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const aspect = Number(canvas.getAttribute('height')) / Number(canvas.getAttribute('width'));
  const width = Math.max(280, rect.width);
  const height = Math.round(width * (canvas.dataset.aspect ? Number(canvas.dataset.aspect) : aspect));
  if (!canvas.dataset.aspect) canvas.dataset.aspect = String(aspect);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.lineJoin = 'round';
  return { ctx, width, height };
}

function drawLong(canvas, result) {
  const { ctx, width, height } = prepare(canvas);
  const box = { left: 44, right: width - 44, top: 22, bottom: height - 26 };
  const plotWidth = box.right - box.left;
  const plotHeight = box.bottom - box.top;
  const vTop = niceMax(Math.max(...result.env.vMax) * 1.08);
  const iTop = niceMax(Math.max(...result.env.iMax) * 1.08);
  const x = column => box.left + (column / (result.columns - 1)) * plotWidth;
  const y = (value, top) => box.bottom - (value / top) * plotHeight;

  ctx.lineWidth = 1;
  ctx.textBaseline = 'middle';
  for (let line = 0; line <= 4; line += 1) {
    const yy = box.top + (plotHeight * line) / 4;
    ctx.strokeStyle = GRID;
    ctx.beginPath(); ctx.moveTo(box.left, yy); ctx.lineTo(box.right, yy); ctx.stroke();
    ctx.fillStyle = AMBER; ctx.textAlign = 'right';
    ctx.fillText(trim(vTop * (1 - line / 4)), box.left - 8, yy);
    ctx.fillStyle = BLUE; ctx.textAlign = 'left';
    ctx.fillText(trim(iTop * (1 - line / 4)), box.right + 8, yy);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = AMBER; ctx.textAlign = 'left'; ctx.fillText('출력 전압 (V)', box.left, 12);
  ctx.fillStyle = BLUE; ctx.textAlign = 'right'; ctx.fillText('인덕터 전류 (A)', box.right, 12);
  ctx.fillStyle = AXIS; ctx.textAlign = 'center';
  const totalMs = result.total * 1000;
  for (let tick = 0; tick <= 4; tick += 1) ctx.fillText(`${trim((totalMs * tick) / 4)} ms`, box.left + (plotWidth * tick) / 4, height - 8);

  if (result.stepAt !== null) {
    const xx = box.left + plotWidth * result.stepAt;
    ctx.strokeStyle = 'rgba(255,238,244,.4)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(xx, box.top); ctx.lineTo(xx, box.bottom); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,238,244,.75)'; ctx.textAlign = 'left';
    ctx.fillText('부하 2배', xx + 6, box.top + 12);
  }

  // Each trace is the band between the lowest and highest value inside a pixel column: the band is the ripple.
  const band = (low, high, top, color) => {
    ctx.beginPath();
    for (let column = 0; column < result.columns; column += 1) ctx.lineTo(x(column), y(high[column], top));
    for (let column = result.columns - 1; column >= 0; column -= 1) ctx.lineTo(x(column), y(low[column], top));
    ctx.closePath();
    ctx.globalAlpha = 0.3; ctx.fillStyle = color; ctx.fill();
    ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 1.3; ctx.stroke();
  };
  band(result.env.iMin, result.env.iMax, iTop, BLUE);
  band(result.env.vMin, result.env.vMax, vTop, AMBER);
}

function drawZoom(canvas, result) {
  const { ctx, width, height } = prepare(canvas);
  const box = { left: 44, right: width - 44, top: 20, bottom: height - 26 };
  const gateHeight = 26;
  const plotBottom = box.bottom - gateHeight - 10;
  const samples = result.tail.i;
  const low = Math.min(...samples);
  const high = Math.max(...samples);
  const pad = Math.max((high - low) * 0.18, 0.02);
  const min = Math.max(0, low - pad);
  const max = high + pad;
  // Sub-steps of the on and off intervals have different lengths, so place samples by time.
  const times = [];
  let time = 0;
  const onStep = result.tail.gate.filter(Boolean).length / result.tailCycles;
  const offStep = samples.length / result.tailCycles - onStep;
  const duty = result.dutyUsed;
  for (const gate of result.tail.gate) {
    time += gate ? duty / onStep : (1 - duty) / offStep;
    times.push(time);
  }
  const x = t => box.left + (t / result.tailCycles) * (box.right - box.left);
  const y = value => plotBottom - ((value - min) / (max - min)) * (plotBottom - box.top);

  ctx.lineWidth = 1;
  ctx.textBaseline = 'middle';
  for (let line = 0; line <= 2; line += 1) {
    const yy = box.top + ((plotBottom - box.top) * line) / 2;
    ctx.strokeStyle = GRID;
    ctx.beginPath(); ctx.moveTo(box.left, yy); ctx.lineTo(box.right, yy); ctx.stroke();
    ctx.fillStyle = BLUE; ctx.textAlign = 'right';
    ctx.fillText(trim(max - ((max - min) * line) / 2), box.left - 8, yy);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = BLUE; ctx.textAlign = 'left'; ctx.fillText('인덕터 전류 (A)', box.left, 12);
  ctx.fillStyle = AXIS; ctx.textAlign = 'center';
  const periodUs = result.period * 1e6;
  for (let tick = 0; tick <= result.tailCycles; tick += 1) ctx.fillText(`${trim(periodUs * tick)} µs`, x(tick), height - 8);

  ctx.beginPath();
  ctx.moveTo(x(0), y(samples[samples.length - 1]));
  samples.forEach((value, index) => ctx.lineTo(x(times[index]), y(value)));
  ctx.strokeStyle = BLUE; ctx.lineWidth = 2; ctx.stroke();

  ctx.beginPath();
  const gateY = on => box.bottom - (on ? gateHeight : 0);
  ctx.moveTo(x(0), gateY(true));
  for (let cycle = 0; cycle < result.tailCycles; cycle += 1) {
    ctx.lineTo(x(cycle), gateY(true)); ctx.lineTo(x(cycle + duty), gateY(true));
    ctx.lineTo(x(cycle + duty), gateY(false)); ctx.lineTo(x(cycle + 1), gateY(false));
  }
  ctx.strokeStyle = AMBER; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = AMBER; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText('게이트', box.left - 8, box.bottom - gateHeight / 2);
}

const SCHEMATIC = `<svg viewBox="0 0 560 250" role="img" aria-label="벅 컨버터 회로도. 입력 전원, 스위치 Q1, 다이오드 D1, 인덕터 L1, 커패시터 C1과 부하.">
  <path class="flow flow-on" data-flow="on" d="M60 60H470V190H60" />
  <path class="flow flow-off" data-flow="off" d="M210 190V60H470V190H210" />
  <path class="w" d="M60 110V60H128M176 60H250M342 60H470V104M470 150V190H60V136M210 60V104M210 140V190M390 60V112M390 130V190" />
  <path class="w" d="M250 60c5-18 18-18 23 0c5-18 18-18 23 0c5-18 18-18 23 0c5-18 18-18 23 0" />
  <path class="w" d="M44 110h32M52 119h16M44 128h32M52 137h16" />
  <g data-switch><path class="w sw-arm" d="M128 60L172 60" /></g>
  <circle cx="128" cy="60" r="4" fill="#cfc4ca" /><circle cx="176" cy="60" r="4" fill="#cfc4ca" />
  <path class="w" d="M196 140h28l-14-36z" fill="#cfc4ca" /><path class="w" d="M196 104h28" />
  <path class="w" d="M374 112h32M374 130h32" />
  <rect class="w" x="458" y="104" width="24" height="46" rx="3" />
  <circle cx="210" cy="60" r="3.2" fill="#cfc4ca" /><circle cx="390" cy="60" r="3.2" fill="#cfc4ca" /><circle cx="210" cy="190" r="3.2" fill="#cfc4ca" /><circle cx="390" cy="190" r="3.2" fill="#cfc4ca" />
  <g class="lbl"><text x="20" y="100">V1</text><text x="140" y="36">Q1</text><text x="232" y="128">D1</text><text x="284" y="30">L1</text><text x="412" y="116">C1</text><text x="494" y="122">부하</text></g>
  <g class="val"><text x="14" y="150" data-val="vin"></text><text x="268" y="86" data-val="l"></text><text x="412" y="134" data-val="c"></text><text x="494" y="140" data-val="r"></text><text x="128" y="86" data-val="fsw"></text></g>
  <text class="state" x="280" y="232" text-anchor="middle" data-state></text>
</svg>`;

export function init(root) {
  const schematic = root.querySelector('[data-sim-schematic]');
  const controls = root.querySelector('[data-sim-controls]');
  const readouts = root.querySelector('[data-sim-readouts]');
  const span = root.querySelector('[data-sim-span]');
  const longCanvas = root.querySelector('[data-sim-long]');
  const zoomCanvas = root.querySelector('[data-sim-zoom]');
  const params = Object.fromEntries(CONTROLS.map(control => [control.key, control.value]));
  params.step = true;

  schematic.innerHTML = SCHEMATIC;
  controls.innerHTML = `${CONTROLS.map(control => `<label>${control.label}<output data-out="${control.key}"></output><input type="range" min="${control.min}" max="${control.max}" step="${control.step}" value="${control.value}" data-param="${control.key}"></label>`).join('')}
    <div class="sim-toggle"><button type="button" class="chip chip-strong" style="--accent: var(--p-sim)" aria-pressed="true" data-sim-step>부하 계단 넣기</button><button type="button" class="chip chip-quiet" data-sim-reset>예제 값으로</button></div>`;
  root.querySelector('.sim-left').insertAdjacentHTML('beforeend', '<ul class="sim-try" aria-label="해 볼 것"><li><b>부하 저항</b>을 키우면 감쇠가 줄어 기동할 때 더 오래 출렁입니다.</li><li><b>인덕턴스</b>를 줄이거나 부하를 가볍게 하면 전류가 0에 닿는 불연속 모드가 됩니다.</li><li><b>스위칭 주파수</b>를 올리면 리플 띠가 얇아집니다.</li></ul>');
  readouts.innerHTML = ['평균 출력 전압', '인덕터 전류 리플', '출력 전압 리플', '도통 모드'].map((label, index) => `<div><span>${label}</span><b data-read="${index}"${index === 3 ? ' class="mode"' : ''}></b></div>`).join('');

  const flowOn = schematic.querySelector('[data-flow="on"]');
  const flowOff = schematic.querySelector('[data-flow="off"]');
  const arm = schematic.querySelector('.sw-arm');
  const state = schematic.querySelector('[data-state]');
  let result = null;
  let queued = 0;

  function showState(on) {
    flowOn.classList.toggle('is-on', on);
    flowOff.classList.toggle('is-on', !on);
    arm.style.transform = on ? 'rotate(0deg)' : 'rotate(-24deg)';
    state.textContent = on ? '스위치 켜짐 · 인덕터에 에너지를 싣는 구간' : '스위치 꺼짐 · 다이오드로 전류가 이어지는 구간';
  }

  function compute() {
    queued = 0;
    result = simulate(params);
    result.dutyUsed = params.duty;
    for (const control of CONTROLS) {
      controls.querySelector(`[data-out="${control.key}"]`).textContent = control.show(params[control.key]);
      const label = schematic.querySelector(`[data-val="${control.key}"]`);
      if (label) label.textContent = control.show(params[control.key]);
    }
    const read = index => readouts.querySelector(`[data-read="${index}"]`);
    read(0).textContent = `${result.vout.toFixed(2)} V`;
    read(1).textContent = result.rippleI >= 1 ? `${result.rippleI.toFixed(2)} A` : `${(result.rippleI * 1000).toFixed(0)} mA`;
    read(2).textContent = result.rippleV >= 1 ? `${result.rippleV.toFixed(2)} V` : `${(result.rippleV * 1000).toFixed(1)} mV`;
    read(3).textContent = result.discontinuous ? '불연속(DCM)' : '연속(CCM)';
    span.textContent = `0 – ${trim(result.total * 1000)} ms · 띠의 두께가 리플`;
    drawLong(longCanvas, result);
    drawZoom(zoomCanvas, result);
  }
  const schedule = () => { if (!queued) queued = requestAnimationFrame(compute); };

  controls.addEventListener('input', event => {
    const key = event.target.dataset?.param;
    if (!key) return;
    params[key] = Number(event.target.value);
    schedule();
  });
  controls.addEventListener('click', event => {
    const toggle = event.target.closest('[data-sim-step]');
    if (toggle) {
      params.step = !params.step;
      toggle.setAttribute('aria-pressed', String(params.step));
      schedule();
    }
    if (event.target.closest('[data-sim-reset]')) {
      for (const control of CONTROLS) {
        params[control.key] = control.value;
        controls.querySelector(`[data-param="${control.key}"]`).value = control.value;
      }
      schedule();
    }
  });
  let resizeTimer = 0;
  window.addEventListener('resize', () => { window.clearTimeout(resizeTimer); resizeTimer = window.setTimeout(schedule, 120); });

  // The schematic alternates between the two conduction paths in slow motion, in proportion to the duty ratio.
  let on = true;
  let stateTimer = 0;
  let visible = false;
  const cycle = () => {
    window.clearTimeout(stateTimer);
    showState(on);
    if (!visible || reduceQuery.matches) return;
    stateTimer = window.setTimeout(() => { on = !on; cycle(); }, 700 + 2200 * (on ? params.duty : 1 - params.duty));
  };
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      cycle();
    }).observe(schematic);
  }
  schematic.addEventListener('click', () => { on = !on; cycle(); });

  showState(true);
  compute();
}
