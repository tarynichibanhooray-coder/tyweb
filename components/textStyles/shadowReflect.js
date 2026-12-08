// The sentence standing on a dark, glossy floor, lit by a single low lamp
// that slowly circles it. The lamp throws a soft pool of light on the
// floor, and the letters cast long shadows through it, swinging around as
// the lamp moves and stretching as it dips lower. Below the letters the
// floor mirrors them: a reflection that fades with depth and ripples
// gently, as if the floor were wet. Moving the cursor (or a finger)
// across the screen pulls the lamp round to that side.
import { trackPointer } from './util/pointer';

const HEIGHT = 520;
const FLOOR = 0.6; // floor line, as a fraction of the height
const ORBIT_S = 26; // seconds for the lamp to go once round
const POOL_R = 0.55; // light pool radius, as a fraction of the width
const POOL_ALPHA = 0.16;
const SHADOW_LEN = [0.9, 2.2]; // shadow length per unit of letter height
const SHADOW_SOFT = 5; // copies drawn to soften the shadow's edge
const REFLECT_ALPHA = 0.32;
const REFLECT_DEPTH = 0.9; // how far down the reflection lasts, × text height
const RIPPLE_PX = 2.5;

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

  const sentence = (text || '...').trim().replace(/\s+/g, ' ') || '...';
  const ink = getComputedStyle(el).color || '#fff';

  // The text is drawn once into two offscreen canvases (lit, and black for
  // the shadow) and reused every frame.
  const lit = document.createElement('canvas');
  const dark = document.createElement('canvas');
  let w = 1;
  let dpr = 1;
  let blockW = 1;
  let blockH = 1;
  let floorY = HEIGHT * FLOOR;

  function layout() {
    const rect = el.getBoundingClientRect();
    w = Math.max(1, rect.width);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = HEIGHT * dpr;
    floorY = HEIGHT * FLOOR;

    // Word-wrapped lines, centred, as large as fits above the floor.
    const maxW = w * 0.84;
    const mctx = lit.getContext('2d');
    let size = Math.max(18, Math.min(64, w / 9));
    let lines;
    for (;;) {
      mctx.font = `600 ${size}px Georgia, "Times New Roman", serif`;
      lines = [];
      let cur = '';
      sentence.split(' ').forEach((word) => {
        const next = cur ? `${cur} ${word}` : word;
        if (cur && mctx.measureText(next).width > maxW) { lines.push(cur); cur = word; } else cur = next;
      });
      if (cur) lines.push(cur);
      const widest = Math.max(...lines.map((l) => mctx.measureText(l).width));
      if ((lines.length * size * 1.15 <= floorY * 0.7 && widest <= maxW) || size <= 12) break;
      size -= 1;
    }
    const lineH = size * 1.15;
    blockW = Math.ceil(Math.max(...lines.map((l) => mctx.measureText(l).width))) + 8;
    blockH = Math.ceil(lines.length * lineH + size * 0.1);

    [[lit, ink], [dark, '#000']].forEach(([cv, color]) => {
      cv.width = blockW * dpr;
      cv.height = blockH * dpr;
      const c = cv.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, blockW, blockH);
      c.font = `600 ${size}px Georgia, "Times New Roman", serif`;
      c.fillStyle = color;
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      lines.forEach((l, i) => c.fillText(l, blockW / 2, (i + 1) * lineH - size * 0.2));
    });
  }
  layout();
  window.addEventListener('resize', layout);

  const pointer = trackPointer(el);
  let angle = Math.random() * Math.PI * 2; // lamp's direction around the text
  const start = performance.now();
  let lastTick = null;
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    const t = Math.max(0, (now - start) / 1000);
    const dt = lastTick === null ? 0 : Math.min(0.05, (now - lastTick) / 1000);
    lastTick = now;
    const p = pointer.sample();

    // The lamp circles; the pointer pulls it round to its side (left of
    // centre puts the lamp on the left, so shadows fall to the right).
    angle += (dt / ORBIT_S) * Math.PI * 2;
    if (p.presence > 0.01) {
      const want = Math.PI - (p.x / Math.max(1, p.w)) * Math.PI; // left → π, right → 0
      let d = want - angle;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      angle += d * (1 - Math.exp(-dt * 3)) * p.presence;
    }
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle); // > 0: lamp in front of the text, toward us
    // The lamp rises and dips slowly; lower means longer shadows.
    const low = 0.5 + 0.5 * Math.sin(t * 0.21);
    const len = SHADOW_LEN[0] + (SHADOW_LEN[1] - SHADOW_LEN[0]) * low;

    const bx = w / 2 - blockW / 2;
    const by = floorY - blockH;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, HEIGHT);

    // Pool of light on the floor around the lamp's spot, flattened by
    // perspective. Shadows show as darkness cut through it.
    const lampX = w / 2 + cosA * w * 0.32;
    const lampY = floorY + sinA * HEIGHT * 0.12;
    ctx.save();
    ctx.translate(lampX, lampY);
    ctx.scale(1, 0.32);
    const r = w * POOL_R;
    const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    pool.addColorStop(0, `rgba(255,255,255,${POOL_ALPHA})`);
    pool.addColorStop(0.5, `rgba(255,255,255,${POOL_ALPHA * 0.4})`);
    pool.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = pool;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();

    // Shadow: every point of a letter, h above the floor, lands on the
    // floor at x + h·ax, floor + h·ay: away from the lamp, foreshortened
    // where it runs back into the distance. Drawn a few times with slightly
    // different lengths, so its far end goes soft.
    const ax = -cosA * len;
    const ay = -sinA * len * 0.3;
    for (let k = 0; k < SHADOW_SOFT; k++) {
      const s = 1 + k * 0.06;
      ctx.save();
      ctx.globalAlpha = 0.55 / (1 + k * 0.6);
      ctx.translate(0, floorY);
      ctx.transform(1, 0, -ax * s, -ay * s, 0, 0);
      ctx.drawImage(dark, bx, by - floorY, blockW, blockH);
      ctx.restore();
    }

    // Reflection: the letters mirrored in the floor, in thin strips so each
    // can ripple a little and fade with depth.
    const depth = blockH * REFLECT_DEPTH;
    const strip = 2;
    for (let d = 0; d < depth; d += strip) {
      const srcY = blockH - d - strip; // from the letters' feet upward
      if (srcY < 0) break;
      const fade = 1 - d / depth;
      ctx.globalAlpha = REFLECT_ALPHA * fade * fade;
      const ripple = Math.sin(d * 0.16 - t * 2.2) * RIPPLE_PX * (0.3 + d / depth);
      ctx.save();
      ctx.translate(bx + ripple, floorY + d + strip);
      ctx.scale(1, -1);
      ctx.drawImage(lit, 0, srcY * dpr, blockW * dpr, strip * dpr, 0, 0, blockW, strip);
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // The letters themselves, standing on the floor.
    ctx.drawImage(lit, bx, by, blockW, blockH);

    raf = requestAnimationFrame(tick);
  }

  return () => {
    cancelAnimationFrame(raf);
    pointer.dispose();
    window.removeEventListener('resize', layout);
    el.textContent = '';
  };
}
