// A moonlit lake drawn entirely in letters. The screen is a wall of the
// sentence, repeated in reading order, and light decides which letters
// show: a low moon made of bright text drifts across a night sky of faint
// letters and twinkling stars. Below the horizon the water mirrors it
// all, upside down and broken by ripples, and the moon lays a glittering
// path of letters across the water toward you. A small boat with a lone
// rower drifts through: a dark shape where it blocks the light, its
// reflection wobbling beneath it and its long shadow cutting through the
// moon's path. Touch the water to send rings out through the reflection;
// move across the sky and the moon follows.
import { createNoise2D } from 'simplex-noise';
import { trackPointer } from './util/pointer';

const HEIGHT = 560;
const HORIZON = 0.48; // fraction of the height
const MOON_S = 100; // seconds for the moon to cross the sky
const MOON_R = 0.075; // fraction of min(width, height)
const BOAT_PX_S = 22; // drift speed
const BOAT_ROW = 0.3; // how far down the water the boat sits, 0..1
const TAP_RIPPLE_S = 4;

const hash = (c, r) => Math.abs(Math.sin(c * 12.9898 + r * 78.233) * 43758.5453) % 1;
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };

// The boat, in units of its half-length, origin where its middle meets the
// water, up negative: a shallow hull, a seated rower, an oar in the water.
function capsule(x, y, ax, ay, bx, by, r) {
  const dx = bx - ax, dy = by - ay;
  const h = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - dx * h, y - ay - dy * h) - r;
}
function inBoat(x, y) {
  if (x < -1.2 || x > 1.3 || y < -0.95 || y > 0.35) return false;
  // Hull: flat gunwale on top, curving in toward the waterline, raised ends.
  if (y <= 0.02 && y >= -0.2 - 0.12 * x * x) {
    const k = (y + 0.2) / 0.22; // 0 at the gunwale, 1 at the waterline
    if (Math.abs(x) < 1 - 0.3 * k * k) return true;
  }
  if (capsule(x, y, 0.05, -0.2, 0.02, -0.55, 0.09) < 0) return true; // body
  if (Math.hypot(x - 0.04, y + 0.68) < 0.1) return true; // head
  if (capsule(x, y, 0.05, -0.42, 0.75, 0.28, 0.025) < 0) return true; // oar
  return false;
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

  const stream = `${(text || '...').trim().replace(/\s+/g, ' ') || '...'} `;
  const L = stream.length;
  const ink = getComputedStyle(el).color || '#fff';
  const noise = createNoise2D();

  let w = 1;
  function resize() {
    // Full bleed, edge to edge of the screen.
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

  const pointer = trackPointer(el);
  const taps = []; // ripples on the water: { x, y, age }
  let moonOffset = 0; // how far the pointer has pulled the moon, px
  const start = performance.now();
  let lastTick = null;
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    const t = Math.max(0, (now - start) / 1000);
    const dt = lastTick === null ? 0 : Math.min(0.05, (now - lastTick) / 1000);
    lastTick = now;
    const p = pointer.sample();

    const fontSize = Math.max(9, Math.min(13, w / 72));
    const cellW = fontSize * 0.62;
    const cellH = fontSize * 1.15;
    const cols = Math.floor(w / cellW);
    const rows = Math.ceil(HEIGHT / cellH);
    const xPad = (w - cols * cellW) / 2;
    const hRow = Math.round(rows * HORIZON);
    const horizonY = hRow * cellH;
    const waterH = HEIGHT - horizonY;

    // The moon rises on the left, arcs low across, and sets on the right.
    const phase = (t / MOON_S + 0.3) % 1;
    const R = Math.min(w, HEIGHT) * MOON_R;
    const pointerInSky = p.presence > 0.01 && p.y < horizonY;
    const pull = pointerInSky ? (p.x - (w * (0.1 + 0.8 * phase))) : 0;
    moonOffset += (pull - moonOffset) * (1 - Math.exp(-dt * 1.5));
    const mx = w * (0.1 + 0.8 * phase) + moonOffset;
    const altitude = Math.sin(Math.PI * phase); // 0 at the horizon, 1 at the top of its arc
    const my = horizonY - R * 1.4 - (horizonY * 0.55) * altitude;

    const tap = pointer.takeTap();
    if (tap && tap.y > horizonY) taps.push({ x: tap.x, y: tap.y, age: 0 });
    for (let i = taps.length - 1; i >= 0; i--) {
      taps[i].age += dt;
      if (taps[i].age > TAP_RIPPLE_S) taps.splice(i, 1);
    }

    // The boat drifts slowly across, rocking a little.
    const half = Math.max(36, Math.min(80, w * 0.06));
    const span = w + half * 4;
    const bx = ((t * BOAT_PX_S + w * 0.15) % span) - half * 2;
    const by = horizonY + waterH * BOAT_ROW + Math.sin(t * 1.2) * 1.5;
    const rock = Math.sin(t * 0.9) * 0.05;
    const boatAt = (x, y) => {
      const lx = (x - bx) / half;
      const ly = (y - by) / half;
      return inBoat(lx * Math.cos(rock) + ly * Math.sin(rock), -lx * Math.sin(rock) + ly * Math.cos(rock));
    };

    // Light in the sky at a point: the moon (mottled, softer at its rim),
    // its halo, faint stars, and the dark.
    function sky(x, y) {
      const d = Math.hypot(x - mx, y - my) / R;
      let b;
      if (d < 1) {
        const maria = Math.max(0, noise(x * 0.025 + 3, y * 0.025)) * 0.3;
        b = 0.95 - maria - 0.25 * d ** 4;
      } else {
        b = 0.4 * Math.exp(-(d - 1) * 1.8) + 0.07 * Math.exp(-(d - 1) * 0.25);
      }
      const c = Math.floor(x / cellW);
      const r = Math.floor(y / cellH);
      const h = hash(c, r);
      if (h > 0.985) b = Math.max(b, 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(t * (0.8 + h * 3) + h * 50)));
      return Math.max(b, 0.035);
    }

    ctx.clearRect(0, 0, w, HEIGHT);
    ctx.fillStyle = ink;
    ctx.font = `500 ${fontSize}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Sky, with the boat dark against it where it reaches above the horizon.
    for (let r = 0; r < hRow; r++) {
      const y = (r + 0.5) * cellH;
      for (let c = 0; c < cols; c++) {
        const x = xPad + (c + 0.5) * cellW;
        const b = sky(x, y);
        if (b < 0.04) continue;
        const ch = stream[(r * cols + c) % L];
        if (ch === ' ') continue;
        ctx.globalAlpha = b;
        ctx.fillText(ch, x, y);
      }
    }

    // Water: drawn upside down (it's a reflection), so each letter is the
    // mirror of the one above the horizon.
    ctx.save();
    ctx.translate(0, horizonY * 2);
    ctx.scale(1, -1);
    const gladeLight = 0.55 + 0.45 * (1 - altitude); // a low moon lays a brighter path
    for (let r = hRow; r < rows; r++) {
      const y = (r + 0.5) * cellH;
      const depth = (y - horizonY) / waterH; // 0 at the horizon, 1 at the bottom
      const mirrorRow = 2 * hRow - 1 - r;
      for (let c = 0; c < cols; c++) {
        const x = xPad + (c + 0.5) * cellW;
        // Ripples: the reflection shifts sideways more the nearer it is.
        let dx = noise(x * 0.008, y * 0.05 - t * 0.5) * (2 + depth * 22);
        for (const tp of taps) {
          const dist = Math.hypot(x - tp.x, (y - tp.y) * 2.2); // rings flattened by perspective
          const front = tp.age * 120;
          const k = Math.exp(-((dist - front) ** 2) / 900) * (1 - tp.age / TAP_RIPPLE_S);
          dx += Math.sin(dist * 0.12) * 14 * k;
        }
        const xs = x + dx;
        const ys = 2 * horizonY - y;
        let b = sky(xs, ys) * 0.7;
        // The moon's path: light caught by wave facets, in flickering dashes,
        // widening as it comes toward you.
        const gx = (xs - mx) / (R * (1.8 + depth * 7)); // wide, spreading toward you
        const facets = smooth((noise(x * 0.03, y * 0.22 - t * 1.1) + 0.15) / 0.45);
        b = Math.max(b, Math.exp(-gx * gx) * facets * gladeLight * (1 - 0.35 * depth));
        // The boat on the water: its hull and rower block the light...
        if (y < by + half * 0.1 && boatAt(x, y)) b = 0;
        // (moonlight catching the top edges of the boat and the rower)
        else if (y < by && boatAt(x, y + cellH)) b = Math.max(b, 0.55);
        // ...its reflection hangs below it, wobbling with the water...
        else if (y > by && boatAt(xs, 2 * by - y)) b *= 0.08;
        // ...and its long shadow stretches toward you through the moonlight.
        else if (y > by && boatAt(bx + (xs - bx) * 0.9, by - (y - by) / 3.2)) b *= 0.3;
        b = Math.max(b, 0.03 + 0.03 * (1 - depth));
        if (b < 0.04) continue;
        const ch = stream[(((mirrorRow * cols + c) % L) + L) % L];
        if (ch === ' ') continue;
        ctx.globalAlpha = b;
        ctx.fillText(ch, x, 2 * horizonY - y);
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    raf = requestAnimationFrame(tick);
  }

  return () => {
    cancelAnimationFrame(raf);
    pointer.dispose();
    window.removeEventListener('resize', resize);
    el.textContent = '';
  };
}
