// The sentence caught in a strong wind. Words blow in from the left edge,
// still together, and stream across. Gusts sweep through as fronts you can
// see moving across the screen: everything they reach suddenly speeds up,
// tumbles and stretches into streaks, and words get pulled apart into
// loose letters. Between gusts the wind keeps blowing, swirling up and down
// with turbulence, and nearer letters (bigger) move faster than far ones.
import { createNoise2D } from 'simplex-noise';

const HEIGHT = 520;
const LETTERS_PER_PX = 0.32; // letters in the air per px of width
const BASE_MIN = 140; // steady wind, px/s, between gusts
const BASE_MAX = 300;
const GUST_EVERY_S = [1.2, 3.8]; // time between gusts, random in range
const GUST_FRONT_PX_S = [650, 1100]; // how fast a gust front crosses
const GUST_STRENGTH = [350, 900]; // extra wind speed at the front, px/s
const GUST_WIDTH_PX = [180, 460];
const TURBULENCE = 0.35; // vertical swirl as a fraction of horizontal speed
const STREAK_FROM = 450; // px/s above which letters leave a motion streak

const rand = ([a, b]) => a + Math.random() * (b - a);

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

  const words = ((text || '...').trim() || '...').split(/\s+/);
  let nextWord = 0; // words blow in in reading order
  const ink = getComputedStyle(el).color || '#fff';
  const noise = createNoise2D();

  let w = 1;
  function resize() {
    const rect = el.getBoundingClientRect();
    w = Math.max(1, rect.width);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  const letters = [];
  const gusts = [];
  let nextGust = 0.6;
  const font = (size) => `600 ${size}px Georgia, "Times New Roman", serif`;

  // A word enters at the left edge (or anywhere, for the first fill), its
  // letters side by side and all at the same depth.
  function spawnWord(anywhere) {
    const word = words[nextWord];
    nextWord = (nextWord + 1) % words.length;
    const z = 0.35 + Math.random() * 0.65;
    const size = 10 + 18 * z;
    ctx.font = font(size);
    const widths = [...word].map((ch) => ctx.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0);
    let x = anywhere ? Math.random() * w : -total - 10 - Math.random() * 60;
    const y = 20 + Math.random() * (HEIGHT - 40);
    [...word].forEach((ch, i) => {
      letters.push({
        ch, x: x + widths[i] / 2, y, z, size,
        vx: 200 * (0.55 + 0.6 * z), vy: 0, rot: 0, spin: 0,
        seed: Math.random() * 100,
        grip: 1.2 + Math.random() * 1.6, // how fast it takes up the wind's speed
      });
      x += widths[i];
    });
    return [...word].length;
  }

  const start = performance.now();
  let lastTick = null;
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    const t = Math.max(0, (now - start) / 1000);
    const dt = lastTick === null ? 0 : Math.min(0.05, (now - lastTick) / 1000);
    lastTick = now;

    // Gusts: fronts that travel across, each with its own strength and width.
    if (t >= nextGust) {
      gusts.push({
        front: -300,
        speed: rand(GUST_FRONT_PX_S),
        strength: rand(GUST_STRENGTH),
        width: rand(GUST_WIDTH_PX),
        lift: (Math.random() - 0.5) * 0.6, // some gusts blow up, some down
      });
      nextGust = t + rand(GUST_EVERY_S);
    }
    for (let i = gusts.length - 1; i >= 0; i--) {
      gusts[i].front += gusts[i].speed * dt;
      if (gusts[i].front - gusts[i].width * 3 > w) gusts.splice(i, 1);
    }
    const base = BASE_MIN + (BASE_MAX - BASE_MIN) * (0.5 + 0.5 * noise(t * 0.07, 4));

    const target = Math.round(w * LETTERS_PER_PX);
    if (letters.length === 0) {
      while (letters.length < target) spawnWord(true);
    } else if (letters.length < target) {
      spawnWord(false);
    }

    ctx.clearRect(0, 0, w, HEIGHT);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = letters.length - 1; i >= 0; i--) {
      const l = letters[i];
      // The wind where this letter is: steady flow plus any gust passing,
      // with a long tail behind each front as the gust dies down.
      let gust = 0;
      let lift = 0;
      for (const g of gusts) {
        const d = (l.x - g.front) / g.width;
        const k = d > 0 ? Math.exp(-d * d * 2) : Math.exp(d * 0.7); // sharp front, slow tail
        gust += g.strength * k;
        lift += g.lift * g.strength * k;
      }
      const speed = (base + gust) * (0.55 + 0.6 * l.z);
      const swirl = noise(l.x * 0.004 - t * 0.6, l.y * 0.006 + t * 0.2);
      const wantVx = speed * (1 + 0.2 * noise(l.y * 0.01, t * 0.3));
      const wantVy = swirl * speed * TURBULENCE + lift * 0.4;
      const ease = 1 - Math.exp(-dt * l.grip);
      l.vx += (wantVx - l.vx) * ease;
      l.vy += (wantVy - l.vy) * ease;
      l.x += l.vx * dt;
      l.y += l.vy * dt;
      // In a gust letters tumble; in the steady wind they settle back to
      // riding the flow, tilted along the way they're moving.
      const tumble = Math.min(1, gust / 500);
      l.spin += (noise(l.seed, t * 1.5) * 9 * tumble - l.spin) * ease;
      l.rot += l.spin * dt;
      let toFlow = Math.atan2(l.vy, l.vx) * 0.7 - l.rot;
      toFlow = Math.atan2(Math.sin(toFlow), Math.cos(toFlow));
      l.rot += toFlow * (1 - Math.exp(-dt * 2.5 * (1 - tumble)));
      // Off the bottom or top: wrap, it's just blown back in.
      if (l.y < -30) l.y += HEIGHT + 60;
      if (l.y > HEIGHT + 30) l.y -= HEIGHT + 60;
      if (l.x > w + 60) { letters.splice(i, 1); continue; }

      ctx.font = font(l.size);
      const alpha = 0.3 + 0.7 * l.z;
      // Fast letters smear into a streak behind them.
      const fast = Math.max(0, (Math.hypot(l.vx, l.vy) - STREAK_FROM) / 600);
      if (fast > 0) {
        const n = 3;
        for (let k = n; k >= 1; k--) {
          ctx.globalAlpha = alpha * Math.min(1, fast) * 0.22 * (1 - k / (n + 1));
          ctx.save();
          ctx.translate(l.x - l.vx * 0.012 * k, l.y - l.vy * 0.012 * k);
          ctx.rotate(l.rot);
          ctx.fillText(l.ch, 0, 0);
          ctx.restore();
        }
      }
      ctx.globalAlpha = alpha;
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.rot);
      ctx.fillText(l.ch, 0, 0);
      ctx.restore();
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
