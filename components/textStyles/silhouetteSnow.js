// A little house out in the snow. The letters of the sentence come down
// as snowflakes: slow, each swaying and tumbling on its own, nearer ones
// bigger and quicker. Flakes that land on the roof and chimney settle
// there, so the house shows as the small dark shape under the snow, and
// on the ground they pack into soft drifts that slump into smooth mounds
// against its walls. Settled snow slowly melts away so it never buries the house.
// Every so often the sentence comes down readably, one to three words at
// a time: scattered flakes drift together into the words as they fall,
// come down as one like any other flake, and settle on the snow where
// they can be read.
import { createNoise2D } from 'simplex-noise';
import { HEIGHT } from './silhouetteFlow';

const FLAKES_PER_PX = 0.14; // flakes in the air per px of width
const GROUND = HEIGHT - 4;
const DRIFT_COL_PX = 6; // width of one column of the ground drift
const DRIFT_MAX_PX = 60;
const MELT_PER_S = 0.025; // deeper snow melts faster, so drifts level off (~35px)
const DRIFT_SETTLE = 6; // how quickly heaps slump into smooth mounds
const DRIFT_SLOPE = 2.2; // steepest the snow can stand, px per column
const DRIFT_FONT = 10; // the packed snow is drawn as a grid of small letters
const SETTLED_LIFE_S = 14; // a flake resting on the house, before it melts
const MAX_SETTLED = 600;
// The house, as a fraction of its body width: walls, a pitched roof with
// eaves, and a chimney. y is up from the ground (negative is higher).
const HOUSE_W_PX = [70, 130]; // body width: small, whatever the screen
const HOUSE_X = 0.58; // centre, as a fraction of the width
const PHRASE_FIRST_S = 3;
const PHRASE_GAP_S = 3.2; // between one group of words and the next
const PHRASE_REST_S = 12; // after the whole sentence, before it starts again
const PHRASE_GATHER_S = 2.5; // scattered flakes drifting into the words
const PHRASE_SIZE = 18; // the largest a flake gets; used only to fit lines

function inConvex(x, y, pts) {
  // Inside a convex polygon given clockwise on screen.
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % pts.length];
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) return false;
  }
  return true;
}
// Pieces in body-width units, origin at the bottom centre of the walls.
const WALLS = [[-0.5, 0], [-0.5, -0.62], [0.5, -0.62], [0.5, 0]];
const ROOF = [[-0.64, -0.58], [0, -1.08], [0.64, -0.58]];
const CHIMNEY = [[0.22, -0.8], [0.22, -1.1], [0.36, -1.1], [0.36, -0.7]];
function inHouse(u, v) {
  if (u < -0.7 || u > 0.7 || v < -1.15 || v > 0.02) return false;
  return inConvex(u, v, WALLS) || inConvex(u, v, ROOF) || inConvex(u, v, CHIMNEY);
}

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
  let wall = []; // 1 where the house stands on that column
  function resize() {
    const rect = el.getBoundingClientRect();
    w = Math.max(1, rect.width);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cols = Math.ceil(w / DRIFT_COL_PX) + 1;
    // It has already been snowing a while: start with soft rolling drifts.
    drift = Array.from({ length: cols }, (_, i) => drift[i]
      || 26 + 9 * Math.sin(i * 0.05 + 1) + 5 * Math.sin(i * 0.13 + 4));
    wall = Array.from({ length: cols }, () => 0);
  }
  resize();
  window.addEventListener('resize', resize);

  const flakes = [];
  const settled = []; // flakes resting on the house or on the drift
  const phrases = []; // groups of words falling together
  const phraseQueue = []; // { line, at }
  let nextRound = PHRASE_FIRST_S;

  // The sentence in reading order as groups of one to three words, each
  // due a little after the one before. Returns when the last one is due.
  function queuePhrases(now) {
    const words = ((text || '...').trim() || '...').split(/\s+/);
    const perLine = Math.max(6, Math.floor((w * 0.85) / (PHRASE_SIZE * 0.62)));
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

  // A group falls just like one snowflake (same sizes, speed and sway,
  // from a depth picked the same way), only its letters keep together.
  function startPhrase(line) {
    const flake = newFlake(false);
    nextChar = (nextChar + L - 1) % L; // that flake's letter wasn't used
    const charW = flake.size * 0.62;
    const half = (line.length * charW) / 2;
    const x = Math.max(half + 8, Math.min(w - half - 8, w / 2 + (Math.random() - 0.5) * w * 0.5));
    const letters = [];
    [...line].forEach((ch, i) => {
      if (ch === ' ') return;
      letters.push({
        ch,
        dx: -half + charW * (i + 0.5),
        // Where this flake starts, scattered around its place in the word.
        sx: (Math.random() - 0.5) * 160,
        sy: (Math.random() - 0.5) * 120,
        rot: Math.random() * Math.PI * 2,
        wob: Math.random(), // its own drift
        tilt: 0,
      });
    });
    phrases.push({ letters, x, y: -40, t: 0, size: flake.size, z: flake.z, vy: flake.vy,
      sway: flake.sway, swayHz: flake.swayHz, phase: flake.phase });
  }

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

  function settle(f, x, y, onHouse) {
    settled.push({ ch: f.ch, x, y, size: f.size, rot: f.rot, z: f.z, age: 0, onHouse });
    if (settled.length > MAX_SETTLED) settled.shift();
  }

  let lastTick = null;
  const start = performance.now();
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    const tRaw = Math.max(0, (now - start) / 1000);
    const dt = lastTick === null ? 0 : Math.min(0.05, (now - lastTick) / 1000);
    lastTick = now;

    const houseW = Math.max(HOUSE_W_PX[0], Math.min(HOUSE_W_PX[1], w * 0.22));
    const houseX = w * HOUSE_X;
    const onHouseAt = (x, y) => inHouse((x - houseX) / houseW, (y - GROUND) / houseW);

    // A light breeze that wanders.
    const breeze = 14 * noise(tRaw * 0.05, 3);
    const target = Math.round(w * FLAKES_PER_PX);
    const firstFill = flakes.length === 0;
    while (flakes.length < target) flakes.push(newFlake(firstFill));
    if (flakes.length > target) flakes.length = target;

    if (tRaw >= nextRound) nextRound = queuePhrases(tRaw) + PHRASE_REST_S;
    while (phraseQueue.length && phraseQueue[0].at <= tRaw) startPhrase(phraseQueue.shift().line);

    ctx.clearRect(0, 0, w, HEIGHT);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Columns under the house: no snow there, and none slumps in.
    for (let c = 0; c < drift.length; c++) {
      wall[c] = Math.abs(c * DRIFT_COL_PX - houseX) < houseW * 0.5 ? 1 : 0;
      if (wall[c]) drift[c] = 0;
    }
    // The drift melts slowly and slumps into smooth mounds: snow moves from
    // higher columns to lower neighbours, faster where it's too steep.
    for (let c = 0; c < drift.length; c++) drift[c] = Math.max(0, drift[c] * (1 - MELT_PER_S * dt) - 0.02 * dt);
    for (let c = 0; c < drift.length - 1; c++) {
      if (wall[c] || wall[c + 1]) continue;
      const diff = drift[c] - drift[c + 1];
      let flow = diff * Math.min(0.5, DRIFT_SETTLE * dt) * 0.5;
      if (Math.abs(diff) > DRIFT_SLOPE) flow += (diff - Math.sign(diff) * DRIFT_SLOPE) * 0.5;
      drift[c] -= flow;
      drift[c + 1] += flow;
    }
    // Packed snow: a fixed grid of small letters under the drift's surface,
    // brightest at the top and dimmer deeper down.
    ctx.font = `500 ${DRIFT_FONT}px ui-monospace, Menlo, monospace`;
    const gW = DRIFT_FONT * 0.62;
    const gH = DRIFT_FONT * 1.05;
    for (let gx = gW / 2, gc = 0; gx < w; gx += gW, gc++) {
      const fc = gx / DRIFT_COL_PX;
      const c0 = Math.min(drift.length - 1, Math.floor(fc));
      const c1 = Math.min(drift.length - 1, c0 + 1);
      const h = drift[c0] + (drift[c1] - drift[c0]) * (fc - c0);
      if (h < gH * 0.5) continue;
      for (let gy = GROUND - gH / 2, gr = 0; gy > GROUND - h; gy -= gH, gr++) {
        const fromTop = (gy - (GROUND - h)) / gH; // 0 at the surface
        ctx.globalAlpha = Math.max(0.12, 0.75 - fromTop * 0.18);
        ctx.fillText(stream[(gc * 7 + gr * 13) % L], gx, gy);
      }
    }

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.t += dt;
      f.rot += f.spin * dt;
      f.vx *= Math.exp(-dt * 1.5);
      const swayV = Math.cos(f.t * f.swayHz * Math.PI * 2 + f.phase) * f.sway * f.swayHz * Math.PI * 2;
      const x = f.x + (swayV + breeze * f.z + f.vx) * dt;
      const y = f.y + f.vy * dt;
      let nx = x;
      if (onHouseAt(x, y)) {
        if (onHouseAt(f.x, y)) {
          // Came down on top of the roof: it rests where it touched.
          settle(f, f.x, f.y, true);
          flakes[i] = newFlake(false);
          continue;
        }
        nx = f.x; // brushed a wall: it slides down past it instead of sticking
      }
      const col = Math.max(0, Math.min(drift.length - 1, Math.round(nx / DRIFT_COL_PX)));
      const top = GROUND - drift[col];
      if (y >= top) {
        // Joins the snow on the ground, spread softly over a few columns.
        const add = f.size * 0.9;
        for (let k = -2; k <= 2; k++) {
          const c = col + k;
          if (c < 0 || c >= drift.length || wall[c]) continue;
          drift[c] = Math.min(DRIFT_MAX_PX, drift[c] + add * [0.15, 0.5, 1, 0.5, 0.15][k + 2] / 1.3);
        }
        flakes[i] = newFlake(false);
        continue;
      }
      f.x = nx;
      f.y = y;
      ctx.globalAlpha = 0.3 + 0.7 * f.z;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);
      ctx.font = `500 ${f.size}px ui-monospace, Menlo, monospace`;
      ctx.fillText(f.ch, 0, 0);
      ctx.restore();
    }

    // Readable groups: drifting together, then floating down as one word
    // line, swaying gently, until any letter touches down; then the whole
    // group settles flat where it is, readable on the snow.
    for (let i = phrases.length - 1; i >= 0; i--) {
      const ph = phrases[i];
      ph.t += dt;
      const g = Math.min(1, ph.t / PHRASE_GATHER_S);
      const gather = g * g * (3 - 2 * g);
      // Moves as a snowflake does: steady fall, its own sway, the breeze.
      const swayV = Math.cos(ph.t * ph.swayHz * Math.PI * 2 + ph.phase) * ph.sway * ph.swayHz * Math.PI * 2;
      ph.y += ph.vy * dt;
      ph.x += (swayV + breeze * ph.z) * dt;
      let landed = false;
      const pos = ph.letters.map((l, j) => {
        // A light wave runs along the word, and each letter also drifts a
        // little on its own, so the line is never quite even.
        const wave = Math.sin(ph.t * 1.3 - j * 0.55 + ph.phase) * ph.size * 0.22;
        const loose = Math.sin(ph.t * (0.7 + l.wob) + l.wob * 9) * ph.size * 0.12;
        const spread = Math.sin(ph.t * 0.5 + l.wob * 5) * ph.size * 0.1;
        l.tilt = Math.cos(ph.t * 1.3 - j * 0.55 + ph.phase) * 0.12;
        const x = ph.x + l.dx + spread + l.sx * (1 - gather);
        const y = ph.y + wave + loose + l.sy * (1 - gather);
        const col = Math.max(0, Math.min(drift.length - 1, Math.round(x / DRIFT_COL_PX)));
        if (onHouseAt(x, y) || y >= GROUND - drift[col]) landed = true;
        return [x, y];
      });
      if (landed) {
        ph.letters.forEach((l, j) => {
          const [x, y] = pos[j];
          const col = Math.max(0, Math.min(drift.length - 1, Math.round(x / DRIFT_COL_PX)));
          const onHouse = onHouseAt(x, y);
          settled.push({ ch: l.ch, x, y: onHouse ? y : GROUND - drift[col] - ph.size * 0.3, size: ph.size, rot: 0, z: ph.z, age: 0, onHouse });
        });
        phrases.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = 0.3 + 0.7 * ph.z;
      ctx.font = `500 ${ph.size}px ui-monospace, Menlo, monospace`;
      ph.letters.forEach((l, j) => {
        ctx.save();
        ctx.translate(pos[j][0], pos[j][1]);
        ctx.rotate(l.rot * (1 - gather) + l.tilt); // tumbling until it joins the word, then riding the wave
        ctx.fillText(l.ch, 0, 0);
        ctx.restore();
      });
    }

    // Settled snow: on the house it melts away after a while; on the ground it
    // sinks with the drift and goes when the drift has melted under it.
    for (let i = settled.length - 1; i >= 0; i--) {
      const s = settled[i];
      s.age += dt;
      let alpha;
      if (s.onHouse) {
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
    window.removeEventListener('resize', resize);
    el.textContent = '';
  };
}
