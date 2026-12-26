// Wallpaper drawn in characters: map contours, lines of text, ripples and pages, spelt with a paper's abstract.
const WORDS =
  "the dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder we propose a new simple network architecture the transformer based solely on attention mechanisms dispensing with recurrence and convolutions entirely ".replaceAll(
    " ",
    "",
  );
const FAINT = " .·:-=+";
const LEVELS = 10;

const clamp = (x) => Math.min(1, Math.max(0, x));
const pointer = { x: 0, y: 0, on: 0, canvas: null };

/** How near a point is to a contour of `f`, whatever the slope there. */
function contour(f, x, y, width = 6.5) {
  const v = f(x, y);
  const slope = Math.hypot(f(x + 6, y) - v, f(x, y + 6) - v) / 6;
  const away = Math.abs(v - Math.round(v)) / Math.max(slope, 1e-4);
  return clamp(1.35 - away / width) * (Math.round(v) % 4 === 0 ? 1 : 0.62);
}

/** A steady number from 0 to 1 for a pair of whole numbers. */
const dice = (a, b) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5;
  return n - Math.floor(n);
};

// Each field gives the strength, 0 to 1, of the character at a point in pixels.
const FIELDS = {
  terrain(x, y, t, _w, _h, bump) {
    const height = (a, b) =>
      1.5 * Math.sin(a * 0.0046 + t * 0.06) +
      1.4 * Math.sin(b * 0.0064 - t * 0.05 + 1.4 * Math.sin(a * 0.0027)) +
      0.9 * Math.sin((a + b) * 0.0051 + t * 0.08) +
      0.6 * Math.sin((a - b * 1.4) * 0.0083 - t * 0.05) +
      bump(a, b);
    return contour((a, b) => height(a, b) * 1.15, x, y);
  },

  // Every stream runs right, to one conclusion.
  streams(x, y, t, w, h) {
    const far = 1 - x / w;
    const spread = 0.12 + 0.88 * far * far * (3 - 2 * far);
    const lane = ((y - h / 2) / (h * spread)) * 11 + Math.sin(x * 0.008 + t * 0.3) * 0.5 * far;
    const near = Math.abs(lane - Math.round(lane)) * ((h * spread) / 11);
    const pulse = (x / w) * 3 - t * 0.35 + dice(Math.round(lane), 3) * 5;
    const beat = Math.exp(-(((pulse - Math.floor(pulse) - 0.5) * 7) ** 2));
    return clamp(1.3 - near / 5.5) * (0.4 + 0.6 * beat);
  },

  rings(x, y, t, w, h) {
    const from = [
      [w * 0.12, h * 0.8, 0],
      [w * 0.95, h * 0.18, 9],
    ];
    let most = 0;
    for (const [a, b, turn] of from) {
      const away = Math.hypot(x - a, y - b);
      const v = away / 46 - t * 0.45 + turn;
      const near = Math.abs(v - Math.round(v)) * 46;
      most = Math.max(most, clamp(1.25 - near / 7) * Math.exp(-away / (w * 0.5)));
    }
    return most;
  },

  // Paragraphs, with a reader's highlight passing along a line here and there.
  lines(x, y, t) {
    const row = Math.floor(y / 27);
    const across = x / 330;
    const column = Math.floor(across);
    if (y - row * 27 > 9 || across - column > 0.88 || row % 7 === 6) return 0;
    const end = row % 7 === 5 ? 0.3 + dice(row, column) * 0.4 : 0.82 + dice(row, column) * 0.06;
    if (across - column > end) return 0;
    const turn = t * 0.12 + dice(row, column + 9) * 6;
    const read = (turn - Math.floor(turn)) * 3;
    const lit = Math.floor(turn) % 3 === 0 && across - column < read ? clamp(2.6 - read) : 0;
    return 0.36 + 0.64 * lit;
  },

  pages(x, y, t, w) {
    const wide = 132;
    const tall = 172;
    const up = y + t * 5;
    const [i, j] = [Math.floor(x / wide), Math.floor(up / tall)];
    const [a, b] = [x - i * wide, up - j * tall];
    if (a < 14 || b < 14) return 0;
    const wave = Math.exp(-((((t * 90 + dice(i, j) * 260) % (w * 1.5)) - x) ** 2) / 9000);
    const lift = 0.3 + 0.7 * wave;
    if (a < 21 || a > wide - 7 || b < 23 || b > tall - 9) return lift * 0.8;
    const row = Math.floor((b - 36) / 18);
    const written =
      row >= 0 && row < 6 && (b - 36) % 18 < 9 && a > 32 && a < (row === 5 ? 70 : wide - 20);
    return written ? lift : 0;
  },
};

const still = matchMedia("(prefers-reduced-motion: reduce)");
const film = document.getElementById("film");
const stop = document.getElementById("pause");
const walls = [];
const START = 20;
let clock = START;
let last = 0;
let paused = still.matches;

function wall(canvas) {
  const field = FIELDS[canvas.dataset.field];
  const out = canvas.getContext("2d");
  const self = { seen: false };
  let [w, h, cw, ch, cols, rows] = [0, 0, 0, 0, 0, 0];

  self.draw = (time) => {
    if (!cols) return;
    const near = pointer.canvas === canvas ? pointer.on : 0;
    const bump = near
      ? (a, b) => 1.5 * near * Math.exp(-((a - pointer.x) ** 2 + (b - pointer.y) ** 2) / 26000)
      : () => 0;
    const layers = Array.from({ length: LEVELS + 1 }, () => []);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const v = field((x + 0.5) * cw, (y + 0.5) * ch, time, w, h, bump);
        if (v < 0.12) continue;
        const mark =
          v > 0.3
            ? WORDS[(y * 53 + x) % WORDS.length]
            : FAINT[Math.floor((v / 0.301) * (FAINT.length - 1))];
        layers[Math.round(v * LEVELS)].push(mark, x * cw, y * ch);
      }
    out.clearRect(0, 0, w, h);
    for (const [level, marks] of layers.entries()) {
      out.globalAlpha = 0.12 + (level / LEVELS) * 0.7;
      for (let i = 0; i < marks.length; i += 3) out.fillText(marks[i], marks[i + 1], marks[i + 2]);
    }
  };

  new ResizeObserver(() => {
    [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ch = w < 700 ? 8 : 9;
    cw = ch * 0.62;
    cols = Math.ceil(w / cw);
    rows = Math.ceil(h / ch);
    out.setTransform(dpr, 0, 0, dpr, 0, 0);
    out.font = `500 ${ch}px "Plex Mono", ui-monospace, monospace`;
    out.textBaseline = "top";
    out.fillStyle = getComputedStyle(canvas).color;
    self.draw(clock);
  }).observe(canvas);
  new IntersectionObserver(([e]) => {
    self.seen = e.isIntersecting;
  }).observe(canvas);
  return self;
}

document.querySelector(".hero").addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  const canvas = e.currentTarget.querySelector(".wall");
  const box = canvas.getBoundingClientRect();
  pointer.canvas = canvas;
  pointer.x += (e.clientX - box.left - pointer.x) * (pointer.on ? 0.35 : 1);
  pointer.y += (e.clientY - box.top - pointer.y) * (pointer.on ? 0.35 : 1);
  pointer.on = Math.min(1, pointer.on + 0.08);
});

function tick(now) {
  if (now - last > 60) {
    if (!paused) {
      clock += Math.min(now - last, 120) / 1000;
      pointer.on = Math.max(0, pointer.on - 0.012);
      for (const one of walls) if (one.seen) one.draw(clock);
    }
    last = now;
  }
  requestAnimationFrame(tick);
}

function setPaused(value) {
  paused = value;
  stop.textContent = paused ? "Play animations" : "Pause animations";
  const src = paused ? "/img/map-to-source.webp" : "/img/map-to-source-moving.webp";
  film.parentElement.querySelector("source")?.remove();
  if (film.getAttribute("src") !== src) film.src = src;
}
stop.addEventListener("click", () => setPaused(!paused));
still.addEventListener("change", () => setPaused(still.matches));

document.fonts.load('500 12px "Plex Mono"').finally(() => {
  for (const c of document.querySelectorAll(".wall")) walls.push(wall(c));
  stop.hidden = false;
  setPaused(paused);
  requestAnimationFrame(tick);
});
