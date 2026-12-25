// Draws small scenes, then redraws each frame in characters taken from the paper's own abstract.
const WORDS =
  "the dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder we propose a new simple network architecture the transformer based solely on attention mechanisms dispensing with recurrence and convolutions entirely ".replaceAll(
    " ",
    "",
  );
const FAINT = "  ..::--==++";
const PALE = "#e4e6ff";
const LINE = "#8d95f2";
const GREEN = "#a6dd9e";
const TEAL = "#7fdccf";
const AMBER = "#f0c77d";
const PINK = "#ffaca4";
const YELLOW = "#ffd34d";
const TAU = Math.PI * 2;

const clamp = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const span = (t, from, to) => ease((t - from) / (to - from));

function orb(g, x, y, r, color, alpha = 1) {
  if (r <= 0 || alpha <= 0) return;
  g.globalAlpha = alpha;
  const light = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  light.addColorStop(0, "#fff");
  light.addColorStop(0.22, color);
  light.addColorStop(1, `${color}80`);
  g.fillStyle = light;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.globalAlpha = 1;
}

function bar(g, x, y, w, h, color, alpha = 1) {
  if (w <= 0 || alpha <= 0) return;
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(x, y, w, h, Math.min(h, w) / 3);
  g.fill();
  g.globalAlpha = 1;
}

function curve(g, a, b, color, alpha, width = 1.1, upTo = 1) {
  if (alpha <= 0 || upTo <= 0) return;
  const mid = (a.x + b.x) / 2;
  g.globalAlpha = alpha;
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  for (let i = 0; i <= 24 * upTo; i++) {
    const p = along(a, b, i / 24, mid);
    g.lineTo(p.x, p.y);
  }
  g.stroke();
  g.globalAlpha = 1;
}

function along(a, b, t, mid = (a.x + b.x) / 2) {
  const u = 1 - t;
  return {
    x: u ** 3 * a.x + 3 * u * u * t * mid + 3 * u * t * t * mid + t ** 3 * b.x,
    y: u ** 3 * a.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t ** 3 * b.y,
  };
}

function page(g, x, y, w, h, alpha, fold = w * 0.24) {
  if (alpha <= 0) return;
  g.globalAlpha = alpha;
  const shade = g.createLinearGradient(x, y, x + w, y + h);
  shade.addColorStop(0, "#6f77ea");
  shade.addColorStop(1, "#3a43c6");
  g.fillStyle = shade;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + w - fold, y);
  g.lineTo(x + w, y + fold);
  g.lineTo(x + w, y + h);
  g.lineTo(x, y + h);
  g.closePath();
  g.fill();
  g.fillStyle = PALE;
  g.beginPath();
  g.moveTo(x + w - fold, y);
  g.lineTo(x + w, y + fold);
  g.lineTo(x + w - fold, y + fold);
  g.closePath();
  g.fill();
  g.globalAlpha = 1;
}

// Each point: place on the map (x, y, z), size, colour, the point it hangs from, and its line on the page.
const POINTS = [
  [0, 0, 0, 16, PALE, -1, 1],
  [-46, -20, 14, 12, TEAL, 0, 3],
  [44, -24, -16, 12, GREEN, 0, 5],
  [38, 25, 22, 12, AMBER, 0, 7],
  [-40, 26, -20, 11, PINK, 0, 9],
  [-72, -40, 0, 7, TEAL, 1, 2],
  [-76, -8, 26, 6.5, TEAL, 1, 4],
  [70, -44, 8, 7, GREEN, 2, 6],
  [78, -12, -24, 7, GREEN, 2, 5],
  [66, 46, 0, 7, AMBER, 3, 8],
  [10, 47, 30, 6, AMBER, 3, 7],
  [-68, 46, -8, 6.5, PINK, 4, 10],
];

const SCENES = {
  // The page's lines leave it, become points, turn as a map, and return.
  map(g, w, h, time) {
    const t = time % 16;
    const out = span(t, 2.6, 5.6) * (1 - span(t, 13, 15.4));
    const s = Math.min(w / 188, h / 118);
    const cx = w / 2;
    const cy = h / 2;
    const pw = 82 * s;
    const ph = 108 * s;
    const px = cx - pw / 2;
    const py = cy - ph / 2;
    page(g, px, py, pw, ph, 1 - out);
    for (let i = 0; i < 12; i++) {
      const wide = [0.5, 0.78, 0.7, 0.8, 0.62, 0.78, 0.74, 0.8, 0.5, 0.76, 0.8, 0.4][i];
      bar(
        g,
        px + pw * 0.1,
        py + ph * (0.14 + i * 0.066),
        pw * wide * (i < 3 ? 0.8 : 1),
        2.7 * s,
        PALE,
        (1 - out) * 0.85,
      );
    }
    const turn = Math.sin(time * 0.35) * 0.55;
    const spots = POINTS.map(([x, y, z, r, color, up, line], i) => {
      const k = ease(clamp(out * 1.7 - i * 0.055));
      const far = z * Math.cos(turn) - x * Math.sin(turn);
      const deep = 220 / (220 - far);
      const bob = Math.sin(time * 1.1 + i * 1.7) * 1.2;
      return {
        x: mix(px + pw * 0.45, cx + (x * Math.cos(turn) + z * Math.sin(turn)) * deep * s, k),
        y: mix(py + ph * (0.14 + line * 0.066), cy + (y + bob) * deep * s, k),
        r: r * deep * s,
        far,
        color,
        up,
        k,
      };
    });
    const linked = span(out, 0.75, 1);
    for (const [i, p] of spots.entries()) {
      if (p.up < 0) continue;
      const from = spots[p.up];
      curve(g, from, p, LINE, linked, 1.5 * s, linked);
      const dot = along(p, from, (time * 0.3 + i * 0.17) % 1);
      if (linked === 1) orb(g, dot.x, dot.y, 1.7 * s, YELLOW);
    }
    for (const p of [...spots].sort((a, b) => a.far - b.far)) {
      const lit = span(t, 1, 2.4) * (1 - p.k);
      bar(
        g,
        mix(px + pw * 0.1, p.x, p.k),
        p.y - 1.4 * s,
        pw * 0.78 * (1 - p.k),
        3.4 * s,
        p.color,
        lit,
      );
      orb(g, p.x, p.y, p.r * p.k, p.color);
    }
  },

  // Points travel along the arrows from method to evidence to claim.
  argument(g, w, h, time) {
    const s = h / 60;
    const col = [0.13, 0.4, 0.66].map((x) => x * w);
    const rows = [
      [18, 30, 42],
      [10, 23, 36, 49],
      [14, 30, 46],
    ];
    const colors = [AMBER, GREEN, TEAL];
    const thesis = { x: w * 0.885, y: 30 * s };
    const at = (c, r) => ({ x: col[c], y: rows[c][r] * s });
    const links = [
      [at(0, 0), at(1, 0)],
      [at(0, 0), at(1, 1)],
      [at(0, 1), at(1, 1)],
      [at(0, 2), at(1, 2)],
      [at(0, 2), at(1, 3)],
      [at(1, 0), at(2, 0)],
      [at(1, 1), at(2, 0)],
      [at(1, 1), at(2, 1)],
      [at(1, 2), at(2, 1)],
      [at(1, 3), at(2, 2)],
      [at(2, 0), thesis],
      [at(2, 1), thesis],
      [at(2, 2), thesis],
    ];
    for (const [i, [a, b]] of links.entries()) {
      curve(g, a, b, LINE, 0.75, 1.1 * s);
      const p = along(a, b, (time * 0.35 + i * 0.29) % 1);
      orb(g, p.x, p.y, 1.8 * s, YELLOW);
    }
    for (let c = 0; c < 3; c++)
      for (let r = 0; r < rows[c].length; r++) {
        const p = at(c, r);
        const glow = 0.72 + 0.28 * Math.sin(time * 1.4 - c * 1.5 + r);
        bar(g, p.x - w * 0.075, p.y - 3.6 * s, w * 0.15, 7.2 * s, colors[c], glow);
      }
    orb(g, thesis.x, thesis.y, (8.5 + Math.sin(time * 1.4)) * s, PALE);
  },

  // Each number in the answer lights the sentence it cites.
  chat(g, w, h, time) {
    const s = h / 60;
    const turn = Math.floor(time / 3) % 3;
    const k = time % 3;
    page(g, w * 0.05, 4 * s, w * 0.42, 52 * s, 1, 9 * s);
    const lines = [
      [1, 2],
      [4, 5],
      [7, 8],
    ][turn];
    for (let i = 0; i < 10; i++) {
      const on = lines.includes(i);
      const wide = w * (i % 3 === 2 ? 0.24 : i === 0 ? 0.24 : 0.34);
      bar(g, w * 0.09, (10 + i * 4.4) * s, wide, 2.3 * s, PALE, 0.6);
      if (on) bar(g, w * 0.09, (9.6 + i * 4.4) * s, wide * span(k, 0.9, 1.5), 3.2 * s, YELLOW);
    }
    for (let i = 0; i < 9; i++)
      bar(
        g,
        w * 0.62,
        (8 + i * 5) * s,
        w * [0.3, 0.33, 0.2, 0.32, 0.28, 0.18, 0.33, 0.3, 0.14][i],
        2 * s,
        LINE,
        0.85,
      );
    for (let i = 0; i < 3; i++) {
      const spot = { x: w * (0.62 + [0.24, 0.22, 0.18][i]), y: (19 + i * 15) * s };
      const on = i === turn;
      if (on)
        curve(
          g,
          spot,
          { x: w * 0.44, y: (12 + lines[0] * 4.4) * s },
          YELLOW,
          1,
          1.2 * s,
          span(k, 0.2, 0.9),
        );
      orb(g, spot.x, spot.y, (on ? 4 : 2.8) * s, on ? YELLOW : PALE);
    }
  },

  // The missing words drop into the sentence, then the next card comes.
  cards(g, w, h, time) {
    const s = h / 60;
    const k = time % 5;
    const away = span(k, 4.3, 5);
    page(g, w * 0.26, 7 * s, w * 0.56, 50 * s, 0.35, 9 * s);
    const x = w * 0.2 - away * w * 0.9;
    page(g, x, 4 * s, w * 0.56, 50 * s, 1, 9 * s);
    const line = (i, from, wide) =>
      bar(g, x + w * from, (14 + i * 8) * s, w * wide, 3.2 * s, PALE, 0.85);
    line(0, 0.05, 0.34);
    line(1, 0.05, 0.12);
    line(1, 0.35, 0.15);
    line(2, 0.05, 0.42);
    line(3, 0.05, 0.26);
    const drop = span(k, 0.8, 1.7);
    bar(g, x + w * 0.19, 20.6 * s, w * 0.14, 5.6 * s, "#1a2399");
    bar(g, x + w * 0.19, mix(-9, 21, drop) * s, w * 0.14, 5 * s, GREEN);
    const tick = span(k, 1.9, 2.5);
    if (tick > 0) {
      orb(g, x + w * 0.44, 44 * s, 8 * s * tick, GREEN);
      g.strokeStyle = "#08129a";
      g.lineWidth = 2.4 * s;
      g.beginPath();
      g.moveTo(x + w * 0.44 - 4 * s, 44 * s);
      g.lineTo(x + w * 0.44 - 1 * s, 47.4 * s);
      if (tick > 0.6) g.lineTo(x + w * 0.44 + 4.5 * s, 40.5 * s);
      g.stroke();
    }
  },

  // A question passes over the shelf; the papers that answer it rise and are joined.
  library(g, w, h, time) {
    const s = h / 60;
    const k = time % 7;
    const chosen = [
      [1, 7],
      [4, 8],
      [0, 5],
    ][Math.floor(time / 7) % 3];
    const up = span(k, 2, 2.8) * (1 - span(k, 6, 6.8));
    const spots = [];
    for (let i = 0; i < 10; i++) {
      const hit = chosen.includes(i);
      const x = w * (0.045 + (i % 5) * 0.188);
      const y = (5 + Math.floor(i / 5) * 28) * s - (hit ? up * 2.5 * s : 0);
      const wave = Math.exp(-(((k / 2.2) * w * 1.2 - x - w * 0.08) ** 2) / (w * w * 0.012));
      page(g, x, y, w * 0.155, 23 * s, hit ? 1 : 0.62 - up * 0.36 + wave * 0.5, 4.5 * s);
      for (let j = 0; j < 4; j++)
        bar(
          g,
          x + w * 0.02,
          y + (6 + j * 4) * s,
          w * (j === 3 ? 0.06 : 0.11),
          1.9 * s,
          hit && up > 0.3 ? GREEN : PALE,
          hit ? 0.95 : 0.5 - up * 0.3 + wave * 0.5,
        );
      spots.push({ x: x + w * 0.078, y: y + 11 * s });
    }
    const [a, b] = chosen.map((i) => spots[i]);
    curve(g, a, b, YELLOW, up, 1.6 * s, span(k, 2.8, 3.6));
    if (up > 0) for (const p of [a, b]) orb(g, p.x, p.y, 3.6 * s * up, YELLOW);
  },
};

const still = matchMedia("(prefers-reduced-motion: reduce)");
const pictures = [];
let paused = still.matches;

function picture(canvas) {
  const scene = SCENES[canvas.dataset.scene];
  const out = canvas.getContext("2d");
  const small = document.createElement("canvas");
  const g = small.getContext("2d", { willReadFrequently: true });
  const self = { canvas, seen: false, cols: 0, rows: 0 };
  let cw = 0;
  let ch = 0;

  self.size = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ch = Math.max(6.6, Math.min(11, Math.sqrt((w * h) / 7600)));
    cw = ch * 0.62;
    self.cols = Math.ceil(w / cw);
    self.rows = Math.ceil(h / ch);
    small.width = self.cols;
    small.height = self.rows * 2;
    out.setTransform(dpr, 0, 0, dpr, 0, 0);
    out.font = `500 ${ch * 1.02}px "Plex Mono", ui-monospace, monospace`;
    out.textBaseline = "top";
  };

  self.draw = (time) => {
    const { cols, rows } = self;
    if (!cols) return;
    // Two samples a row, so a sample is nearly as wide as it is tall.
    g.setTransform(1, 0, 0, (2 * cw) / ch, 0, 0);
    g.clearRect(0, 0, cols, rows * 2 * ch);
    scene(g, cols, (rows * ch) / cw, time);
    const px = g.getImageData(0, 0, cols, rows * 2).data;
    out.clearRect(0, 0, canvas.width, canvas.height);
    let word = 0;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const i = (y * 2 * cols + x) * 4;
        const j = i + cols * 4;
        const alpha = (px[i + 3] + px[j + 3]) / 510;
        word++;
        if (alpha < 0.06) continue;
        const top = px[i + 3] >= px[j + 3] ? i : j;
        const [r, gr, b] = [px[top], px[top + 1], px[top + 2]];
        const light = ((r * 0.3 + gr * 0.55 + b * 0.15) / 255) * alpha;
        const mark =
          light > 0.42
            ? WORDS[word % WORDS.length]
            : FAINT[Math.min(FAINT.length - 1, Math.floor(light * 28))];
        if (mark === " ") continue;
        const lift = 1 + (1 - alpha) * 0.3;
        out.fillStyle = `rgb(${r * lift} ${gr * lift} ${b * lift})`;
        out.globalAlpha = Math.min(1, 0.45 + light * 0.75);
        out.fillText(light > 0.86 ? mark.toUpperCase() : mark, x * cw, y * ch);
      }
    out.globalAlpha = 1;
  };

  new ResizeObserver(() => {
    self.size();
    self.draw(clock || START);
  }).observe(canvas);
  new IntersectionObserver(([e]) => {
    self.seen = e.isIntersecting;
  }).observe(canvas);
  return self;
}

// A still frame shows each scene part-way, when it is easiest to read.
const START = 9.2;
let clock = START;
let last = 0;

function tick(now) {
  if (now - last > 45) {
    if (!paused) {
      clock += Math.min(now - last, 100) / 1000;
      for (const p of pictures) if (p.seen) p.draw(clock);
    }
    last = now;
  }
  requestAnimationFrame(tick);
}

const stop = document.getElementById("pause");
function setPaused(value) {
  paused = value;
  stop.textContent = paused ? "Play animations" : "Pause animations";
}
stop.addEventListener("click", () => setPaused(!paused));
still.addEventListener("change", () => setPaused(still.matches));

document.fonts.load('500 12px "Plex Mono"').finally(() => {
  for (const c of document.querySelectorAll("canvas[data-scene]")) pictures.push(picture(c));
  stop.hidden = false;
  setPaused(paused);
  requestAnimationFrame(tick);
});

for (const button of document.querySelectorAll(".swap")) {
  button.hidden = false;
  button.addEventListener("click", () => {
    const shot = button.closest("figure").classList.toggle("shot");
    button.textContent = shot ? "Show the drawing" : "See it in the app";
  });
}
document.documentElement.classList.add("drawn");
