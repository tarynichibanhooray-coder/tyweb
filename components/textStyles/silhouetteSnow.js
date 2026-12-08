// The singing woman from silhouette-flow, in the snow. The letters of the
// sentence come down as snowflakes: slow, each swaying and tumbling on its
// own, nearer ones bigger and quicker. Flakes that land on her head and
// shoulders settle there, and on the ground they pile into drifts that
// build up unevenly. Settled snow slowly melts away so it never buries
// her. Her breath blows the flakes it passes through off to the side.
import { createNoise2D } from 'simplex-noise';
import { trackPointer } from './util/pointer';
import { voicePose, figure, polygon, HEIGHT, FIG_PX, FIG_TOP_PX, ORIGIN_X } from './silhouetteFlow';

const FLAKES_PER_PX = 0.14; // flakes in the air per px of width
const GROUND = HEIGHT - 4;
const DRIFT_COL_PX = 6; // width of one column of the ground drift
const DRIFT_MAX_PX = 60;
const MELT_PX_PER_S = 0.9; // drifts sink this fast
const SETTLED_LIFE_S = 14; // a flake resting on her, before it melts
const MAX_SETTLED = 600;
const BREATH_PUSH = 260; // px/s² sideways while inside her breath

export function mount(el, text) {
  el.textContent = '';
  el.style.position = 'relative';
  el.style.width = '100%';
  el.style.minHeight = `${HEIGHT}px`;

  const canvas = document.createElement('canvas');
  canvas.style.width = '100%';
  canvas.style.height = `${HEIGHT}px`;
  canvas.style.display = 'block';
  el.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  const stream = [...((text || '...').trim() || '...')].filter((c) => c !== ' ');
  const L = stream.length;
  let nextChar = 0; // the sentence comes down in order
  const ink = getComputedStyle(el).color || '#fff';
  const noise = createNoise2D();

  let w = 1;
  let drift = []; // ground snow height per column, px
  function resize() {
    const rect = el.getBoundingClientRect();
    w = Math.max(1, rect.width);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cols = Math.ceil(w / DRIFT_COL_PX) + 1;
    drift = Array.from({ length: cols }, (_, i) => drift[i] || 0);
  }
  resize();
  window.addEventListener('resize', resize);

  const flakes = [];
  const settled = []; // flakes resting on her or on the drift

  function newFlake(scatter) {
    const z = 0.3 + Math.random() * 0.7; // depth: far .. near
    const ch = stream[nextChar];
    nextChar = (nextChar + 1) % L;
    return {
      ch,
      x: Math.random() * w * 1.1 - w * 0.05,
      y: scatter ? Math.random() * HEIGHT : -10 - Math.random() * 60,
      z,
      vy: 22 + 58 * z + Math.random() * 10,
      vx: 0,
      size: 7 + 11 * z,
      sway: 8 + Math.random() * 22, // px either side
      swayHz: 0.15 + Math.random() * 0.35,
      phase: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 1.6, // rad/s
      t: 0,
    };
  }

  function settle(f, x, y, onHer) {
    settled.push({ ch: f.ch, x, y, size: f.size, rot: f.rot, z: f.z, age: 0, onHer });
    if (settled.length > MAX_SETTLED) settled.shift();
  }

  const pointer = trackPointer(el);
  const hit = { inside: false, hair: 0 };
  let voice = 0;
  let lastTick = null;
  const start = performance.now();
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    const tRaw = Math.max(0, (now - start) / 1000);
    const dt = lastTick === null ? 0 : Math.min(0.05, (now - lastTick) / 1000);
    lastTick = now;
    pointer.sample();

    voice *= Math.exp(-dt * 0.8);
    const pose = voicePose(tRaw, noise, voice, (w * (1 - ORIGIN_X)) / FIG_PX);
    const tap = pointer.takeTap();
    if (tap && polygon((tap.x - w * ORIGIN_X) / FIG_PX, (tap.y - FIG_TOP_PX) / FIG_PX, pose.xs, pose.ys) < 0.02) {
      voice = 1;
    }
    const toFig = (x, y) => [(x - w * ORIGIN_X) / FIG_PX, (y - FIG_TOP_PX) / FIG_PX];

    // A light breeze that wanders.
    const breeze = 14 * noise(tRaw * 0.05, 3);
    const target = Math.round(w * FLAKES_PER_PX);
    const firstFill = flakes.length === 0;
    while (flakes.length < target) flakes.push(newFlake(firstFill));
    if (flakes.length > target) flakes.length = target;

    ctx.clearRect(0, 0, w, HEIGHT);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Ground drift melts slowly; draw it as packed letters, column by column.
    for (let c = 0; c < drift.length; c++) drift[c] = Math.max(0, drift[c] - MELT_PX_PER_S * dt);

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.t += dt;
      f.rot += f.spin * dt;
      f.vx *= Math.exp(-dt * 1.5);
      const swayV = Math.cos(f.t * f.swayHz * Math.PI * 2 + f.phase) * f.sway * f.swayHz * Math.PI * 2;
      const x = f.x + (swayV + breeze * f.z + f.vx) * dt;
      const y = f.y + f.vy * dt;
      const [fx, fy] = toFig(x, y);
      const d = figure(fx, fy, pose, hit);
      if (hit.inside) {
        // Landed on her: it rests where it touched.
        settle(f, f.x, f.y, true);
        flakes[i] = newFlake(false);
        continue;
      }
      if (d < 0) f.vx += BREATH_PUSH * dt; // caught in her breath
      const col = Math.max(0, Math.min(drift.length - 1, Math.round(x / DRIFT_COL_PX)));
      const top = GROUND - drift[col];
      if (y >= top) {
        settle(f, x, top, false);
        // Build the drift up, spreading a little into the neighbours.
        const add = f.size * 0.35;
        drift[col] = Math.min(DRIFT_MAX_PX, drift[col] + add);
        if (col > 0) drift[col - 1] = Math.min(DRIFT_MAX_PX, drift[col - 1] + add * 0.4);
        if (col < drift.length - 1) drift[col + 1] = Math.min(DRIFT_MAX_PX, drift[col + 1] + add * 0.4);
        flakes[i] = newFlake(false);
        continue;
      }
      f.x = x;
      f.y = y;
      if (d < 0) continue; // inside her breath: blown, and not drawn over it
      ctx.globalAlpha = 0.3 + 0.7 * f.z;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);
      ctx.font = `500 ${f.size}px ui-monospace, Menlo, monospace`;
      ctx.fillText(f.ch, 0, 0);
      ctx.restore();
    }

    // Settled snow: on her it melts away after a while; on the ground it
    // sinks with the drift and goes when the drift has melted under it.
    for (let i = settled.length - 1; i >= 0; i--) {
      const s = settled[i];
      s.age += dt;
      let alpha;
      if (s.onHer) {
        const k = s.age / SETTLED_LIFE_S;
        if (k >= 1) { settled.splice(i, 1); continue; }
        alpha = 1 - k * k;
      } else {
        const col = Math.max(0, Math.min(drift.length - 1, Math.round(s.x / DRIFT_COL_PX)));
        const surface = GROUND - drift[col];
        if (s.y < surface - s.size) { settled.splice(i, 1); continue; } // melted out from under
        alpha = 1;
      }
      ctx.globalAlpha = (0.4 + 0.6 * s.z) * alpha;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.font = `500 ${s.size}px ui-monospace, Menlo, monospace`;
      ctx.fillText(s.ch, 0, 0);
      ctx.restore();
    }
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
