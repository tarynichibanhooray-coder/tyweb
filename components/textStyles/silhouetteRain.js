// A tree out in the rain. The letters of the sentence fall as raindrops:
// fast thin streaks at different depths (near ones bigger, quicker and
// brighter), slanted by a wind that shifts. Drops that hit the tree splash
// off its crown, so the tree shows as the dry dark shape the rain can't
// get through, its crown leaning a little with the wind. Drops that reach
// the ground splash and spread rings over the puddles.
import { createNoise2D } from 'simplex-noise';
import { HEIGHT } from './silhouetteFlow';

const DROPS_PER_PX = 0.4; // drops alive per px of width
const TRAIL = 4; // letters per streak
const GRAVITY = 900; // px/s², for splash spray
const GROUND_TOP = HEIGHT - 70; // puddles: far edge
const GROUND_BOTTOM = HEIGHT - 6; // near edge
const RIPPLE_S = 0.9;
const RIPPLE_LETTERS = 9;
const SPRAY_S = 0.45;
const WIND_MAX = 0.22; // sideways speed as a fraction of fall speed
// The rain eases off to a slow drizzle and picks back up to a downpour,
// over tens of seconds: fall speed and the number of drops both follow.
const PACE_MIN = 0.4;
const PACE_MAX = 1.2;
const PACE_HZ = 0.035;
// Every so often the sentence falls readably: one to three words at a
// time, letters side by side, each group just after the one before, a
// little slower than the rest of the rain, then splashing down as usual.
const SHEET_EVERY_S = 15;
const SHEET_FIRST_S = 4;
const SHEET_Z = 0.85; // near, so it's large and bright
const SHEET_VY = 320; // px/s
const SHEET_GAP_S = 0.9; // between one group of words and the next

// The tree, in units of its height, base at (0, 0), up is negative y.
// Trunk and branches are tapered capsules; the crown is a cluster of
// overlapping clumps blended together, with a ragged leafy edge.
const TRUNK = [
  [0, 0, 0.012, -0.26, 0.05, 0.04],
  [0.012, -0.26, 0.02, -0.5, 0.04, 0.03],
  [0, -0.01, -0.09, 0.012, 0.03, 0.012], // root flare
  [0, -0.01, 0.09, 0.015, 0.03, 0.012],
  [0.015, -0.36, -0.22, -0.58, 0.022, 0.01], // branches
  [0.018, -0.4, 0.26, -0.6, 0.022, 0.01],
  [0.02, -0.46, 0.04, -0.76, 0.022, 0.012],
  [-0.08, -0.47, -0.3, -0.52, 0.012, 0.006],
  [0.1, -0.5, 0.33, -0.55, 0.012, 0.006],
];
const CROWN = [
  [0, -0.8, 0.2],
  [-0.2, -0.7, 0.16],
  [0.22, -0.72, 0.16],
  [-0.11, -0.92, 0.15],
  [0.13, -0.93, 0.14],
  [-0.34, -0.62, 0.1],
  [0.37, -0.64, 0.1],
  [0.02, -0.66, 0.15],
];
const LEAF_EDGE = 0.012; // how ragged the crown's edge is (small: a clear outline)
const SWAY = 0.6; // how far the crown leans with the wind

function smin(a, b, k) {
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
  return b + (a - b) * h - k * h * (1 - h);
}
// Distance from a point to a capsule whose radius tapers from ra to rb.
function taper(x, y, ax, ay, bx, by, ra, rb) {
  const dx = bx - ax, dy = by - ay;
  const h = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - dx * h, y - ay - dy * h) - (ra + (rb - ra) * h);
}
// Signed distance to the tree (negative inside), with the crown bent over
// by the wind more the higher up it is.
function tree(x, y, lean, noise) {
  if (x < -0.6 || x > 0.6 || y < -1.15 || y > 0.08) return 1;
  const bx = x - lean * y * y; // bend: nothing at the base, most at the top
  let d = 1;
  for (const [ax, ay, cx, cy, ra, rb] of TRUNK) d = Math.min(d, taper(bx, y, ax, ay, cx, cy, ra, rb));
  let crown = 1;
  for (const [cx, cy, r] of CROWN) crown = smin(crown, Math.hypot(bx - cx, y - cy) - r, 0.06);
  if (crown < LEAF_EDGE * 2) crown += noise(bx * 14, y * 14) * LEAF_EDGE;
  return Math.min(d, crown);
}

export function mount(el, text) {
  el.textContent = '';
  el.style.position = 'relative';
  el.style.width = '100%';
  el.style.minHeight = `${HEIGHT}px`;

  const canvas = document.createElement('canvas');
  canvas.style.height = `${HEIGHT}px`;
  canvas.style.display = 'block';
  el.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  const stream = [...((text || '...').trim() || '...')].filter((c) => c !== ' ');
  const L = stream.length;
  let nextChar = 0; // the sentence runs through the rain in order
  const ink = getComputedStyle(el).color || '#fff';
  const noise = createNoise2D();

  let w = 1;
  function resize() {
    // Full bleed: the rain reaches both edges of the screen, past the
    // page's side padding.
    const rect = el.getBoundingClientRect();
    w = Math.max(1, document.documentElement.clientWidth || rect.width);
    canvas.style.width = `${w}px`;
    canvas.style.marginLeft = `${-rect.left}px`;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  const drops = [];
  const sheet = []; // drops of the readable sheet, while it falls
  let nextSheet = SHEET_FIRST_S;
  const sheetQueue = []; // groups of words waiting to fall: { line, at }
  const sprays = []; // splash droplets thrown up on impact
  const ripples = []; // rings spreading on the puddles

  function newDrop(scatter) {
    const z = 0.35 + Math.random() * 0.65; // depth: 0.35 far .. 1 near
    const chars = [];
    for (let i = 0; i < TRAIL; i++) chars.push(stream[(nextChar + i) % L]);
    nextChar = (nextChar + 1) % L;
    return {
      x: Math.random() * w * 1.2 - w * 0.1,
      y: scatter ? Math.random() * HEIGHT : -20 - Math.random() * 120,
      z,
      vy: 520 + 760 * z + Math.random() * 80,
      size: 7 + 9 * z,
      chars,
      // Where it would meet the ground; far drops land higher up.
      ground: GROUND_TOP + (GROUND_BOTTOM - GROUND_TOP) * z + (Math.random() - 0.5) * 10,
    };
  }

  // The sentence in reading order, broken into groups of one to three
  // words; each group falls as a short line of its own, one after another.
  function queueSheet(now) {
    const words = ((text || '...').trim() || '...').split(/\s+/);
    const size = 7 + 9 * SHEET_Z;
    const charW = size * 0.62;
    const perLine = Math.max(8, Math.floor((w * 0.9) / charW));
    let i = 0;
    let at = now;
    while (i < words.length) {
      const n = 1 + Math.floor(Math.random() * 3);
      let line = words[i];
      let used = 1;
      while (used < n && i + used < words.length && line.length + 1 + words[i + used].length <= perLine) {
        line += ` ${words[i + used]}`;
        used += 1;
      }
      sheetQueue.push({ line, at });
      i += used;
      at += SHEET_GAP_S;
    }
    return at;
  }

  function dropLine(line) {
    const size = 7 + 9 * SHEET_Z;
    const charW = size * 0.62;
    const ground = GROUND_TOP + (GROUND_BOTTOM - GROUND_TOP) * SHEET_Z;
    const half = (line.length * charW) / 2;
    // Somewhere across the middle of the screen, never off an edge.
    const cx = Math.max(half + 8, Math.min(w - half - 8, w / 2 + (Math.random() - 0.5) * w * 0.4));
    const x0 = cx - half + charW / 2;
    [...line].forEach((ch, ci) => {
      if (ch === ' ') return;
      sheet.push({
        x: x0 + ci * charW,
        y: -size * 3,
        z: SHEET_Z,
        vy: SHEET_VY,
        size,
        chars: [ch, ch], // a short streak, so it stays readable
        ground,
      });
    });
  }

  function splash(x, y, z, ch, onGround) {
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      sprays.push({
        x, y, ch,
        vx: (Math.random() - 0.5) * 220 * z,
        vy: -(80 + Math.random() * 160) * z,
        size: 4 + 5 * z,
        age: 0,
      });
    }
    if (onGround) ripples.push({ x, y, z, age: 0, ch, spin: Math.random() * Math.PI * 2 });
  }

  let lastTick = null;
  const start = performance.now();
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    const tRaw = Math.max(0, (now - start) / 1000);
    const dt = lastTick === null ? 0 : Math.min(0.05, (now - lastTick) / 1000);
    lastTick = now;

    // Gusts: the slant drifts slowly, with a little flutter.
    const wind = WIND_MAX * (noise(tRaw * 0.08, 7) * 0.8 + noise(tRaw * 0.6, 9) * 0.2);
    // The tree: standing in the puddles, as tall as fits.
    const treeH = Math.min(HEIGHT * 0.6, w * 0.7);
    const baseX = w * 0.5;
    const baseY = GROUND_TOP + (GROUND_BOTTOM - GROUND_TOP) * 0.6;
    const lean = wind * SWAY;
    const inTree = (x, y) => tree((x - baseX) / treeH, (y - baseY) / treeH, lean, noise) < 0;
    // How hard it's raining right now, 0 (drizzle) .. 1 (downpour).
    const heavy = Math.max(0, Math.min(1, 0.5 + 0.75 * noise(tRaw * PACE_HZ, 21)));
    const pace = PACE_MIN + (PACE_MAX - PACE_MIN) * heavy;
    const target = Math.round(w * DROPS_PER_PX * (0.35 + 0.65 * heavy));
    // The first fill is spread over the whole height so it starts mid-storm.
    const firstFill = drops.length === 0;
    while (drops.length < target) drops.push(newDrop(firstFill));

    if (tRaw >= nextSheet) {
      const done = queueSheet(tRaw);
      nextSheet = done + SHEET_EVERY_S;
    }
    while (sheetQueue.length && sheetQueue[0].at <= tRaw) dropLine(sheetQueue.shift().line);

    ctx.clearRect(0, 0, w, HEIGHT);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const slant = Math.atan(wind);

    // Moves one drop and draws it; returns true once it has landed.
    function fall(d) {
      const step = d.vy * pace * dt;
      d.y += step;
      d.x += step * wind;
      // Struck the tree or reached the ground.
      const onTree = inTree(d.x, d.y);
      if (onTree || d.y >= d.ground) {
        splash(d.x, onTree ? d.y : d.ground, d.z, d.chars[0], !onTree);
        return true;
      }
      // A streak: the leading letter brightest, the trail fading above it.
      const gap = d.size * 1.05;
      for (let k = 0; k < d.chars.length; k++) {
        const ty = d.y - k * gap;
        const tx = d.x - k * gap * wind;
        if (ty < -d.size) break;
        // None shows over the tree.
        if (inTree(tx, ty)) continue;
        ctx.globalAlpha = (0.25 + 0.75 * d.z) * (1 - k / d.chars.length);
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(-slant);
        ctx.scale(0.85, 1.25); // stretched by the speed
        ctx.font = `500 ${d.size}px ui-monospace, Menlo, monospace`;
        ctx.fillText(d.chars[k], 0, 0);
        ctx.restore();
      }
      return false;
    }
    for (let i = drops.length - 1; i >= 0; i--) {
      if (!fall(drops[i])) continue;
      // As the rain eases, landed drops aren't replaced, so it thins out
      // naturally rather than drops vanishing mid-air.
      if (drops.length > target) drops.splice(i, 1);
      else drops[i] = newDrop(false);
    }
    for (let i = sheet.length - 1; i >= 0; i--) {
      if (fall(sheet[i])) sheet.splice(i, 1);
    }

    // Spray: letters flicked up off the impact, falling back.
    for (let i = sprays.length - 1; i >= 0; i--) {
      const s = sprays[i];
      s.age += dt;
      if (s.age > SPRAY_S) { sprays.splice(i, 1); continue; }
      s.vy += GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      ctx.globalAlpha = 0.8 * (1 - s.age / SPRAY_S);
      ctx.font = `500 ${s.size}px ui-monospace, Menlo, monospace`;
      ctx.fillText(s.ch, s.x, s.y);
    }

    // Ripples: a ring of letters spreading flat over the puddle, wide and
    // shallow because we see the ground at an angle, fading as it grows.
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.age += dt;
      const k = r.age / RIPPLE_S;
      if (k >= 1) { ripples.splice(i, 1); continue; }
      const rx = (6 + 34 * r.z) * Math.sqrt(k);
      const ry = rx * 0.28;
      ctx.globalAlpha = (0.2 + 0.6 * r.z) * (1 - k) * (1 - k);
      ctx.font = `500 ${4 + 5 * r.z}px ui-monospace, Menlo, monospace`;
      for (let j = 0; j < RIPPLE_LETTERS; j++) {
        const a = r.spin + (j / RIPPLE_LETTERS) * Math.PI * 2;
        ctx.fillText(r.ch, r.x + Math.cos(a) * rx, r.y + Math.sin(a) * ry);
      }
    }
    ctx.globalAlpha = 1;

    raf = requestAnimationFrame(tick);
  }

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    el.textContent = '';
  };
}
