// A face in the dark, found only by a wandering spotlight. The screen is a
// wall of the sentence, repeated in reading order, and the letters show
// only where light falls: a soft pool of light drifts slowly over a face
// you never see whole, and a low raking light slides around it, so what
// appears are angles — the ridge of a brow, the bridge of a nose, a
// cheekbone, the edge of a lip, the turn of a jaw — lit in white words and
// gone again. The light is the text. Moving the cursor or a finger guides
// the spotlight.
import { createNoise2D } from 'simplex-noise';
import { trackPointer } from './util/pointer';

const HEIGHT = 640;
const FACE_H = 0.88; // face height, as a fraction of the canvas height
const SPOT_R = 0.85; // spotlight radius, in face half-widths (soft edge reaches further)
const LIGHT_TURN_S = 46; // seconds for the raking light to go once around
const REVEAL_S = 6; // the light comes up slowly at first
const CONTRAST = 1.25; // > 1 favours the surfaces turned to the light
const WRAP = 0.3; // light wrapping round the curves, so it spreads softly

const g = (x, s) => Math.exp(-(x / s) * (x / s));

// Height of the face's surface at (u, v): u across (−1..1, half-widths),
// v down (−1..1, half-heights), height in half-widths. NaN outside the face.
function faceHeight(u, v) {
  const e = 1 - (u / 0.8) ** 2 - v ** 2;
  if (e <= 0) return NaN;
  const au = Math.abs(u);
  let h = Math.sqrt(e) * 0.62;
  h += 0.07 * g(v + 0.3, 0.07) * g(u, 0.5); // brow ridge
  h -= 0.1 * g(au - 0.3, 0.14) * g(v + 0.12, 0.09); // eye sockets
  h += 0.035 * g(au - 0.3, 0.08) * g(v + 0.12, 0.05); // eyelids
  const t = Math.max(0, Math.min(1, (v + 0.25) / 0.55));
  let nose = 0.17 * t * g(u, 0.05 + 0.08 * t); // bridge, widening to the tip
  if (v > 0.3) nose *= g(v - 0.3, 0.05);
  h += nose;
  h += 0.04 * g(au - 0.1, 0.05) * g(v - 0.3, 0.045); // nostril wings
  h += 0.08 * g(au - 0.42, 0.15) * g(v - 0.04, 0.12); // cheekbones
  h -= 0.05 * g(au - 0.43, 0.12) * g(v - 0.4, 0.13); // hollows under them
  h += 0.05 * g(u, 0.2) * g(v - 0.52, 0.035); // upper lip
  h += 0.055 * g(u, 0.17) * g(v - 0.62, 0.045); // lower lip
  h -= 0.03 * g(u, 0.22) * g(v - 0.57, 0.015); // the line between them
  h += 0.065 * g(u, 0.18) * g(v - 0.86, 0.08); // chin
  return h;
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

  // The grid and, for every cell on the face, its surface normal: worked
  // out once per size, since the face itself never moves.
  let w = 1;
  let grid = null;
  function build() {
    const rect = el.getBoundingClientRect();
    w = Math.max(1, document.documentElement.clientWidth || rect.width);
    canvas.style.width = `${w}px`;
    canvas.style.marginLeft = `${-rect.left}px`;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const fontSize = Math.max(8, Math.min(12, w / 80));
    const cellW = fontSize * 0.62;
    const cellH = fontSize * 1.1;
    const cols = Math.floor(w / cellW);
    const rows = Math.floor(HEIGHT / cellH);
    const halfH = (HEIGHT * FACE_H) / 2;
    const halfW = Math.min(halfH * 0.78, w * 0.46);
    const cx = w / 2;
    const cy = HEIGHT / 2;
    const cells = [];
    const eps = 0.01;
    for (let r = 0; r < rows; r++) {
      const y = (r + 0.5) * cellH;
      for (let c = 0; c < cols; c++) {
        const x = (w - cols * cellW) / 2 + (c + 0.5) * cellW;
        const u = (x - cx) / halfW;
        const v = (y - cy) / halfH;
        const h = faceHeight(u, v);
        if (Number.isNaN(h)) continue;
        const hu = (faceHeight(u + eps, v) - faceHeight(u - eps, v)) / (2 * eps);
        const hv = (faceHeight(u, v + eps) - faceHeight(u, v - eps)) / (2 * eps);
        if (Number.isNaN(hu) || Number.isNaN(hv)) continue;
        // Slopes in screen terms (height and u are in half-widths, v in half-heights).
        const dx = hu;
        const dy = hv * (halfW / halfH);
        const len = Math.hypot(dx, dy, 1);
        const ch = stream[(r * cols + c) % L];
        if (ch === ' ') continue;
        cells.push({ x, y, u, v, nx: -dx / len, ny: -dy / len, nz: 1 / len, ch });
      }
    }
    grid = { fontSize, cells, halfW, halfH, cx, cy };
  }
  build();
  window.addEventListener('resize', build);

  const pointer = trackPointer(el);
  let spotX = 0; // spotlight centre, in face units
  let spotY = -0.2;
  const start = performance.now();
  let lastTick = null;
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    const t = Math.max(0, (now - start) / 1000);
    const dt = lastTick === null ? 0 : Math.min(0.05, (now - lastTick) / 1000);
    lastTick = now;
    const p = pointer.sample();
    const { fontSize, cells, halfW, halfH, cx, cy } = grid;

    // The spotlight wanders slowly over the face; the pointer guides it.
    let wantX = noise(t * 0.045, 1) * 0.75;
    let wantY = noise(t * 0.04, 2) * 0.8;
    if (p.presence > 0.01) {
      wantX += ((p.x - (canvas.getBoundingClientRect().left - el.getBoundingClientRect().left) - cx) / halfW - wantX) * p.presence;
      wantY += ((p.y - cy) / halfH - wantY) * p.presence;
    }
    const ease = 1 - Math.exp(-dt * 0.8);
    spotX += (wantX - spotX) * ease;
    spotY += (wantY - spotY) * ease;
    const spotR = SPOT_R * (0.85 + 0.25 * noise(t * 0.07, 3));

    // The raking light: low, sliding around the face, rising and dipping.
    const az = (t / LIGHT_TURN_S) * Math.PI * 2 + noise(t * 0.03, 4) * 1.2;
    const el0 = 0.28 + 0.22 * (0.5 + 0.5 * noise(t * 0.05, 5));
    const lx = Math.cos(el0) * Math.cos(az);
    const ly = Math.cos(el0) * Math.sin(az);
    const lz = Math.sin(el0);
    const reveal = Math.min(1, t / REVEAL_S);

    ctx.clearRect(0, 0, w, HEIGHT);
    ctx.fillStyle = ink;
    ctx.font = `500 ${fontSize}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const aspect = halfH / halfW;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const dx = c.u - spotX;
      const dy = (c.v - spotY) * aspect;
      const d = Math.hypot(dx, dy) / spotR;
      if (d >= 1.6) continue;
      const pool = Math.exp(-d * d * 1.8); // soft, spreading falloff
      const lit = (c.nx * lx + c.ny * ly + c.nz * lz + WRAP) / (1 + WRAP);
      if (lit <= 0) continue;
      const b = Math.min(1, lit ** CONTRAST * 1.25) * pool * reveal;
      if (b < 0.05) continue;
      ctx.globalAlpha = b;
      ctx.fillText(c.ch, c.x, c.y);
    }
    ctx.globalAlpha = 1;

    raf = requestAnimationFrame(tick);
  }

  return () => {
    cancelAnimationFrame(raf);
    pointer.dispose();
    window.removeEventListener('resize', build);
    el.textContent = '';
  };
}
