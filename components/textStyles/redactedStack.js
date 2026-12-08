// Direct reference: Yuliia Savytska's "Square Typography Canvas" (brik.space)
// — a square-ish stack of serif text where every word, space and punctuation
// mark is covered by its own black bar. Here the bars lift one at a time in
// random order, peeled off like tape, until the whole sentence is unveiled
// within 15 seconds.
// Touch/cursor makes the stack wobble line by line, each line on its own
// spring with its own strength, so the motion is uneven.
import { trackPointer } from './util/pointer';

const PAPER = '#f4f1ea';
const INK = '#0a0a0a';
const REVEAL_START_MS = 800; // first bar lifts
const REVEAL_END_MS = 14_400; // last bar starts lifting (fully clear by 15s)
const FADE_MS = 900; // one bar's peel
const SEAM = 'inset -1px 0 0 rgba(255,255,255,0.22)';
// Three seconds after the last bar is gone, a marker draws them back on,
// line by line, left to right, like someone redacting by hand.
const REDRAW_START_MS = REVEAL_END_MS + FADE_MS + 3000;
const REDRAW_MS = 5000;
const HOLD_COVERED_MS = 1000; // fully redrawn, before the next reveal
const CYCLE_MS = REDRAW_START_MS + REDRAW_MS + HOLD_COVERED_MS;
const PEN_LIFT_PX = 60; // pause between lines, counted as extra stroke length

// Spring per line: stiffness, damping (low = wobbly), and pointer drive.
const SPRING_K = 90;
const SPRING_C = 3.5;
const DRIVE = 3;
const MAX_X = 40;
const TAP_KICK = 250; // px/sec
const TAP_STAGGER_MS = 40; // per line away from the tap

// Words (letters/digits/apostrophes), runs of spaces, and single
// punctuation marks are each their own token, so each gets its own bar.
function tokenize(text) {
  return text.match(/\s+|[\p{L}\p{N}\p{M}'’]+|[^\s\p{L}\p{N}\p{M}]/gu) || [];
}

export function mount(el, text) {
  el.textContent = '';
  el.style.position = 'relative';
  el.style.width = '100%';
  el.style.display = 'flex';
  el.style.justifyContent = 'center';

  const block = document.createElement('div');
  block.style.background = PAPER;
  block.style.padding = '0.6em';
  block.style.fontFamily = 'Georgia, "Times New Roman", serif';
  block.style.fontSize = '0.8em';
  block.style.lineHeight = '1.15';
  block.style.color = INK;
  block.style.textAlign = 'left';
  el.appendChild(block);

  // Measure every token on one unwrapped line first.
  const measureLine = document.createElement('div');
  measureLine.style.whiteSpace = 'nowrap';
  block.appendChild(measureLine);
  const tokens = tokenize(text || '...').map((str) => {
    const isSpace = /^\s+$/.test(str);
    const span = document.createElement('span');
    span.textContent = isSpace ? ' ' : str;
    span.style.display = 'inline-block';
    span.style.position = 'relative';
    // The bar is a strip of black tape over the token, with thin light
    // seams between bars as in the reference. It peels off rather than fades.
    const cover = document.createElement('span');
    cover.style.position = 'absolute';
    cover.style.inset = '0';
    cover.style.background = INK;
    cover.style.boxShadow = SEAM;
    cover.style.pointerEvents = 'none';
    span.appendChild(cover);
    // Marker stroke for the redraw: grows from the left, slightly uneven
    // edges and tilt so it reads as hand-drawn rather than a box.
    const marker = document.createElement('span');
    marker.style.position = 'absolute';
    marker.style.left = '-1px';
    marker.style.right = '-1px';
    marker.style.top = `${(-0.02 + Math.random() * 0.06).toFixed(3)}em`;
    marker.style.bottom = `${(-0.02 + Math.random() * 0.06).toFixed(3)}em`;
    marker.style.background = INK;
    marker.style.opacity = '0.96';
    marker.style.borderRadius = '1px';
    marker.style.transformOrigin = 'left center';
    marker.style.transform = `scaleX(0) rotate(${((Math.random() - 0.5) * 1.2).toFixed(2)}deg)`;
    marker.style.pointerEvents = 'none';
    span.appendChild(marker);
    measureLine.appendChild(span);
    return { span, cover, marker, isSpace, tilt: (Math.random() - 0.5) * 1.2 };
  });
  tokens.forEach((t) => { t.w = t.span.offsetWidth; });
  const lineH = measureLine.offsetHeight || 20;

  // Break only at spaces, so a word keeps its punctuation on the same line.
  const chunks = [];
  let chunk = null;
  tokens.forEach((t) => {
    if (t.isSpace) {
      chunks.push({ space: t });
      chunk = null;
    } else {
      if (!chunk) { chunk = { parts: [], w: 0 }; chunks.push(chunk); }
      chunk.parts.push(t);
      chunk.w += t.w;
    }
  });

  // Aim for a roughly square block, never narrower than the longest word
  // and never wider than the space available (shrinking the font if a
  // single word is too long to fit).
  const totalW = tokens.reduce((sum, t) => sum + t.w, 0);
  const longest = Math.max(1, ...chunks.filter((c) => c.parts).map((c) => c.w));
  const padPx = parseFloat(getComputedStyle(block).paddingLeft) || 0;
  const available = Math.max(120, (el.getBoundingClientRect().width || 400) - padPx * 2 - 8);
  const availableH = Math.max(160, window.innerHeight * 0.72);
  const aspect = available / availableH; // shape the block like the frame
  const fit = Math.min(1, available / longest);
  if (fit < 1) block.style.fontSize = `${0.8 * fit}em`;
  const lineWidth = Math.min(available, Math.max(longest, Math.sqrt(totalW * lineH * 1.4 * aspect))) / fit;

  const lines = [];
  let current = [];
  let currentW = 0;
  let pendingSpace = null;
  chunks.forEach((c) => {
    if (c.space) { if (current.length) pendingSpace = c.space; return; }
    const spaceW = pendingSpace ? pendingSpace.w : 0;
    if (current.length && currentW + spaceW + c.w > lineWidth) {
      lines.push(current);
      current = [];
      currentW = 0;
    } else if (pendingSpace) {
      current.push(pendingSpace);
      currentW += spaceW;
    }
    pendingSpace = null;
    current.push(...c.parts);
    currentW += c.w;
  });
  if (current.length) lines.push(current);

  measureLine.remove();
  const rowEls = [];
  const rows = lines.map((lineTokens) => {
    const row = document.createElement('div');
    row.style.whiteSpace = 'nowrap';
    row.style.marginBottom = '0.12em';
    row.style.transformOrigin = `${Math.random() < 0.5 ? 'left' : 'right'} center`;
    row.style.willChange = 'transform';
    lineTokens.forEach((t) => row.appendChild(t.span));
    block.appendChild(row);
    rowEls.push(row);
    return {
      el: row,
      x: 0,
      v: 0,
      gain: 0.4 + Math.random() * 1.2,
      sign: Math.random() < 0.5 ? -1 : 1,
      kickAt: null,
      kick: 0,
    };
  });

  // Grow the whole block (everything is in em) until it fills the frame.
  const grow = Math.min(available / Math.max(1, block.offsetWidth - padPx * 2),
    availableH / Math.max(1, block.offsetHeight));
  const baseEm = 0.8 * Math.min(1, fit);
  block.style.fontSize = `${(baseEm * grow * 0.98).toFixed(3)}em`;
  tokens.forEach((t) => { t.w = t.span.offsetWidth; });
  const rowH = rowEls[0] ? rowEls[0].offsetHeight : lineH;

  // Reveal schedule: every visible token (spaces dropped at line breaks are
  // no longer in the DOM) gets a random lift time in the window.
  const shown = lines.flat();
  // A fresh random order each cycle.
  function scheduleReveal() {
    const times = shown.map(() => REVEAL_START_MS + Math.random() * (REVEAL_END_MS - REVEAL_START_MS));
    times[Math.floor(Math.random() * times.length)] = REVEAL_END_MS; // the window is used in full
    shown.forEach((t, i) => { t.revealAt = times[i]; t.revealed = false; });
  }
  scheduleReveal();

  // Peel a bar like tape: one end lifts toward you, curls back over the
  // pinned end, then comes away. Each bar peels from a random side.
  function peel(t) {
    const s = Math.random() < 0.5 ? 1 : -1;
    const twist = (Math.random() - 0.5) * 10;
    t.cover.style.transformOrigin = s > 0 ? 'left center' : 'right center';
    t.peelAnim = t.cover.animate([
      { transform: 'perspective(300px) rotateY(0deg) rotateZ(0deg)', boxShadow: SEAM, opacity: 1 },
      { offset: 0.3, transform: `perspective(300px) rotateY(${-30 * s}deg) rotateZ(${twist * 0.3}deg) translateZ(4px)`, boxShadow: `${SEAM}, ${4 * s}px 5px 6px rgba(0,0,0,0.3)`, opacity: 1 },
      { offset: 0.75, transform: `perspective(300px) rotateY(${-120 * s}deg) rotateZ(${twist}deg) translate3d(0,-20%,24px)`, boxShadow: `${SEAM}, ${10 * s}px 12px 14px rgba(0,0,0,0.15)`, opacity: 1 },
      { transform: `perspective(300px) rotateY(${-165 * s}deg) rotateZ(${twist * 1.4}deg) translate3d(0,-45%,40px)`, boxShadow: SEAM, opacity: 0 },
    ], { duration: FADE_MS, easing: 'cubic-bezier(0.55, 0, 0.75, 1)', fill: 'forwards' });
  }

  // Redraw path: one continuous marker run through every line in reading
  // order, with a short pen lift between lines. Each token owns a stretch
  // [from, to] of that run, in px.
  let run = 0;
  lines.forEach((lineTokens, li) => {
    if (li > 0) run += PEN_LIFT_PX;
    lineTokens.forEach((t) => {
      t.drawFrom = run;
      run += t.w;
      t.drawTo = run;
      t.drawn = 0;
    });
  });
  const runTotal = Math.max(1, run);

  const pointer = trackPointer(el);
  let cycleStart = performance.now();
  let last = cycleStart;
  let raf = requestAnimationFrame(tick);

  // Start the next cycle: the marker strokes become the bars again (swapped
  // instantly, so nothing visibly changes), and the reveal begins anew.
  function restartCycle(now) {
    shown.forEach((t) => {
      if (t.peelAnim) { t.peelAnim.cancel(); t.peelAnim = null; }
      t.drawn = 0;
      t.marker.style.transform = `scaleX(0) rotate(${t.tilt.toFixed(2)}deg)`;
    });
    scheduleReveal();
    cycleStart = now;
  }

  function tick(now) {
    if (now - cycleStart >= CYCLE_MS) restartCycle(now);
    const elapsed = now - cycleStart;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    shown.forEach((t) => {
      if (!t.revealed && elapsed >= t.revealAt) {
        t.revealed = true;
        peel(t);
      }
    });

    if (elapsed >= REDRAW_START_MS) {
      // Eased over the whole run: the marker starts slow, speeds up, and
      // slows into the final stroke.
      const k = Math.min(1, (elapsed - REDRAW_START_MS) / REDRAW_MS);
      const pos = (k * k * (3 - 2 * k)) * runTotal;
      shown.forEach((t) => {
        const d = Math.max(0, Math.min(1, (pos - t.drawFrom) / Math.max(1, t.drawTo - t.drawFrom)));
        if (d !== t.drawn) {
          t.drawn = d;
          t.marker.style.transform = `scaleX(${d.toFixed(3)}) rotate(${t.tilt.toFixed(2)}deg)`;
        }
      });
    }

    const p = pointer.sample();
    const elRect = el.getBoundingClientRect();
    const tap = pointer.takeTap();
    rows.forEach((r, i) => {
      const rect = r.el.getBoundingClientRect();
      const cy = rect.top - elRect.top + rect.height / 2;
      const falloff = Math.exp(-(((cy - p.y) / (rowH * 2.5)) ** 2));
      if (tap) {
        // Ripples out from the tapped line, each line kicked its own way.
        const tapRow = rows.reduce((best, rr, j) => {
          const rc = rr.el.getBoundingClientRect();
          const d = Math.abs(rc.top - elRect.top + rc.height / 2 - tap.y);
          return d < best.d ? { j, d } : best;
        }, { j: 0, d: Infinity }).j;
        r.gain = 0.4 + Math.random() * 1.2;
        r.kickAt = now + Math.abs(i - tapRow) * TAP_STAGGER_MS;
        r.kick = (Math.random() < 0.5 ? -1 : 1) * TAP_KICK * r.gain;
      }
      if (r.kickAt !== null && now >= r.kickAt) {
        r.v += r.kick;
        r.kickAt = null;
      }
      const drive = (p.vx + p.vy * r.sign * 0.6) * p.presence * falloff * r.gain * DRIVE;
      const a = drive - SPRING_K * r.x - SPRING_C * r.v;
      r.v += a * dt;
      r.x = Math.max(-MAX_X, Math.min(MAX_X, r.x + r.v * dt));
      r.el.style.transform = `translateX(${r.x.toFixed(2)}px) rotate(${(r.x * 0.08).toFixed(3)}deg)`;
    });

    raf = requestAnimationFrame(tick);
  }

  return () => {
    cancelAnimationFrame(raf);
    tokens.forEach((t) => t.peelAnim && t.peelAnim.cancel());
    pointer.dispose();
    el.textContent = '';
  };
}
