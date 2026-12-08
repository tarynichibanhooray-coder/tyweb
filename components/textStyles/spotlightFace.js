// A face in the dark, found by a wandering spotlight. The screen is a wall
// of the sentence, repeated in reading order, and the letters show only
// where light falls on the face in the photo (public/rando-face.jpg): the
// brighter the photo, the whiter the words. A soft pool of light drifts
// over it, so the face is never seen whole: it rests small on one place —
// an eye, the nose, the lips, the chin, a cheek, the brow, a shoulder —
// opens a little, then glides slowly on to another.
// Moving the cursor or a finger guides the pool of light.
import { createNoise2D } from 'simplex-noise';
import { trackPointer } from './util/pointer';

const HEIGHT = 640;
const PHOTO = '/rando-face.jpg';
// The light travels: it rests small on one place, opens out a little,
// then glides slowly on to another, and so on — never wide enough to show
// the whole face. Sizes are fractions of the photo's height.
const STOP_S = 13; // from arriving at one place to arriving at the next (slow)
const LINGER = 0.4; // share of that spent resting before it moves on
const SPOT_SMALL = 0.08;
const SPOT_OPEN = 0.19; // the most it ever opens
// Places the light visits (offsets from the photo's centre, in photo
// heights). Mostly the forehead and brow, light from above — nothing
// below the lips.
const PLACES = [
  [-0.06, -0.2], [0.04, -0.19], [-0.12, -0.17], [-0.02, -0.2], // forehead
  [-0.145, -0.1], [0.075, -0.1], // eyes
  [0.11, -0.02], [-0.065, 0.1], // cheek, lips
];
const GAMMA = 1.25; // > 1 deepens the shadows
const HAIRLINE = -0.25; // above this (offset from the photo's centre, in photo heights) the hair stays dim
const HAIR_DIM = 0.2;
const NOSE = [[-0.087, -0.05], [-0.05, 0.0], [-0.02, 0.045]]; // bridge to tip (offsets from the photo's centre, in photo heights)
const NOSE_DIM = 0.2;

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

  const photo = new Image();
  photo.src = PHOTO;

  // The grid, with how bright the photo is under each letter: worked out
  // once per size (and once the photo has loaded).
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
    if (!photo.complete || !photo.naturalWidth) { grid = null; return; }

    const fontSize = Math.max(6, Math.min(9, w / 120));
    const cellW = fontSize * 0.62;
    const cellH = fontSize * 1.05;
    const cols = Math.floor(w / cellW);
    const rows = Math.floor(HEIGHT / cellH);
    const xPad = (w - cols * cellW) / 2;

    // The photo fitted to the height (or the width, on a narrow screen),
    // centred, sampled at one pixel per letter.
    const scale = Math.min(HEIGHT / photo.naturalHeight, w / photo.naturalWidth);
    const pw = photo.naturalWidth * scale;
    const ph = photo.naturalHeight * scale;
    const px = (w - pw) / 2;
    const py = (HEIGHT - ph) / 2;
    const sample = document.createElement('canvas');
    sample.width = cols;
    sample.height = rows;
    const sctx = sample.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(photo, (px - xPad) / cellW, py / cellH, pw / cellW, ph / cellH);
    const data = sctx.getImageData(0, 0, cols, rows).data;

    const cells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = (r * cols + c) * 4;
        const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
        if (lum < 0.06) continue;
        const ch = stream[(r * cols + c) % L];
        if (ch === ' ') continue;
        const y = (r + 0.5) * cellH;
        // The hair catches only a little of the light.
        const k = Math.max(0, Math.min(1, ((y - (py + ph / 2)) / ph - HAIRLINE + 0.05) / 0.07));
        const hair = HAIR_DIM + (1 - HAIR_DIM) * k * k * (3 - 2 * k);
        // The nose is the brightest part of the photo; keep it dim so the
        // light never seems to rest on it.
        const ox = ((xPad + (c + 0.5) * cellW) - (px + pw / 2)) / ph;
        const oy = (y - (py + ph / 2)) / ph;
        let near = 0;
        for (const [nx, ny] of NOSE) near = Math.max(near, Math.exp(-((ox - nx) ** 2 + (oy - ny) ** 2) / (0.04 * 0.04)));
        const nose = 1 - (1 - NOSE_DIM) * near;
        cells.push({ x: xPad + (c + 0.5) * cellW, y, lum: lum ** GAMMA * hair * nose, ch });
      }
    }
    grid = { fontSize, cells, cx: px + pw / 2, cy: py + ph / 2, ph };
  }
  photo.onload = build;
  build();
  window.addEventListener('resize', build);

  const pointer = trackPointer(el);
  let spotX = 0; // pool of light centre, offset from the photo's centre in photo heights
  let spotY = -0.05;
  let stopIndex = -1;
  let here = PLACES[0];
  let next = PLACES[0];
  const start = performance.now();
  let lastTick = null;
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    const t = Math.max(0, (now - start) / 1000);
    const dt = lastTick === null ? 0 : Math.min(0.05, (now - lastTick) / 1000);
    lastTick = now;
    const p = pointer.sample();
    ctx.clearRect(0, 0, w, HEIGHT);
    if (!grid) { raf = requestAnimationFrame(tick); return; }
    const { fontSize, cells, cx, cy, ph } = grid;

    // Which leg of the journey we're on, and how far along it.
    const n = Math.floor(t / STOP_S);
    if (n !== stopIndex) {
      if (stopIndex === -1) { spotX = here[0]; spotY = here[1]; } else here = next;
      stopIndex = n;
      do next = PLACES[Math.floor(Math.random() * PLACES.length)]; while (next === here);
    }
    const k = (t % STOP_S) / STOP_S;
    const sm = (x) => { const v = Math.max(0, Math.min(1, x)); return v * v * (3 - 2 * v); };
    const go = sm((k - LINGER) / (1 - LINGER)); // resting, then gliding on
    // Opens out a little while resting, narrows again as it travels.
    const open = Math.sin(Math.PI * Math.min(1, k / LINGER)) * (1 - go);
    const fade = sm(t / 2); // the very first light comes up gently
    let wantX = here[0] + (next[0] - here[0]) * go + noise(t * 0.15, 1) * 0.012;
    let wantY = here[1] + (next[1] - here[1]) * go + noise(t * 0.15, 2) * 0.012;
    if (p.presence > 0.01) {
      const pxCanvas = p.x + el.getBoundingClientRect().left - canvas.getBoundingClientRect().left;
      wantX += ((pxCanvas - cx) / ph - wantX) * p.presence;
      wantY += ((p.y - cy) / ph - wantY) * p.presence;
    }
    const ease = 1 - Math.exp(-dt * 1.1);
    spotX += (wantX - spotX) * ease;
    spotY += (wantY - spotY) * ease;
    const r = (SPOT_SMALL + (SPOT_OPEN - SPOT_SMALL) * open) * ph;
    const sx = cx + spotX * ph;
    const sy = cy + spotY * ph;
    const reveal = fade;

    ctx.fillStyle = ink;
    ctx.font = `500 ${fontSize}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const d = Math.hypot(c.x - sx, c.y - sy) / r;
      if (d >= 1.8) continue;
      // Dispersed light: brightest at the centre, fading softly outward.
      // Past the edge it falls away quickly, so a bright patch nearby
      // (like the nose) doesn't light up on its own.
      const edge = d > 1 ? Math.exp(-(d - 1) * (d - 1) * 8) : 1;
      const b = c.lum * Math.exp(-d * d * 1.1) * edge * reveal;
      if (b < 0.04) continue;
      ctx.globalAlpha = Math.min(1, b * 1.8);
      ctx.fillText(c.ch, c.x, c.y);
    }
    ctx.globalAlpha = 1;

    raf = requestAnimationFrame(tick);
  }

  return () => {
    cancelAnimationFrame(raf);
    pointer.dispose();
    window.removeEventListener('resize', build);
    photo.onload = null;
    el.textContent = '';
  };
}
