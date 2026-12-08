// The Litz bundle drawn on canvas. One twisted conductor enters from the left and
// separates into four groups that reach the four labels of the hero; the closing
// section draws the reverse, loose strands gathered into the mark.

const GROUP_COLORS = [
  [242, 234, 217], // document
  [232, 167, 110], // person
  [143, 184, 255], // assistant
  [255, 92, 138],  // plugin
];
const STRANDS_PER_GROUP = 7;
const TAU = Math.PI * 2;

const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const mix = (a, b, t) => a + (b - a) * t;
const rgba = (rgb, alpha, shade = 1) => `rgba(${Math.round(rgb[0] * shade)},${Math.round(rgb[1] * shade)},${Math.round(rgb[2] * shade)},${alpha})`;

function makeStrands() {
  const strands = [];
  for (let group = 0; group < GROUP_COLORS.length; group += 1) {
    for (let index = 0; index < STRANDS_PER_GROUP; index += 1) {
      strands.push({
        group,
        // Position inside the whole bundle, and inside the strand's own group.
        phase: ((group * STRANDS_PER_GROUP + index) / (GROUP_COLORS.length * STRANDS_PER_GROUP)) * TAU + group * 0.4,
        radius: 0.45 + 0.55 * ((index * 0.618) % 1),
        subPhase: (index / STRANDS_PER_GROUP) * TAU,
        subRadius: index === 0 ? 0 : 1,
      });
    }
  }
  return strands;
}

function fitCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round(rect.width * ratio));
  const height = Math.max(1, Math.round(rect.height * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return { width: rect.width, height: rect.height, ratio, left: rect.left, top: rect.top };
}

// Draws every strand as two passes so the far side of the twist sits behind the near side.
function drawStrands(ctx, strands, sample, steps, emphasis) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const front of [false, true]) {
    for (const strand of strands) {
      const rgb = GROUP_COLORS[strand.group];
      const lift = emphasis < 0 ? 1 : emphasis === strand.group ? 1.25 : 0.42;
      let open = false;
      let previous = null;
      for (let step = 0; step <= steps; step += 1) {
        const point = sample(strand, step / steps);
        const isFront = point.z >= 0;
        if (isFront === front) {
          if (!open) {
            ctx.beginPath();
            if (previous) ctx.moveTo(previous.x, previous.y); else ctx.moveTo(point.x, point.y);
            open = true;
          }
          ctx.lineTo(point.x, point.y);
        } else if (open) {
          ctx.lineTo(point.x, point.y);
          stroke(ctx, rgb, front, lift, point.w);
          open = false;
        }
        previous = point;
      }
      if (open) stroke(ctx, rgb, front, lift, previous.w);
    }
  }
}

function stroke(ctx, rgb, front, lift, width) {
  if (front) {
    ctx.strokeStyle = rgba(rgb, 0.1 * lift);
    ctx.lineWidth = width * 4.2;
    ctx.stroke();
    ctx.strokeStyle = rgba(rgb, Math.min(1, 0.92 * lift));
    ctx.lineWidth = width;
    ctx.stroke();
  } else {
    ctx.strokeStyle = rgba(rgb, Math.min(1, 0.5 * lift), 0.42);
    ctx.lineWidth = width * 0.92;
    ctx.stroke();
  }
}

function runLoop(canvas, frame) {
  let raf = 0;
  let visible = true;
  let last = performance.now();
  let time = 0;
  const tick = now => {
    raf = 0;
    const delta = Math.min(64, now - last);
    last = now;
    if (!reduceQuery.matches) time += delta / 1000;
    frame(time);
    if (visible && !document.hidden && !reduceQuery.matches) raf = requestAnimationFrame(tick);
  };
  const request = () => {
    if (!raf) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  };
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      if (visible) request();
    }).observe(canvas);
  }
  document.addEventListener('visibilitychange', request);
  window.addEventListener('resize', request);
  reduceQuery.addEventListener?.('change', request);
  request();
  return request;
}

export function initHeroStrands(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const strands = makeStrands();
  const hero = canvas.closest('.hero');
  const labels = [...hero.querySelectorAll('.hero-strands li')];
  const note = hero.querySelector('.hero-note');
  const pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
  let emphasis = -1;
  const pulses = Array.from({ length: 9 }, (_, index) => ({ strand: (index * 5 + 2) % strands.length, at: index / 9, speed: 0.1 + (index % 4) * 0.025 }));

  hero.addEventListener('pointermove', event => {
    const rect = hero.getBoundingClientRect();
    pointer.tx = (event.clientX - rect.left) / rect.width;
    pointer.ty = (event.clientY - rect.top) / rect.height;
  });
  labels.forEach((label, index) => {
    const on = () => { emphasis = index; request(); };
    const off = () => { if (emphasis === index) emphasis = -1; request(); };
    label.addEventListener('pointerenter', on);
    label.addEventListener('pointerleave', off);
    label.addEventListener('focusin', on);
    label.addEventListener('focusout', off);
  });

  const request = runLoop(canvas, time => {
    const view = fitCanvas(canvas);
    const { width, height, ratio } = view;
    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const wide = width >= 960;
    const bundleRadius = wide ? Math.max(18, Math.min(36, height * 0.036)) : 16;
    const strandWidth = Math.max(1.5, bundleRadius * 0.115);
    // The conductor runs along the foot of the hero, captioned by the note under it.
    const noteTop = note.getBoundingClientRect().top - view.top;
    const centerY = noteTop - bundleRadius - (wide ? 22 : 30) + (wide ? (pointer.y - 0.5) * 14 : 0);
    // Where each group ends: beside its label on wide screens, a loose fan otherwise.
    const targets = labels.map((label, index) => {
      if (!wide) return { x: width + 40, y: centerY + (index - 1.5) * 15 };
      const rect = label.getBoundingClientRect();
      return { x: rect.left - view.left - 30, y: rect.top - view.top + rect.height / 2 };
    });
    const farX = Math.max(...targets.map(target => target.x));
    const startX = -40;
    const splitFrom = wide ? width * 0.3 : width * 0.45;
    const twist = (wide ? 3.4 : 2.2) + (pointer.x - 0.5) * 0.7;
    const scrollLoosen = Math.min(1, window.scrollY / Math.max(1, height));
    const turn = time * 0.5;

    const sample = (strand, u) => {
      const target = targets[strand.group];
      const x = mix(startX, target.x, u);
      const spread = smooth((x - splitFrom) / Math.max(1, target.x - splitFrom));
      const along = (x - startX) / Math.max(1, width);
      const angle = strand.phase + along * twist * TAU + turn;
      const bundleY = centerY + Math.sin(angle) * bundleRadius * strand.radius * (1 + scrollLoosen * 1.4);
      const subAngle = strand.subPhase + along * 6 * TAU + turn * 1.6;
      const groupY = target.y + Math.sin(subAngle) * strand.subRadius * strandWidth * 1.9;
      const y = mix(bundleY, groupY, spread);
      const z = mix(Math.cos(angle), Math.cos(subAngle) * (strand.subRadius || 1), spread);
      return { x, y, z, w: strandWidth * mix(1, 0.82, spread) };
    };

    drawStrands(ctx, strands, sample, Math.round(Math.max(90, (farX - startX) / 7)), emphasis);

    // Signals travelling along the strands toward the labels.
    if (!reduceQuery.matches) {
      for (const pulse of pulses) {
        pulse.at = (pulse.at + pulse.speed * 0.016) % 1;
        const strand = strands[pulse.strand];
        const point = sample(strand, pulse.at);
        const rgb = GROUP_COLORS[strand.group];
        const fade = Math.sin(pulse.at * Math.PI);
        const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, strandWidth * 7);
        glow.addColorStop(0, rgba(rgb, 0.85 * fade));
        glow.addColorStop(1, rgba(rgb, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(point.x, point.y, strandWidth * 7, 0, TAU);
        ctx.fill();
        ctx.fillStyle = rgba([255, 255, 255], 0.9 * fade);
        ctx.beginPath();
        ctx.arc(point.x, point.y, strandWidth * 0.75, 0, TAU);
        ctx.fill();
      }
    }

    // End caps: each group lands on a small terminal beside its label.
    if (wide) {
      targets.forEach((target, index) => {
        const rgb = GROUP_COLORS[index];
        const lift = emphasis < 0 || emphasis === index ? 1 : 0.4;
        ctx.fillStyle = rgba(rgb, 0.95 * lift);
        ctx.beginPath();
        ctx.arc(target.x + 6, target.y, strandWidth * 2.1, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(13,10,12,.9)';
        ctx.beginPath();
        ctx.arc(target.x + 6, target.y, strandWidth * 0.9, 0, TAU);
        ctx.fill();
      });
    }
  });
  window.addEventListener('scroll', () => { if (window.scrollY < window.innerHeight) request(); }, { passive: true });
}

export function initFinaleStrands(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const strands = makeStrands();
  const section = canvas.closest('.finale');
  const mark = section.querySelector('.finale-mark');

  runLoop(canvas, time => {
    const view = fitCanvas(canvas);
    const { width, height, ratio } = view;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const markRect = mark.getBoundingClientRect();
    const endX = markRect.left - view.left + markRect.width / 2;
    const endY = markRect.top - view.top + 6;
    const strandWidth = Math.max(1.4, Math.min(3, width / 520));
    const turn = time * 0.45;

    const sample = (strand, u) => {
      // Loose at the top edge, spread across the width by group; twisted together at the mark.
      const order = strand.group * STRANDS_PER_GROUP + strand.subPhase / TAU * STRANDS_PER_GROUP;
      const startXAt = width * (0.06 + 0.88 * (order / (GROUP_COLORS.length * STRANDS_PER_GROUP - 1)));
      const gather = smooth(u * 1.08);
      const angle = strand.phase + u * 2.2 * TAU + turn;
      const y = mix(-20, endY, u);
      const loose = startXAt + Math.sin(strand.subPhase * 3 + u * 5 + turn) * 10;
      const tight = endX + Math.sin(angle) * strandWidth * 5.2 * strand.radius * (1.15 - u * 0.6);
      return { x: mix(loose, tight, gather), y, z: mix(Math.cos(strand.subPhase * 2 + u * 4), Math.cos(angle), gather), w: strandWidth };
    };
    drawStrands(ctx, strands, sample, Math.round(Math.max(60, endY / 5)), -1);
  });
}
