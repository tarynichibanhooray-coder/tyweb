// The sentence as a rope tied up in a jumbled knot. The knot slowly turns
// in 3D (letters at the back drawn smaller and fainter), then works itself
// loose: the knot slackens and the letters slide out, first word first,
// until the sentence lies straight and readable. Freed, it draws lightly
// taut and snaps back into place, glowing for a moment with a few
// sparkles of light. After a while it pulls
// back into the knot, first word leading, and the cycle repeats.
import { createNoise2D } from 'simplex-noise';

const HEIGHT = 520;
const TIED_MS = 2500; // knotted, before it starts to loosen
const UNTIE_MS = 6000;
const READ_MS = 7000; // lying straight
const RETIE_MS = 5000;
const CYCLE_MS = TIED_MS + UNTIE_MS + READ_MS + RETIE_MS;
const STAGGER = 0.7; // how far apart the first and last letters set off
const SAMPLES = 800; // points along the knot curve
const KNOT_P = 3; // turns around the axis
const KNOT_Q = 5; // turns through the hole
const JUMBLE = 0.32; // noise added to the clean torus knot
const TURN_PER_S = 0.18; // radians per second of slow tumble
const TILT = 0.55;
// Once it is fully untied: drawn lightly taut, then snapping back into
// place, and a soft glow with a few sparkles as it settles.
const TAUT_MS = 550; // time to pull taut
const TAUT = 0.05; // how far it stretches, as a fraction of its width
const SNAP_MS = 900; // the snap back and its small wobbles
const GLOW_MS = 3200; // glow rises at the snap and fades out over this
const GLOW_BLUR = 14; // px
const SPARKLE_RATE = 26; // per second at full glow
const SPARKLE_S = 0.7;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ease = (v) => v * v * (3 - 2 * v);

// A four-pointed glint: thin rays crossing, with a bright centre.
function drawSparkle(ctx, x, y, r, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(Math.cos(a + 0.5) * r * 0.18, Math.sin(a + 0.5) * r * 0.18, Math.cos(a) * r, Math.sin(a) * r);
    ctx.quadraticCurveTo(Math.cos(a - 0.5) * r * 0.18, Math.sin(a - 0.5) * r * 0.18, 0, 0);
  }
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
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

  const sentence = (text || '...').trim().replace(/\s+/g, ' ') || '...';
  const chars = [...sentence];
  const ink = getComputedStyle(el).color || '#fff';
  const noise = createNoise2D();

  let w = 1;
  let fontSize = 24;
  const font = (size) => `600 ${size}px Georgia, "Times New Roman", serif`;
  let letters = []; // per char: advance, along (arc position), final x/y
  let totalAdvance = 1;

  // Straight layout: word-wrapped lines, centred, as large as fits.
  function layout() {
    const rect = el.getBoundingClientRect();
    w = Math.max(1, rect.width);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const maxW = w * 0.86;
    let lines;
    let lineH;
    fontSize = Math.max(16, Math.min(44, w / 14));
    for (;;) {
      ctx.font = font(fontSize);
      const space = ctx.measureText(' ').width;
      lines = [];
      let cur = [];
      let curW = 0;
      sentence.split(' ').forEach((word) => {
        const ww = ctx.measureText(word).width;
        if (cur.length && curW + space + ww > maxW) {
          lines.push(cur);
          cur = [];
          curW = 0;
        }
        curW += (cur.length ? space : 0) + ww;
        cur.push(word);
      });
      if (cur.length) lines.push(cur);
      lineH = fontSize * 1.3;
      const widest = Math.max(...lines.map((l) => ctx.measureText(l.join(' ')).width));
      if ((lines.length * lineH <= HEIGHT * 0.7 && widest <= maxW) || fontSize <= 11) break;
      fontSize -= 1;
    }

    letters = [];
    const top = HEIGHT / 2 - (lines.length * lineH) / 2 + lineH / 2;
    lines.forEach((words, li) => {
      const str = words.join(' ');
      let x = w / 2 - ctx.measureText(str).width / 2;
      [...str].forEach((ch) => {
        const adv = ctx.measureText(ch).width;
        letters.push({ ch, adv, fx: x + adv / 2, fy: top + li * lineH });
        x += adv;
      });
      // The space that the line break swallowed still belongs to the rope.
      if (li < lines.length - 1) {
        const adv = ctx.measureText(' ').width;
        letters.push({ ch: ' ', adv, fx: x, fy: top + li * lineH });
      }
    });
    let run = 0;
    letters.forEach((l) => { l.along = run + l.adv / 2; run += l.adv; });
    totalAdvance = Math.max(1, run);
  }
  layout();
  window.addEventListener('resize', layout);

  // The knot in 3D at unit size: a torus knot left open at both ends (a
  // rope, not a ring), with noise pushed through it so it looks jumbled.
  const pts = new Float32Array(SAMPLES * 3);
  const proj = new Float32Array(SAMPLES * 3); // screen x, y, depth
  const cum = new Float32Array(SAMPLES); // arc length on screen-scale 3D
  function buildKnot(jumble, slack, angle, scale, cx, cy) {
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const ct = Math.cos(TILT), st = Math.sin(TILT);
    let len = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const s = 0.03 + (i / (SAMPLES - 1)) * 0.94;
      const th = s * Math.PI * 2;
      const r = 0.42 * (1 + slack * 0.8);
      const R = 1 + slack * 0.6;
      let x = (R + r * Math.cos(KNOT_Q * th)) * Math.cos(KNOT_P * th);
      let y = (R + r * Math.cos(KNOT_Q * th)) * Math.sin(KNOT_P * th);
      let z = r * Math.sin(KNOT_Q * th) * 1.6;
      x += noise(s * 7, 1) * jumble;
      y += noise(s * 7, 2) * jumble;
      z += noise(s * 7, 3) * jumble;
      // Tumble about the vertical axis, then tilt toward the viewer.
      const x1 = x * ca + z * sa;
      const z1 = -x * sa + z * ca;
      const y1 = y * ct - z1 * st;
      const z2 = y * st + z1 * ct;
      pts[i * 3] = x1 * scale;
      pts[i * 3 + 1] = y1 * scale;
      pts[i * 3 + 2] = z2 * scale;
      proj[i * 3] = cx + x1 * scale;
      proj[i * 3 + 1] = cy + y1 * scale;
      proj[i * 3 + 2] = z2;
      if (i > 0) {
        len += Math.hypot(
          pts[i * 3] - pts[i * 3 - 3],
          pts[i * 3 + 1] - pts[i * 3 - 2],
          pts[i * 3 + 2] - pts[i * 3 - 1],
        );
      }
      cum[i] = len;
    }
    return len;
  }

  // Where along the knot a letter sits: screen position, tangent angle, depth.
  const at = { x: 0, y: 0, a: 0, z: 0 };
  function knotAt(dist) {
    let lo = 0, hi = SAMPLES - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < dist) lo = mid; else hi = mid;
    }
    const span = cum[hi] - cum[lo] || 1;
    const f = clamp01((dist - cum[lo]) / span);
    const i = lo * 3, j = hi * 3;
    at.x = proj[i] + (proj[j] - proj[i]) * f;
    at.y = proj[i + 1] + (proj[j + 1] - proj[i + 1]) * f;
    at.z = proj[i + 2] + (proj[j + 2] - proj[i + 2]) * f;
    at.a = Math.atan2(proj[j + 1] - proj[i + 1], proj[j] - proj[i]);
    return at;
  }

  // Unit knot length, to size it so the letters just cover the rope.
  const unitLen = buildKnot(JUMBLE, 0, 0, 1, 0, 0);

  const start = performance.now();
  const drawn = [];
  const sparkles = [];
  let lastNow = null;
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    const ms = Math.max(0, now - start);
    const dt = lastNow === null ? 0 : Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    const t = ms % CYCLE_MS;
    // Progress of the rope as a whole: 0 knotted, 1 straight.
    let g;
    let untying = true;
    if (t < TIED_MS) g = 0;
    else if (t < TIED_MS + UNTIE_MS) g = (t - TIED_MS) / UNTIE_MS;
    else if (t < TIED_MS + UNTIE_MS + READ_MS) g = 1;
    else { g = 1 - (t - TIED_MS - UNTIE_MS - READ_MS) / RETIE_MS; untying = false; }

    // The knot slackens and smooths as it comes undone, so the letters
    // still in it are visibly loosening while the first ones slide free.
    const loose = ease(g);
    const scale = Math.min((totalAdvance / unitLen), Math.min(w, HEIGHT) * 0.36);
    const len = buildKnot(JUMBLE * (1 - loose * 0.7), loose, (ms / 1000) * TURN_PER_S, scale, w / 2, HEIGHT / 2);
    // Letters spread evenly over the rope however long it is right now.
    const stretch = len / totalAdvance;

    // Taut, snap and glow, timed from the moment it is fully untied.
    const tr = t - TIED_MS - UNTIE_MS;
    let taut = 0;
    let glow = 0;
    if (tr >= 0 && tr < READ_MS) {
      if (tr < TAUT_MS) {
        taut = TAUT * ease(tr / TAUT_MS);
      } else if (tr < TAUT_MS + SNAP_MS) {
        // Released: springs back past rest and wobbles out quickly.
        const x = (tr - TAUT_MS) / SNAP_MS;
        taut = TAUT * Math.exp(-x * 5) * Math.cos(x * Math.PI * 4.5);
      }
      if (tr >= TAUT_MS) {
        const x = (tr - TAUT_MS) / GLOW_MS;
        // Quick rise at the snap, slow fade.
        glow = x < 1 ? Math.min(1, x * 8) * (1 - x) ** 1.5 : 0;
      }
    }

    ctx.clearRect(0, 0, w, HEIGHT);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    const n = letters.length;
    drawn.length = 0;
    letters.forEach((l, i) => {
      if (l.ch === ' ') return;
      // The first letter leads out when untying and leads back in when retying.
      const order = untying ? i / Math.max(1, n - 1) : 1 - i / Math.max(1, n - 1);
      const u = ease(clamp01((g * (1 + STAGGER) - order * STAGGER)));
      const k = knotAt(l.along * stretch);
      const depth = (k.z + 2) / 4; // about 0 (back) to 1 (front)
      let da = 0 - k.a;
      da = Math.atan2(Math.sin(da), Math.cos(da)); // shortest way to level
      drawn.push({
        ch: l.ch,
        x: k.x + (l.fx - k.x) * u,
        y: k.y + (l.fy - k.y) * u,
        a: k.a + da * u,
        s: (0.7 + 0.45 * clamp01(depth)) * (1 - u) + u,
        o: (0.35 + 0.65 * clamp01(depth)) * (1 - u) + u,
        z: k.z * (1 - u) + 3 * u, // freed letters sit in front
      });
    });
    drawn.sort((a, b) => a.z - b.z);
    if (taut) drawn.forEach((d) => { d.x = w / 2 + (d.x - w / 2) * (1 + taut); });
    if (glow > 0.01) {
      ctx.shadowColor = ink;
      ctx.shadowBlur = GLOW_BLUR * glow;
    }
    drawn.forEach((d) => {
      ctx.save();
      ctx.globalAlpha = d.o;
      ctx.translate(d.x, d.y);
      ctx.rotate(d.a);
      ctx.font = font(fontSize * d.s);
      ctx.fillText(d.ch, 0, 0);
      ctx.restore();
    });
    ctx.shadowBlur = 0;

    // Sparkles: glints that pop up on letters while the glow is on.
    if (glow > 0.01 && drawn.length) {
      let spawn = SPARKLE_RATE * glow * dt;
      while (spawn > 0) {
        if (spawn >= 1 || Math.random() < spawn) {
          const d = drawn[Math.floor(Math.random() * drawn.length)];
          sparkles.push({
            x: d.x + (Math.random() - 0.5) * fontSize * 0.6,
            y: d.y + (Math.random() - 0.5) * fontSize * 0.8,
            r: fontSize * (0.18 + Math.random() * 0.22),
            rot: Math.random() * Math.PI,
            age: 0,
          });
        }
        spawn -= 1;
      }
    }
    if (sparkles.length) {
      ctx.shadowColor = ink;
      ctx.shadowBlur = 8;
      for (let i = sparkles.length - 1; i >= 0; i--) {
        const sp = sparkles[i];
        sp.age += dt;
        const k = sp.age / SPARKLE_S;
        if (k >= 1) { sparkles.splice(i, 1); continue; }
        ctx.globalAlpha = Math.sin(Math.PI * k);
        drawSparkle(ctx, sp.x, sp.y, sp.r * (0.5 + 0.5 * Math.sin(Math.PI * k)), sp.rot + k * 0.6);
      }
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;

    raf = requestAnimationFrame(tick);
  }

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', layout);
    el.textContent = '';
  };
}
