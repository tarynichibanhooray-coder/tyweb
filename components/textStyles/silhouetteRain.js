// The singing woman from silhouette-flow, but out in the rain. The letters
// of the sentence fall as raindrops: fast thin streaks at different depths
// (near ones bigger, quicker and brighter), slanted by a wind that shifts.
// Drops that hit her head and shoulders splash off, so she shows as the
// dry shape the rain can't get through; her breath parts the rain too.
// Drops that reach the ground splash and spread rings over the puddles.
import { createNoise2D } from 'simplex-noise';
import { trackPointer } from './util/pointer';
import { voicePose, figure, polygon, HEIGHT, FIG_PX, FIG_TOP_PX, ORIGIN_X } from './silhouetteFlow';

const DROPS_PER_PX = 0.32; // drops alive per px of width
const TRAIL = 4; // letters per streak
const GRAVITY = 900; // px/s², for splash spray
const GROUND_TOP = HEIGHT - 70; // puddles: far edge
const GROUND_BOTTOM = HEIGHT - 6; // near edge
const RIPPLE_S = 0.9;
const RIPPLE_LETTERS = 9;
const SPRAY_S = 0.45;
const WIND_MAX = 0.22; // sideways speed as a fraction of fall speed
// Every so often the sentence falls as one readable sheet of drops: a
// line (or a few) of letters side by side, falling together a little
// slower than the rest of the rain, then splashing down as usual.
const SHEET_EVERY_S = 15;
const SHEET_FIRST_S = 4;
const SHEET_Z = 0.85; // near, so it's large and bright
const SHEET_VY = 320; // px/s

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
  let nextChar = 0; // the sentence runs through the rain in order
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

  const drops = [];
  const sheet = []; // drops of the readable sheet, while it falls
  let nextSheet = SHEET_FIRST_S;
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

  function dropSheet() {
    const words = ((text || '...').trim() || '...').split(/\s+/);
    const size = 7 + 9 * SHEET_Z;
    const charW = size * 0.62;
    const perLine = Math.max(8, Math.floor((w * 0.9) / charW));
    const lines = [];
    let cur = '';
    words.forEach((word) => {
      if (cur && cur.length + 1 + word.length > perLine) { lines.push(cur); cur = word; }
      else cur = cur ? `${cur} ${word}` : word;
    });
    if (cur) lines.push(cur);
    const lineGap = size * 3.4;
    const ground = GROUND_TOP + (GROUND_BOTTOM - GROUND_TOP) * SHEET_Z;
    lines.forEach((line, li) => {
      const x0 = w / 2 - (line.length * charW) / 2 + charW / 2;
      // Lines keep reading order top to bottom, so the last line is lowest
      // and lands first.
      const y = -size * 4 - (lines.length - 1 - li) * lineGap;
      [...line].forEach((ch, ci) => {
        if (ch === ' ') return;
        sheet.push({
          x: x0 + ci * charW,
          y,
          z: SHEET_Z,
          vy: SHEET_VY,
          size,
          chars: [ch, ch], // a short streak, so the lines stay apart
          ground,
        });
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

    // Gusts: the slant drifts slowly, with a little flutter.
    const wind = WIND_MAX * (noise(tRaw * 0.08, 7) * 0.8 + noise(tRaw * 0.6, 9) * 0.2);
    const target = Math.round(w * DROPS_PER_PX);
    // The first fill is spread over the whole height so it starts mid-storm.
    const firstFill = drops.length === 0;
    while (drops.length < target) drops.push(newDrop(firstFill));
    if (drops.length > target) drops.length = target;

    if (tRaw >= nextSheet) {
      dropSheet();
      nextSheet = tRaw + SHEET_EVERY_S;
    }

    ctx.clearRect(0, 0, w, HEIGHT);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const slant = Math.atan(wind);

    // Moves one drop and draws it; returns true once it has landed.
    function fall(d) {
      const step = d.vy * dt;
      d.y += step;
      d.x += step * wind;
      const [fx, fy] = toFig(d.x, d.y);
      figure(fx, fy, pose, hit);
      // Struck her (head, shoulders) or reached the ground.
      const onHer = hit.inside;
      if (onHer || d.y >= d.ground) {
        splash(d.x, onHer ? d.y : d.ground, d.z, d.chars[0], !onHer);
        return true;
      }
      // A streak: the leading letter brightest, the trail fading above it.
      const gap = d.size * 1.05;
      for (let k = 0; k < d.chars.length; k++) {
        const ty = d.y - k * gap;
        const tx = d.x - k * gap * wind;
        if (ty < -d.size) break;
        // Her breath parts the rain, and none shows over her.
        const [gx, gy] = toFig(tx, ty);
        if (figure(gx, gy, pose, hit) < 0 || hit.inside) continue;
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
    for (let i = 0; i < drops.length; i++) {
      if (fall(drops[i])) drops[i] = newDrop(false);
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
    pointer.dispose();
    window.removeEventListener('resize', resize);
    el.textContent = '';
  };
}
