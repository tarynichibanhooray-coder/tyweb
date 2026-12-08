// The sentence caught in a strong wind. Words blow in from the left edge,
// still together, and stream across. Gusts sweep through as fronts you can
// see moving across the screen: everything they reach suddenly speeds up,
// tumbles and stretches into streaks, and words get pulled apart into
// loose letters. Between gusts the wind keeps blowing, swirling up and down
// with turbulence, and nearer letters (bigger) move faster than far ones.
// Every so often the sentence becomes readable, one to three words at a
// time: loose letters blow together into the words, ride the wind as one
// for a while, then a gust scatters them again.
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

const PHRASE_FIRST_S = 3;
const PHRASE_GAP_S = 4; // between one group of words and the next
const PHRASE_REST_S = 10; // after the whole sentence, before it starts again
const PHRASE_GATHER_S = 1.6; // letters blowing together into the words
const PHRASE_HOLD_S = 3.2; // readable, before it is torn apart
const PHRASE_Z = 0.95;
const PHRASE_SIZE = 42; // px, shrunk only if a line wouldn't fit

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

  // Readable groups of words. Their letters are ordinary letters with a
  // `phrase` link: while linked, they are pulled into place in the line
  // and ride with it; when the phrase lets go they blow away like the rest.
  const phrases = [];
  const phraseQueue = [];
  let nextRound = PHRASE_FIRST_S;

  function queuePhrases(now) {
    const perLine = Math.max(6, Math.floor((w * 0.8) / (PHRASE_SIZE * 0.55)));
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
      phraseQueue.push({ line, at });
      i += used;
      at += PHRASE_GAP_S;
    }
    return at;
  }

  function startPhrase(line) {
    ctx.font = font(PHRASE_SIZE);
    const fit = Math.min(1, (w * 0.85) / Math.max(1, ctx.measureText(line).width));
    const size = PHRASE_SIZE * fit;
    ctx.font = font(size);
    const total = ctx.measureText(line).width;
    const ph = {
      x: w * (0.12 + Math.random() * 0.12) + total / 2, // centre of the line
      y: HEIGHT * (0.25 + Math.random() * 0.5),
      t: 0,
      seed: Math.random() * 100,
    };
    let x = -total / 2;
    [...line].forEach((ch) => {
      const adv = ctx.measureText(ch).width;
      if (ch !== ' ') {
        letters.push({
          ch, size, z: PHRASE_Z,
          // Blown in from scattered places up-wind of the line.
          x: ph.x + x - 120 - Math.random() * 200,
          y: ph.y + (Math.random() - 0.5) * 220,
          vx: 300, vy: 0, rot: (Math.random() - 0.5) * 3, spin: 0,
          seed: Math.random() * 100,
          grip: 1.2 + Math.random() * 1.6,
          phrase: ph,
          dx: x + adv / 2,
        });
      }
      x += adv;
    });
    phrases.push(ph);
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

    if (t >= nextRound) nextRound = queuePhrases(t) + PHRASE_REST_S;
    while (phraseQueue.length && phraseQueue[0].at <= t) startPhrase(phraseQueue.shift().line);
    // A phrase drifts gently with the wind while it holds together, then
    // lets go and a gust is sent through to tear it apart.
    for (let i = phrases.length - 1; i >= 0; i--) {
      const ph = phrases[i];
      ph.t += dt;
      // Closer to the other letters: most of the wind's speed, some of each
      // gust passing through, and more of the up-and-down swirl.
      let gust = 0;
      for (const g of gusts) {
        const d = (ph.x - g.front) / g.width;
        gust += g.strength * (d > 0 ? Math.exp(-d * d * 2) : Math.exp(d * 0.7));
      }
      ph.x += (base + gust * 0.35) * 0.6 * dt;
      ph.y += noise(ph.seed, t * 0.5) * 45 * dt;
      ph.y = Math.max(30, Math.min(HEIGHT - 30, ph.y));
      if (ph.t > PHRASE_GATHER_S + PHRASE_HOLD_S) {
        ph.done = true;
        phrases.splice(i, 1);
        gusts.push({ front: ph.x - w * 0.5, speed: rand(GUST_FRONT_PX_S), strength: rand(GUST_STRENGTH), width: rand(GUST_WIDTH_PX), lift: (Math.random() - 0.5) * 0.6 });
      }
    }

    ctx.clearRect(0, 0, w, HEIGHT);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = letters.length - 1; i >= 0; i--) {
      const l = letters[i];
      if (l.phrase && l.phrase.done) l.phrase = null; // let go: back to the wind
      if (l.phrase) {
        // Pulled into its place in the line, more firmly as it gathers.
        const ph = l.phrase;
        const pull = 1 - Math.exp(-dt * (1.5 + 6 * Math.min(1, ph.t / PHRASE_GATHER_S)));
        const tx = ph.x + l.dx;
        const ty = ph.y;
        const nx = l.x + (tx - l.x) * pull;
        const ny = l.y + (ty - l.y) * pull;
        l.vx = (nx - l.x) / Math.max(dt, 1e-3);
        l.vy = (ny - l.y) / Math.max(dt, 1e-3);
        l.x = nx;
        l.y = ny;
        l.rot *= 1 - pull; // turning upright as it settles into the word
        // Larger and crisp: bold, fully opaque, with a dark edge so passing
        // letters don't blur into it.
        ctx.font = `700 ${l.size}px Georgia, "Times New Roman", serif`;
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.translate(l.x, l.y);
        ctx.rotate(l.rot);
        ctx.lineJoin = 'round';
        ctx.lineWidth = l.size * 0.16;
        ctx.strokeStyle = '#000';
        ctx.strokeText(l.ch, 0, 0);
        ctx.fillText(l.ch, 0, 0);
        ctx.restore();
        continue;
      }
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
