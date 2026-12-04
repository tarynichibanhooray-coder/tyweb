// Direct reference: the "NOISE_TYPE_WAVES" technical-sample print — a dense
// monospace wall of one repeated sentence (left half reading forward, right
// half mirrored back toward the centre) with an open negative-space shape
// carved out of the middle, characters smearing where they meet its edge.
// Here the carved-out shape is a woman's silhouette dancing continuously,
// belly-dance style — hip circles, counter-moving shoulders, a head slide
// and snake arms flowing through a loop of shapes, never stopping — while
// every column of characters keeps flowing downward at a slightly
// staggered phase, so rows ripple but stay readable.
import { createNoise2D } from 'simplex-noise';
import { trackPointer } from './util/pointer';

const HEIGHT = 520;
const ACCENT = '#d0623a';
const FLOW_ROWS_PER_SEC = 1.1;
const EDGE = 0.035; // band (in figure units) outside the silhouette where characters smear
const HIP_CIRCLE_HZ = 0.55; // hip circles per second
const ARM_SHAPES_PER_SEC = 0.33; // how quickly the arms flow from shape to shape
const DISTURB_PX = 90; // how far the pointer's disturbance reaches
const DISTURB_PUSH_PX = 26; // max sideways push for characters right at the pointer
const DISTURB_FALL_ROWS_PER_SEC = 6; // extra fall speed for columns under the pointer

// Arm shapes the dance flows through, in order, on a closed spline (no
// stopping at any of them). Elbow/hand positions in figure units, relative
// to shoulders at x ±0.15, y 0.31 (the dance shifts them sideways).
const ARM_SHAPES = [
  { lE: [-0.22, 0.2], lH: [-0.07, 0.06], rE: [0.22, 0.2], rH: [0.07, 0.06] }, // framed overhead
  { lE: [-0.29, 0.3], lH: [-0.42, 0.22], rE: [0.29, 0.34], rH: [0.42, 0.42] }, // wave out to the sides
  { lE: [-0.24, 0.2], lH: [-0.2, 0.05], rE: [0.27, 0.44], rH: [0.16, 0.55] }, // left up, right at hip
  { lE: [-0.25, 0.24], lH: [-0.08, 0.13], rE: [0.3, 0.31], rH: [0.43, 0.25] }, // framing the head
  { lE: [-0.27, 0.44], lH: [-0.16, 0.55], rE: [0.24, 0.2], rH: [0.2, 0.05] }, // right up, left at hip
  { lE: [-0.28, 0.38], lH: [-0.41, 0.45], rE: [0.28, 0.38], rH: [0.41, 0.45] }, // low and open
];

// Closed Catmull-Rom through ARM_SHAPES at phase u (1 = one shape), so
// the arms pass through each shape with momentum instead of easing to a stop.
function armsAt(u) {
  const n = ARM_SHAPES.length;
  const i = Math.floor(u);
  const f = u - i;
  const at = (k) => ARM_SHAPES[((i + k) % n + n) % n];
  const [p0, p1, p2, p3] = [at(-1), at(0), at(1), at(2)];
  const out = {};
  for (const key of Object.keys(p1)) {
    out[key] = [0, 1].map((c) => {
      const a = p0[key][c], b = p1[key][c], cc = p2[key][c], d = p3[key][c];
      return 0.5 * (2 * b + (cc - a) * f + (2 * a - 5 * b + 4 * cc - d) * f * f + (3 * b - a - 3 * cc + d) * f * f * f);
    });
  }
  return out;
}

// The whole dance at time t (seconds). Hips trace a circle — side shift
// with the lift a quarter-cycle ahead — over planted feet; shoulders
// counter-move a little; the head slides; the hands ripple (snake arms).
function dancePose(t, armPhase) {
  const w = 2 * Math.PI * HIP_CIRCLE_HZ * t;
  const hipX = 0.055 * Math.sin(w);
  const lift = 0.022 * Math.cos(w); // > 0: left hip up
  const shoulderX = -0.015 * Math.sin(w);
  const headX = shoulderX + 0.022 * Math.sin(2 * Math.PI * 0.35 * t);

  const arms = armsAt(armPhase);
  const ripple = (side, amt) => [
    amt * 0.7 * Math.cos(2 * Math.PI * 0.8 * t + side),
    amt * Math.sin(2 * Math.PI * 0.8 * t + side),
  ];
  const shift = (pt, [dx, dy]) => [pt[0] + shoulderX + dx, pt[1] + dy];
  const liftL = Math.max(0, lift) / 0.022; // 0..1, bend in the raised hip's knee
  const liftR = Math.max(0, -lift) / 0.022;

  return {
    shoulderX,
    hipX,
    headX,
    hipY: [0.62 - lift, 0.62 + lift], // [left, right]
    joints: {
      lE: shift(arms.lE, ripple(0, 0.012)),
      lH: shift(arms.lH, ripple(0.8, 0.022)),
      rE: shift(arms.rE, ripple(Math.PI, 0.012)),
      rH: shift(arms.rH, ripple(Math.PI + 0.8, 0.022)),
      lK: [-0.08 + hipX * 0.5 + 0.035 * liftL, 0.79],
      lA: [-0.085, 0.96],
      rK: [0.08 + hipX * 0.5 - 0.035 * liftR, 0.79],
      rA: [0.085, 0.96],
    },
  };
}

function smin(a, b, k) {
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
  return b + (a - b) * h - k * h * (1 - h);
}

function circle(x, y, cx, cy, r) {
  return Math.hypot(x - cx, y - cy) - r;
}

function ellipse(x, y, cx, cy, rx, ry) {
  // Approximate distance, good enough near the boundary.
  const k = Math.hypot((x - cx) / rx, (y - cy) / ry);
  return (k - 1) * Math.min(rx, ry);
}

// Capsule whose radius tapers from r1 at a to r2 at b (Inigo Quilez's
// round cone, in 2D) — used for the limbs so thighs narrow to ankles.
function roundCone(x, y, ax, ay, bx, by, r1, r2) {
  const bax = bx - ax, bay = by - ay;
  const l2 = bax * bax + bay * bay;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = x - ax, pay = y - ay;
  const yy = pax * bax + pay * bay;
  const z = yy - l2;
  const qx = pax * l2 - bax * yy, qy = pay * l2 - bay * yy;
  const x2 = qx * qx + qy * qy;
  const y2 = yy * yy * l2;
  const z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
}

function capsule(x, y, ax, ay, bx, by, r) {
  const px = x - ax, py = y - ay, dx = bx - ax, dy = by - ay;
  const h = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * h, py - dy * h) - r;
}

// Signed distance to the figure (negative inside). x is centred on the
// figure in height units, y runs 0 (top) .. 1 (bottom). `p` is the pose.
function figure(x, y, p) {
  // Body: a half-width profile down a spine that bends from the shoulders'
  // position to the hips' (so the hips can move under a steadier chest).
  const bendS = Math.max(0, Math.min(1, (y - 0.31) / 0.31));
  const spineX = p.shoulderX + (p.hipX - p.shoulderX) * bendS * bendS * (3 - 2 * bendS);
  const prof = [
    [0.27, 0.0], [0.29, 0.045], [0.31, 0.16], [0.4, 0.13], [0.49, 0.095],
    [0.6, 0.145 + p.hip], [0.65, 0.14 + p.hip],
  ];
  let body = Infinity;
  if (y >= prof[0][0] && y <= prof[prof.length - 1][0]) {
    let i = 0;
    while (y > prof[i + 1][0]) i++;
    const [y0, w0] = prof[i];
    const [y1, w1] = prof[i + 1];
    const s = (y - y0) / (y1 - y0);
    const hw = w0 + (w1 - w0) * s * s * (3 - 2 * s);
    body = Math.abs(x - spineX) - hw;
  } else {
    const [edgeY, edgeW] = y < prof[0][0] ? prof[0] : prof[prof.length - 1];
    body = Math.max(Math.abs(y - edgeY), Math.abs(x - spineX) - edgeW);
  }

  const headX = p.headX;
  const head = ellipse(x, y, headX, 0.14, 0.062, 0.078);
  const neck = capsule(x, y, headX * 0.6 + p.shoulderX * 0.4, 0.2, p.shoulderX, 0.29, 0.03);
  // Long hair falling behind the head, swinging with the pose.
  const hair = capsule(x, y, headX + 0.01, 0.12, headX + p.hair, 0.36, 0.06);

  // Arms: shoulder -> elbow -> hand, from the current dance pose.
  const sh = 0.31;
  const { lE, lH, rE, rH, lK, lA, rK, rA } = p.joints;
  const armL = Math.min(
    capsule(x, y, -0.15 + p.shoulderX, sh, lE[0], lE[1], 0.032),
    capsule(x, y, lE[0], lE[1], lH[0], lH[1], 0.027),
  );
  const armR = Math.min(
    capsule(x, y, 0.15 + p.shoulderX, sh, rE[0], rE[1], 0.032),
    capsule(x, y, rE[0], rE[1], rH[0], rH[1], 0.027),
  );

  // Legs: hip -> knee -> ankle, tapering; hip joints ride the hip circle.
  const legs = [[-1, lK, lA, p.hipY[0]], [1, rK, rA, p.hipY[1]]].map(([side, knee, ankle, hipY]) => Math.min(
    roundCone(x, y, side * 0.075 + p.hipX, hipY, knee[0], knee[1], 0.07, 0.047),
    roundCone(x, y, knee[0], knee[1], ankle[0], ankle[1], 0.047, 0.026),
  ));

  let d = smin(body, neck, 0.03);
  d = smin(d, legs[0], 0.03);
  d = smin(d, legs[1], 0.03);
  d = smin(d, head, 0.02);
  d = smin(d, hair, 0.04);
  d = smin(d, armL, 0.025);
  d = smin(d, armR, 0.025);
  return d;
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

  const stream = `${(text || '...').trim() || '...'} `;
  const L = stream.length;
  const ink = getComputedStyle(el).color || '#fff';
  const noise = createNoise2D();

  function resize() {
    const rect = el.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, rect.width) * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  // Pointer interaction: characters near the cursor/finger get pushed aside
  // and their columns fall faster, like a hand in the stream; tapping her
  // makes her arms flow on to their next shape.
  const pointer = trackPointer(el);
  const colBoost = []; // extra rows scrolled per column, accumulated
  let armBoostTarget = 0; // extra arm-shape steps requested by taps
  let armBoost = 0; // eased toward the target so taps never jump
  let lastTick = null;

  const start = performance.now();
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    // rAF timestamps can be slightly earlier than performance.now() at mount;
    // clamp so time never runs backwards on the first frame.
    const tRaw = Math.max(0, (now - start) / 1000);
    const dt = lastTick === null ? 0 : Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    const p = pointer.sample();
    const t = tRaw * 0.08;
    const w = Math.max(1, el.getBoundingClientRect().width);
    const h = HEIGHT;
    ctx.clearRect(0, 0, w, h);

    const fontSize = Math.max(8, Math.min(13, w / 58));
    const cellW = fontSize * 0.62;
    const cellH = fontSize * 1.15;
    const cols = Math.floor(w / cellW);
    const rows = Math.ceil(h / cellH) + 1;
    const xPad = (w - cols * cellW) / 2;
    ctx.font = `500 ${fontSize}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Continuous dance; hip width breathes slightly and the hair swings
    // against the hips.
    const figScale = 0.92; // figure height as a fraction of the canvas
    const figTop = (1 - figScale) / 2;
    armBoost += (armBoostTarget - armBoost) * (1 - Math.exp(-dt * 2.5));
    const dance = dancePose(tRaw, tRaw * ARM_SHAPES_PER_SEC + armBoost);
    const pose = {
      ...dance,
      hip: noise(2, t) * 0.03,
      hair: -dance.hipX * 0.8 + noise(5, t * 1.3) * 0.04,
    };
    const tap = pointer.takeTap();
    if (tap && figure((tap.x - w / 2) / (h * figScale), (tap.y / h - figTop) / figScale, pose) < 0.02) {
      armBoostTarget += 1;
    }

    for (let c = 0; c < cols; c++) {
      // Each column falls at the same speed but a staggered phase, so rows
      // ripple instead of moving as one rigid block.
      const stagger = (noise(c * 0.13, 50) + 1) * 0.45;
      const cx = xPad + (c + 0.5) * cellW;
      // Columns near the pointer fall faster; the extra distance is kept,
      // so the stream just moves on rather than snapping back.
      const colNear = Math.max(0, 1 - Math.abs(cx - p.x) / DISTURB_PX);
      colBoost[c] = (colBoost[c] || 0) + dt * DISTURB_FALL_ROWS_PER_SEC * colNear * colNear * p.presence;
      const scroll = tRaw * FLOW_ROWS_PER_SEC + stagger + colBoost[c];
      const frac = scroll % 1;
      const mirrored = c >= cols / 2;
      const cc = mirrored ? cols - 1 - c : c;

      for (let r = -1; r < rows; r++) {
        const y = (r + frac) * cellH;
        if (y < -cellH || y > h + cellH) continue;
        const k = r - Math.floor(scroll); // which text row this cell carries
        const ch = stream[((cc + k * 3) % L + L) % L];
        if (ch === ' ') continue;

        const fx = (cx - w / 2) / (h * figScale);
        const fy = (y / h - figTop) / figScale;
        const d = figure(fx, fy, pose);
        if (d < 0) continue; // inside the silhouette: open space

        const accentRow = ((k % 9) + 9) % 9 === 4;
        ctx.fillStyle = accentRow ? ACCENT : ink;
        // Pushed sideways away from the pointer (drawing only — the
        // silhouette test above uses the undisturbed position).
        const near = Math.max(0, 1 - Math.hypot(cx - p.x, y - p.y) / DISTURB_PX);
        const dx = Math.sign(cx - p.x || 1) * DISTURB_PUSH_PX * near * near * p.presence;
        const drawX = cx + dx;
        if (d < EDGE) {
          // Smear: characters at the edge stretch vertically and fade, like
          // ink dragged along the contour.
          const e = 1 - d / EDGE;
          ctx.globalAlpha = 0.35 + 0.5 * (1 - e);
          ctx.save();
          ctx.translate(drawX, y);
          ctx.scale(1, 1 + e * 1.6);
          ctx.fillText(ch, 0, 0);
          ctx.restore();
        } else {
          ctx.globalAlpha = accentRow ? 0.9 : 0.85;
          ctx.fillText(ch, drawX, y);
        }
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
