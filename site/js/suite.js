// Four more plugins behind one tab rail. Each panel pairs a small replay of the
// plugin's idea with the real screen where one was captured. All data is synthetic;
// the wording and sample values come from the plugins' own bundled samples.

const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const repo = path => `https://github.com/litzio/plugins/tree/master/plugins/${path}`;
const shot = (file, alt, caption) => `<figure class="shot"><img src="assets/${file}" width="1440" height="900" loading="lazy" decoding="async" alt="${alt}"><figcaption><span class="badge badge-real">실제 화면</span>${caption}</figcaption></figure>`;
const intro = (title, text, path, extra = '') => `<div class="suite-intro"><h3>${title}</h3><p>${text}</p><p class="suite-meta"><span class="badge badge-real">공식 배포처</span>${extra}<a href="${repo(path)}">저장소에서 보기</a></p></div>`;

// ── 요구사항 도출 ──
const REQ = [
  { id: 'REQ-0004', state: '제안', sure: '확신 높음', source: 'OBC는 단상과 삼상 교류 입력을 모두 지원해야 한다.', text: 'OBC는 단상과 삼상 교류 입력을 모두 지원해야 한다.' },
  { id: 'REQ-0005', state: '제안', sure: '확신 높음', source: 'OBC는 삼상 입력에서 정격 출력 11 kW를 내야 한다.', text: 'OBC는 삼상 입력에서 정격 출력 11 kW를 내야 한다.' },
  { id: 'REQ-0011', state: '제외 제안 · 정보성', sure: '확신 높음', source: 'NOTE 동작 전압 범위 밖에서는 OBC가 충전을 멈출 수 있다.', text: '참고로 적은 문장이라 요구사항이 아닙니다.' },
  { id: 'REQ-0014', state: '제안', sure: '확신 낮음', source: '출력 전압 리플은 피크-피크 5 V 이하여야 한다.', text: 'OBC의 직류 출력 전압 리플은 피크-피크 5 V 이하여야 한다.' },
];

function reqPanel(panel) {
  panel.innerHTML = `${intro('요구사항 도출', '고객 사양 문서에서 ‘해야 한다’ 같은 규범 문장을 규칙으로 찾고, 비서가 후보마다 요구사항을 제안합니다. 사람은 원문과 제안을 나란히 보며 채택하거나 제외합니다.', 'requirements')}
    <div class="vig">
      <p class="vig-bar"><span><span class="badge badge-demo">재현</span>제안을 눌러 원문을 확인하고 채택하거나 제외해 보세요.</span><span data-req-count></span></p>
      <div class="req">
        <div class="sheet req-src" aria-label="원문"><h5><span class="num">2.1</span>교류 입력</h5><p>${REQ.slice(0, 3).map((row, index) => `<mark data-req="${index}">${row.source}</mark>`).join(' ')}</p><h5><span class="num">2.2</span>직류 출력</h5><p><mark data-req="3">${REQ[3].source}</mark></p></div>
        <ul class="req-rows" aria-label="조항별 제안">${REQ.map((row, index) => `<li class="req-row" data-req="${index}" tabindex="0"><code>${row.id}</code><span class="st ${row.sure.endsWith('높음') ? 'hi' : 'lo'}" data-state>${row.state} · ${row.sure}</span><span class="acts"><button type="button" data-act="accept">채택</button><button type="button" data-act="exclude">제외</button></span><span class="txt">${row.text}</span></li>`).join('')}</ul>
      </div>
    </div>
    ${shot('app-requirements.webp', '요구사항 도출의 검토 화면. 왼쪽 원문 표의 한 칸이 선택되어 있고 오른쪽에 조항별 제안과 채택·고치기·제외 단추가 있다.', '플러그인에 든 합성 고객 사양을 검토하는 화면. 고른 제안의 근거가 원문에서 강조됩니다.')}`;
  const handled = new Map();
  const count = panel.querySelector('[data-req-count]');
  const refresh = () => { count.innerHTML = `후보 <b>${REQ.length}</b> · 처리 <b>${handled.size}</b> · 남음 <b>${REQ.length - handled.size}</b>`; };
  const focusRow = index => {
    for (const node of panel.querySelectorAll('[data-req]')) node.classList.toggle('is-on', node.dataset.req === String(index));
  };
  panel.addEventListener('click', event => {
    const target = event.target.closest('[data-req]');
    if (!target) return;
    const index = Number(target.dataset.req);
    focusRow(index);
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    handled.set(index, act);
    const row = panel.querySelector(`.req-row[data-req="${index}"]`);
    row.classList.add(act === 'accept' ? 'is-accepted' : 'is-excluded');
    row.querySelector('[data-state]').textContent = act === 'accept' ? '채택' : '제외';
    panel.querySelector(`mark[data-req="${index}"]`).classList.add('is-done');
    refresh();
  });
  panel.addEventListener('focusin', event => {
    const row = event.target.closest('.req-row');
    if (row) focusRow(Number(row.dataset.req));
  });
  refresh();
  focusRow(0);
}

// ── Engineering Lifecycle ──
const TRACE = [
  { code: 'CUS-042', kind: '고객 요구', title: 'Emergency shutdown timing', text: '고객 사양 개정본의 조항입니다. 선택하면 원본 PDF의 해당 쪽에서 조항이 강조됩니다.' },
  { code: 'SYS-042', kind: '시스템 요구', title: 'Shutdown within allocated timing', text: '고객 요구에서 도출한 시스템 요구사항입니다. 구조 요소에 할당하고 검증 방법과 잇습니다.' },
  { code: 'VM-031', kind: '검증 방법', title: 'Shutdown timing HIL', quote: 'Measure time from the accepted stop request to a persistent current threshold crossing.' },
  { code: 'VX-027', kind: '검증 실행', title: 'Historical shutdown timing run', quote: 'Passed at 108 ms against the historical 200 ms requirement.' },
  { code: 'EV-051', kind: '증거', title: 'HIL waveform', quote: 'Synthetic HIL evidence with recorded crossing and acceptance limit.' },
];

function lifePanel(panel) {
  panel.innerHTML = `${intro('Engineering Lifecycle', '고객 문서에서 요구사항, 설계, 검증 증거까지의 관계를 한곳에서 따라갑니다. 합성한 22 kW 양방향 OBC와 열관리 컨트롤러 과제가 들어 있어 설치하면 바로 둘러볼 수 있습니다.', 'engineering-lifecycle', '<span>Automotive SPICE® PAM 4.1 식별자 사용 · 능력 수준 자동 산정은 하지 않음</span>')}
    <div class="vig trace">
      <p class="vig-bar"><span><span class="badge badge-demo">재현</span>고객 요구 한 줄이 어떤 증거로 닫히는지 따라가 보세요.</span></p>
      <div class="trace-chain" role="group" aria-label="추적 사슬">${TRACE.map((node, index) => `${index ? '<span class="trace-arrow" aria-hidden="true">→</span>' : ''}<button type="button" aria-pressed="false" data-trace="${index}"><small>${node.kind}</small><code>${node.code}</code><span>${node.title}</span></button>`).join('')}</div>
      <div class="trace-detail" data-trace-detail aria-live="polite"></div>
    </div>
    ${shot('app-lifecycle.webp', 'Engineering Lifecycle의 Portfolio 화면. 두 합성 과제의 산출물 승인율, 추적 범위, 검증 실행 범위와 최근 변경이 보인다.', '합성 과제 두 개의 진행을 비교하는 Portfolio 화면.')}`;
  const detail = panel.querySelector('[data-trace-detail]');
  const buttons = [...panel.querySelectorAll('[data-trace]')];
  const select = index => {
    const node = TRACE[index];
    buttons.forEach((button, at) => {
      button.setAttribute('aria-pressed', String(at === index));
      button.classList.toggle('is-path', at < index);
    });
    detail.innerHTML = `<h4>${node.code} · ${node.title}</h4>${node.text ? `<p>${node.text}</p>` : ''}${node.quote ? `<blockquote lang="en">${node.quote}</blockquote><p>플러그인에 든 합성 자료의 기록입니다.</p>` : ''}`;
  };
  panel.addEventListener('click', event => {
    const button = event.target.closest('[data-trace]');
    if (button) select(Number(button.dataset.trace));
  });
  select(0);
}

// ── 회의록 ──
const LINES = [
  ['00:00', '그럼 전류 루프 시험 결과부터 보겠습니다. 목표 대역폭은 800 Hz였습니다.'],
  ['00:12', '측정한 루프 응답으로는 760 Hz쯤 나왔고, 위상 여유는 충분했습니다.'],
  ['00:27', '부하를 두 배로 올렸을 때 과도 응답은 다음 주에 다시 측정하기로 하죠.'],
  ['00:41', '설계 노트의 표는 제가 오늘 고쳐 두겠습니다.'],
];

function meetPanel(panel) {
  const bars = Array.from({ length: 72 }, (_, index) => 18 + Math.round(70 * Math.abs(Math.sin(index * 1.7) * Math.cos(index * 0.37))));
  panel.innerHTML = `${intro('회의록', '녹음 파일을 이 PC에서 전사해, 시각이 붙은 전사 단락과 5분 단위 개요가 든 회의록 문서를 녹음 옆에 만듭니다. 녹음과 전사 내용은 PC 밖으로 나가지 않습니다.', 'meeting-notes', '<span>Windows x64 · whisper.cpp · MP3·M4A·WAV</span>')}
    <div class="vig meet">
      <p class="vig-bar"><span><span class="badge badge-demo">재현</span>지어낸 회의입니다. 실제 전사 속도는 PC와 녹음에 따라 다릅니다.</span><button type="button" class="chip" data-meet-start>전사 시작</button></p>
      <div class="meet-wave" aria-hidden="true">${bars.map(height => `<i style="--h:${height}"></i>`).join('')}</div>
      <ol class="meet-lines" data-meet-lines aria-live="polite"><li class="placeholder">설계 검토 회의.m4a · 0분 52초</li></ol>
    </div>
    <p class="suite-note">만들어진 회의록은 리치오 문서라서, 이어서 비서에게 요약과 결정 사항 정리를 맡길 수 있습니다.</p>`;
  const lines = panel.querySelector('[data-meet-lines]');
  const wave = [...panel.querySelectorAll('.meet-wave i')];
  const button = panel.querySelector('[data-meet-start]');
  let run = 0;
  button.addEventListener('click', async () => {
    const mine = run += 1;
    button.disabled = true;
    lines.innerHTML = '';
    wave.forEach(bar => bar.classList.remove('is-done'));
    for (let index = 0; index < LINES.length; index += 1) {
      const until = Math.round(((index + 1) / LINES.length) * wave.length);
      for (let at = Math.round((index / LINES.length) * wave.length); at < until; at += 1) {
        if (!reduceQuery.matches) await new Promise(resolve => window.setTimeout(resolve, 28));
        if (mine !== run || !panel.isConnected) return;
        wave[at].classList.add('is-done');
      }
      const item = document.createElement('li');
      item.innerHTML = `<time>${LINES[index][0]}</time><span>${LINES[index][1]}</span>`;
      lines.append(item);
    }
    button.disabled = false;
    button.textContent = '다시 전사';
  });
}

// ── Jira Dashboard ──
function jiraPanel(panel) {
  panel.innerHTML = `${intro('Jira Dashboard', 'Jira Data Center 이슈의 기한과 추이를 리치오 안에서 살핍니다. 읽기 전용이며, 같은 검색 범위를 표와 보드로 검토하고 고른 이슈를 리치오 문서의 표로 내보냅니다.', 'jira-dashboard', '<span>연결 없이 둘러보는 합성 데모 포함</span>')}
    ${shot('app-jira.webp', 'Jira Dashboard의 Overview 화면. 전체·진행 중·미해결·해결·기한 초과 이슈 수와 이슈 흐름 그래프, 7일 안에 기한이 오는 이슈 목록이 보인다.', '플러그인에 든 합성 데모 데이터로 연 Overview. 기한 초과와 임박 이슈를 눌러 관련 이슈로 이동합니다.')}
    <p class="suite-note">연결 주소는 설정에, 접속 토큰은 Windows의 비밀 저장소에 따로 보관합니다.</p>`;
}

const PANELS = { req: reqPanel, life: lifePanel, meet: meetPanel, jira: jiraPanel };

export function init(root) {
  const panel = root.querySelector('[data-suite-panel]');
  const tabs = [...root.querySelectorAll('[data-suite-tab]')];
  let current = null;

  function select(id, focus) {
    if (!PANELS[id]) return;
    for (const tab of tabs) {
      const on = tab.dataset.suiteTab === id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on) {
        panel.setAttribute('aria-labelledby', tab.id);
        panel.style.setProperty('--k', tab.style.getPropertyValue('--c'));
        if (focus) tab.focus();
      }
    }
    if (current === id) return;
    current = id;
    // Each panel gets a fresh element so listeners of the previous one go away with it.
    const next = document.createElement('div');
    next.className = 'suite-body';
    panel.replaceChildren(next);
    PANELS[id](next);
  }

  root.addEventListener('click', event => {
    const tab = event.target.closest('[data-suite-tab]');
    if (tab) select(tab.dataset.suiteTab, false);
  });
  root.querySelector('[role="tablist"]').addEventListener('keydown', event => {
    const index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    const move = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!move) return;
    event.preventDefault();
    select(tabs[(index + move + tabs.length) % tabs.length].dataset.suiteTab, true);
  });
  root.addEventListener('suite:open', event => select(event.detail, false));
  select(root.dataset.want || 'req', false);
}
