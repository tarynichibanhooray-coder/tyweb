// Direct reference: the "NOISE_TYPE_WAVES" technical-sample print — a dense
// monospace wall of one repeated sentence with an open negative-space shape
// carved out of the middle, characters smearing where they meet its edge.
// Here the open space is a single line tracing a woman in profile, her
// face filling the frame and her shoulders running off the bottom. She is
// speaking or singing:
// her jaw opens and closes in syllables, her head lifts slightly with the
// voice, and thin wisps of breath leave her mouth, curling outward,
// rising and dissolving. Every column of characters keeps flowing downward at a
// slightly staggered phase, so rows ripple but stay readable.
import { createNoise2D } from 'simplex-noise';
import { trackPointer } from './util/pointer';

const HEIGHT = 640;
// Her size and position in px, kept the same as before; the canvas grew
// so there is about an inch of open text above her crown on a phone.
const FIG_PX = 478; // one figure unit
const FIG_TOP_PX = 140;
const ACCENT = '#d0623a';
const FLOW_ROWS_PER_SEC = 1.1;
const EDGE = 0.035; // band (in figure units) beside the line where characters smear
// Her outline is an open brush stroke: thin along the lit front of the
// face, swelling toward the back of the head and neck.
const LINE_THIN = 0.014;
const LINE_THICK = 0.05;
// Inside her, the text thins out toward the back, so she is lit from the
// front and falls into darkness behind (figure x where shading starts / its width).
const SHADE_FROM_X = 0.14;
const SHADE_WIDTH = 0.38;
const SHADE_MAX = 0.92; // fraction of characters gone at the darkest
// Hair, inside her outline: black space over the scalp, with a hairline
// across the top of the forehead, a sideburn, and hair wrapping around
// the ear (which stays text). [u, v] profile units, like OUTLINE.
const HAIR = [
  [0.6, -0.2], [0.4, 0.15], [0.3, 0.2], [0.22, 0.27], // hairline across the forehead
  [0.16, 0.36], [0.1, 0.48], [0.08, 0.6], // temple, sideburn
  [0.02, 0.62], [0.02, 0.52], [-0.06, 0.48], [-0.15, 0.53], // over the top of the ear
  [-0.17, 0.7], [-0.13, 0.84], // behind the ear
  [-0.2, 0.98], [-0.32, 1.1], [-0.8, 1.2], [-0.8, -0.2], // down to the nape
];
const EAR = [-0.04, 0.66, 0.075, 0.11]; // centre u, v and radii; text inside the hair
const HAIR_SOFT = 0.03; // figure units over which the hairline fades into skin
const ORIGIN_X = 0.4; // figure's x origin as a fraction of the width (room for her breath on the right)
const SYLLABLES_PER_SEC = 0.55; // pace of the jaw opening and closing
const PHRASES_PER_SEC = 0.25; // how often she moves between speaking and pausing
const PROFILE_SCALE = 0.5; // profile units -> figure units (her head fills the height)
const PROFILE_TOP = 0.03; // where the crown sits
const HEAD_PIVOT = [0.0, 1.05]; // (profile units) the head tilts around the top of the neck
const NECK_PIVOT = [-0.1, 1.32]; // (profile units) the neck sways from its base; shoulders stay still
const CHIN_LIFT = -0.08; // radians; her head rests slightly raised
const MOUTH = [0.45, 0.72]; // (profile units) between the lips
const PUFF_HZ = 6; // wisps of breath leaving the mouth per second
const PUFF_LIFE_S = 4; // long enough to cross the whole screen
const WISP_SEGMENTS = 6; // trail pieces per wisp
const WISP_STEP_S = 0.12; // how far back in its path each piece reaches
const DISTURB_PX = 90; // how far the pointer's disturbance reaches
const DISTURB_PUSH_PX = 26; // max sideways push for characters right at the pointer
const DISTURB_FALL_ROWS_PER_SEC = 6; // extra fall speed for columns under the pointer

// Her outline, facing right: [u, v, jaw]. u/v are profile units (crown at
// v 0, chin near v 0.92); jaw (0..1) is how much a point moves with the
// opening jaw. Front of the face first, then down the throat into her
// shoulders (running off the bottom), and up the nape to the back of the head.
const OUTLINE = [
  [0.0, 0.0, 0], [0.2, 0.03, 0], [0.34, 0.12, 0], [0.41, 0.25, 0], // crown, forehead
  [0.43, 0.37, 0], [0.415, 0.425, 0], // brow, bridge of the nose
  [0.45, 0.5, 0], [0.5, 0.58, 0], [0.505, 0.605, 0], [0.47, 0.635, 0], // nose
  [0.445, 0.655, 0], [0.46, 0.695, 0], // philtrum, upper lip
  [0.44, 0.72, 0.5], // between the lips
  [0.455, 0.75, 1], [0.425, 0.785, 1], // lower lip
  [0.45, 0.845, 1], [0.44, 0.9, 1], [0.375, 0.945, 1], // a fuller chin, in line with the lips
  [0.24, 0.965, 0.7], [0.16, 1.0, 0.3], // firm jawline, then a clean turn into the throat
  [0.15, 1.06, 0], [0.13, 1.17, 0], [0.16, 1.28, 0], // throat
  [0.32, 1.42, 0], [0.55, 1.55, 0], [0.7, 1.77, 0], [0.75, 2.5, 0], // collarbone, front shoulder
  [-1.1, 2.5, 0], [-1.0, 1.77, 0], [-0.75, 1.54, 0], [-0.45, 1.42, 0], // back shoulder
  [-0.34, 1.29, 0], [-0.32, 1.14, 0], // back of the neck
  [-0.35, 1.0, 0], [-0.45, 0.8, 0], [-0.48, 0.55, 0], [-0.42, 0.3, 0], [-0.3, 0.1, 0], [-0.15, 0.02, 0], // back of the head
];
const SUBDIV = 6; // spline samples per outline segment

function smin(a, b, k) {
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
  return b + (a - b) * h - k * h * (1 - h);
}

function capsule(x, y, ax, ay, bx, by, r) {
  const px = x - ax, py = y - ay, dx = bx - ax, dy = by - ay;
  const h = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - dx * h, py - dy * h) - r;
}

function smoothstep(p) {
  const c = Math.max(0, Math.min(1, p));
  return c * c * (3 - 2 * c);
}

// Rotates (x, y) around (px, py) by angle a.
function rotateAround(x, y, px, py, a) {
  const c = Math.cos(a), s = Math.sin(a);
  const dx = x - px, dy = y - py;
  return [px + dx * c - dy * s, py + dx * s + dy * c];
}

// How open the mouth is at time t (0..1), in uneven syllables grouped
// into phrases, with short pauses between them where her mouth rests
// closed.
function openAt(t, noise, voice) {
  const syl = (noise(7, t * SYLLABLES_PER_SEC) + 1) / 2;
  const speaking = smoothstep((noise(13, t * PHRASES_PER_SEC) + 0.5) / 0.2);
  return Math.min(1, smoothstep(syl) * speaking * (0.8 + 0.4 * voice) + 0.25 * voice);
}

// Profile units -> figure units, with the jaw open, the head tilted and
// the neck bent. The bend grows gradually up the neck, so it curves like
// a swan's rather than hinging.
function placePoint(u, v, jaw, open, tilt, bend) {
  const drop = jaw * open;
  let x = u - drop * 0.02;
  let y = v + drop * 0.07;
  const headWeight = smoothstep((1.25 - v) / 0.35);
  [x, y] = rotateAround(x, y, HEAD_PIVOT[0], HEAD_PIVOT[1], tilt * headWeight);
  const neckWeight = smoothstep((NECK_PIVOT[1] + 0.05 - v) / 0.45);
  [x, y] = rotateAround(x, y, NECK_PIVOT[0], NECK_PIVOT[1], bend * neckWeight);
  return [x * PROFILE_SCALE, PROFILE_TOP + y * PROFILE_SCALE];
}

// The pose at time t: her outline (a smooth closed polygon) and the wisps
// of air currently in flight. `voice` (0..1, from taps) makes her louder.
function voicePose(t, noise, voice, rightEdge) {
  const open = openAt(t, noise, voice);
  // Chin rests raised, lifting further when louder; the neck leans and
  // sways slowly forward and back.
  const tilt = CHIN_LIFT + 0.035 * Math.sin(2 * Math.PI * 0.12 * t) - 0.05 * open;
  const bend = 0.03 + 0.025 * Math.sin(2 * Math.PI * 0.07 * t) + 0.015 * noise(11, t * 0.2);

  // Closed Catmull-Rom through the outline, sampled into a polygon.
  const pts = OUTLINE.map(([u, v, jaw]) => placePoint(u, v, jaw, open, tilt, bend));
  const n = pts.length;
  const xs = [];
  const ys = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let k = 0; k < SUBDIV; k++) {
      const f = k / SUBDIV;
      for (const [out, c] of [[xs, 0], [ys, 1]]) {
        const a = p0[c], b = p1[c], cc = p2[c], d = p3[c];
        out.push(0.5 * (2 * b + (cc - a) * f + (2 * a - 5 * b + 4 * cc - d) * f * f + (3 * b - a - 3 * cc + d) * f * f * f));
      }
    }
  }
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];

  // Breath: thin wisps of air. Each leaves the mouth as strong as the voice
  // was at that moment and follows its own drifting, curling path all the
  // way across to the right edge of the screen (slowing a little as it
  // goes, rising a little); it's drawn as a short tapering trail of where
  // it has just been, so it reads as flowing air rather than blobs.
  const [mx, my] = placePoint(MOUTH[0], MOUTH[1], 0.5, open, tilt, bend);
  const segs = []; // [ax, ay, bx, by, r]
  const reach = Math.max(0.34, rightEdge - mx + 0.08); // just past the edge
  const EASE_END = 1 - Math.exp(-PUFF_LIFE_S * 0.6);
  const newest = Math.floor(t * PUFF_HZ);
  for (let i = newest; i > newest - Math.ceil(PUFF_LIFE_S * PUFF_HZ) - 1; i--) {
    const born = i / PUFF_HZ;
    const age = t - born;
    if (age < 0 || age > PUFF_LIFE_S) continue;
    const loud = openAt(born, noise, voice);
    if (loud < 0.15) continue; // no breath while the mouth is closed
    const dir = -0.06 + noise(i * 0.7, 1) * 0.45; // a wide fan
    const at = (a) => {
      const k = a / PUFF_LIFE_S;
      const dist = reach * (1 - Math.exp(-a * 0.6)) / EASE_END;
      const curl = (noise(i * 0.7, a * 0.7) * 0.08 + Math.sin(a * 3 + i) * 0.02) * k;
      return [
        mx + Math.cos(dir) * dist - Math.sin(dir) * curl,
        my + Math.sin(dir) * dist + Math.cos(dir) * curl - 0.015 * a * a,
      ];
    };
    const k = age / PUFF_LIFE_S;
    // Swells in at the mouth, holds as it travels, thins out only at the end.
    const strength = (0.5 + 0.5 * loud) * Math.min(1, k * 6) * Math.min(1, (1 - k) * 8);
    let prev = at(age);
    for (let j = 1; j <= WISP_SEGMENTS; j++) {
      const next = at(Math.max(0, age - j * WISP_STEP_S));
      const r = 0.022 * strength * (1 - (j - 1) / WISP_SEGMENTS);
      if (r > 0.002) segs.push([prev[0], prev[1], next[0], next[1], r]);
      prev = next;
    }
  }
  const wispBox = segs.length ? [
    Math.min(...segs.map((q) => Math.min(q[0], q[2]))), Math.min(...segs.map((q) => Math.min(q[1], q[3]))),
    Math.max(...segs.map((q) => Math.max(q[0], q[2]))), Math.max(...segs.map((q) => Math.max(q[1], q[3]))),
  ] : null;
  const hair = HAIR.map(([u, v]) => placePoint(u, v, 0, open, tilt, bend));
  const [ex, ey] = placePoint(EAR[0], EAR[1], 0, open, tilt, bend);
  return {
    xs, ys, box, segs, wispBox,
    hairXs: hair.map((q) => q[0]), hairYs: hair.map((q) => q[1]),
    ear: [ex, ey, EAR[2] * PROFILE_SCALE, EAR[3] * PROFILE_SCALE],
  };
}

// Signed distance to a closed polygon (Inigo Quilez's sdPolygon).
function polygon(x, y, xs, ys) {
  const n = xs.length;
  let d = (x - xs[0]) ** 2 + (y - ys[0]) ** 2;
  let s = 1;
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const ex = xs[j] - xs[i], ey = ys[j] - ys[i];
    const wx = x - xs[i], wy = y - ys[i];
    const h = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    const bx = wx - ex * h, by = wy - ey * h;
    d = Math.min(d, bx * bx + by * by);
    const c1 = y >= ys[i], c2 = y < ys[j], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}

// Signed distance to the figure (negative inside). x is in figure units
// from the figure's origin, y runs 0 (top) .. 1 (bottom). She faces right.
// `out.inside` is set to whether the point is inside her outline.
function figure(x, y, p, out) {
  // Far outside her bounding box the box distance is enough (and cheap).
  const [x0, y0, x1, y1] = p.box;
  const boxD = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
  let d = boxD;
  out.inside = false;
  if (boxD <= LINE_THICK + EDGE) {
    // The brush stroke along her outline is open; her face itself stays
    // text (shaded in the render loop).
    const polyD = polygon(x, y, p.xs, p.ys);
    out.inside = polyD < 0;
    if (out.inside) {
      // Hair: how much of the text is gone here (0 on skin, ~1 in the
      // hair), fading over a short band at the hairline.
      const hairD = polygon(x, y, p.hairXs, p.hairYs);
      const [ex, ey, erx, ery] = p.ear;
      const inEar = Math.hypot((x - ex) / erx, (y - ey) / ery) < 1;
      out.hair = inEar ? -1 : 0.96 * smoothstep(-hairD / HAIR_SOFT + 0.5); // -1: the ear, always text
    } else {
      out.hair = 0;
    }
    const back = smoothstep((SHADE_FROM_X - x) / SHADE_WIDTH);
    const width = LINE_THIN + (LINE_THICK - LINE_THIN) * back + 0.004 * Math.sin(y * 23);
    d = Math.abs(polyD) - width;
  }
  if (p.wispBox) {
    const [wx0, wy0, wx1, wy1] = p.wispBox;
    const wispBoxD = Math.hypot(Math.max(wx0 - x, 0, x - wx1), Math.max(wy0 - y, 0, y - wy1));
    if (wispBoxD < EDGE * 2) {
      for (const [ax, ay, bx, by, r] of p.segs) d = Math.min(d, capsule(x, y, ax, ay, bx, by, r));
    }
  }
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
  // makes her sing out louder for a moment.
  const pointer = trackPointer(el);
  const colBoost = []; // extra rows scrolled per column, accumulated
  let voice = 0; // 0..1, set by taps, fades back over a few seconds
  let lastTick = null;
  const hit = { inside: false, hair: 0 }; // reused per cell by figure()

  const start = performance.now();
  let raf = requestAnimationFrame(tick);

  function tick(now) {
    // rAF timestamps can be slightly earlier than performance.now() at mount;
    // clamp so time never runs backwards on the first frame.
    const tRaw = Math.max(0, (now - start) / 1000);
    const dt = lastTick === null ? 0 : Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    const p = pointer.sample();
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

    voice *= Math.exp(-dt * 0.8);
    const pose = voicePose(tRaw, noise, voice, (w * (1 - ORIGIN_X)) / FIG_PX);
    const tap = pointer.takeTap();
    if (tap && polygon((tap.x - w * ORIGIN_X) / FIG_PX, (tap.y - FIG_TOP_PX) / FIG_PX, pose.xs, pose.ys) < 0.02) {
      voice = 1;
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
      // Every column reads forward, left to right.
      const cc = c;

      for (let r = -1; r < rows; r++) {
        const y = (r + frac) * cellH;
        if (y < -cellH || y > h + cellH) continue;
        const k = r - Math.floor(scroll); // which text row this cell carries
        const ch = stream[((cc + k * 3) % L + L) % L];
        if (ch === ' ') continue;

        const fx = (cx - w * ORIGIN_X) / FIG_PX;
        const fy = (y - FIG_TOP_PX) / FIG_PX;
        const d = figure(fx, fy, pose, hit);
        if (d < 0) continue; // on her outline or breath: open space
        if (hit.inside) {
          // Shading: characters drop out toward the back of her head. The
          // threshold is fixed per character, so they stay put as they flow.
          const shade = hit.hair < 0 ? 0 : Math.max(hit.hair, SHADE_MAX * smoothstep((SHADE_FROM_X - fx) / SHADE_WIDTH));
          if (Math.abs(Math.sin(c * 12.9898 + k * 78.233) * 43758.5453) % 1 < shade) continue;
        }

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

// Her shape and pose, shared with the rain version (silhouetteRain.js).
export { voicePose, figure, polygon, HEIGHT, FIG_PX, FIG_TOP_PX, ORIGIN_X };
