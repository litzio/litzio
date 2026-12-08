// Page boot: masthead, section rail, reveals, and lazy start of each demo.
// Every demo module exports init(root) and is fetched only when its section comes near the viewport.
import { initHeroStrands } from './strands.js';

document.documentElement.classList.add('js');
const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const prefersReducedMotion = () => reduceQuery.matches;

const masthead = document.querySelector('[data-masthead]');
const rail = document.querySelector('[data-rail]');
const railLinks = rail ? [...rail.querySelectorAll('a')] : [];
const navLinks = [...document.querySelectorAll('.site-nav a.nav-section')];
const sections = railLinks.map(link => document.querySelector(link.getAttribute('href'))).filter(Boolean);

let ticking = false;
function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    masthead?.classList.toggle('is-stuck', window.scrollY > 12);
    const probe = window.innerHeight * 0.45;
    let current = sections[0];
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= probe) current = section;
    }
    if (!current) return;
    const hash = `#${current.id}`;
    for (const link of railLinks) {
      const on = link.getAttribute('href') === hash;
      link.classList.toggle('is-active', on);
      if (on) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current');
    }
    for (const link of navLinks) link.classList.toggle('is-active', link.getAttribute('href') === hash);
    rail?.classList.toggle('on-paper', current.classList.contains('paper'));
  });
}
window.addEventListener('scroll', onScroll, { passive: true });
window.addEventListener('resize', onScroll);
onScroll();

// Reveal figures once.
const revealTargets = document.querySelectorAll('[data-reveal]');
if ('IntersectionObserver' in window && !prefersReducedMotion()) {
  const revealObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-in');
      revealObserver.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  revealTargets.forEach(target => revealObserver.observe(target));
} else {
  revealTargets.forEach(target => target.classList.add('is-in'));
}

// Demos load when they come within one viewport of the screen.
const demos = [
  ['[data-docdemo]', () => import('./doc.js')],
  ['[data-replay]', () => import('./assistant.js')],
  ['[data-anatomy]', () => import('./anatomy.js')],
  ['[data-import]', () => import('./import.js')],
  ['[data-sim]', () => import('./sim.js')],
  ['[data-suite]', () => import('./suite.js')],
  ['[data-strands-finale]', () => import('./strands.js').then(module => ({ init: module.initFinaleStrands }))],
];
const pending = new Map();
const start = root => {
  const load = pending.get(root);
  if (!load) return;
  pending.delete(root);
  load().then(module => module.init(root)).catch(error => console.error('demo failed to start', error));
};
const demoObserver = 'IntersectionObserver' in window
  ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      demoObserver.unobserve(entry.target);
      start(entry.target);
    }
  }, { rootMargin: '100% 0px 100% 0px' })
  : null;
for (const [selector, load] of demos) {
  const root = document.querySelector(selector);
  if (!root) continue;
  pending.set(root, load);
  if (demoObserver) demoObserver.observe(root); else start(root);
}

// The plugin list links straight to a tab of the suite further down.
document.addEventListener('click', event => {
  const link = event.target.closest?.('[data-open-suite]');
  if (!link) return;
  const suite = document.querySelector('[data-suite]');
  if (!suite) return;
  suite.dataset.want = link.dataset.openSuite;
  start(suite);
  suite.dispatchEvent(new CustomEvent('suite:open', { detail: link.dataset.openSuite }));
});

const heroCanvas = document.querySelector('[data-strands]');
if (heroCanvas) initHeroStrands(heroCanvas);
