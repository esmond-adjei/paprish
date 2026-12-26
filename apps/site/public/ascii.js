{
  // Wallpaper drawn in characters: map contours, lines of text, ripples and pages, spelt with a paper's abstract.
  const WORDS =
    "the dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder we propose a new simple network architecture the transformer based solely on attention mechanisms dispensing with recurrence and convolutions entirely ".replaceAll(
      " ",
      "",
    );
  const FAINT = " .·:-=+";

  const clamp = (x) => Math.min(1, Math.max(0, x));
  const pointer = { x: 0, y: 0, on: 0, canvas: null };
  let attention = 0;

  /** A steady number from 0 to 1 for a pair of whole numbers. */
  const dice = (a, b) => {
    const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5;
    return n - Math.floor(n);
  };

  /** Map contours. The heights are worked out once a frame, then each cell looks at its neighbors. */
  function terrain({ cols, rows, cw, ch }, t, bump) {
    const wide = cols + 1;
    const high = new Float32Array(wide * (rows + 1));
    const [ax, bend] = [new Float32Array(wide), new Float32Array(wide)];
    for (let x = 0; x < wide; x++) {
      ax[x] = 1.5 * Math.sin(x * cw * 0.0046 + t * 0.06);
      bend[x] = 1.4 * Math.sin(x * cw * 0.0027);
    }
    for (let y = 0; y <= rows; y++)
      for (let x = 0; x < wide; x++) {
        const [a, b] = [x * cw, y * ch];
        high[y * wide + x] =
          1.15 *
          (ax[x] +
            1.4 * Math.sin(b * 0.0064 - t * 0.05 + bend[x]) +
            0.9 * Math.sin((a + b) * 0.0051 + t * 0.08) +
            0.6 * Math.sin((a - b * 1.4) * 0.0083 - t * 0.05) +
            bump(a, b));
      }
    return (x, y) => {
      const at = y * wide + x;
      const v = high[at];
      const slope = Math.hypot((high[at + 1] - v) / cw, (high[at + wide] - v) / ch);
      const line = Math.round(v);
      const near = 1.35 - Math.abs(v - line) / Math.max(slope, 1e-4) / 6.5;
      return near <= 0 ? 0 : Math.min(1, near) * (line % 4 === 0 ? 1 : 0.6);
    };
  }

  // Each field gives the strength, 0 to 1, of the character at a point in pixels.
  const FIELDS = {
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

    // The name, drawn large, with the reader's pointer passing through it like wind.
    word(x, y, t, w, h, bump) {
      const near = bump(x, y) * 9;
      const sway = Math.sin(y * 0.03 + t * 0.9) * 2.5 + Math.sin(x * 0.011 - t * 0.5) * 3;
      const ink = nameAt(
        x + sway + near * Math.sin(y * 0.2 + t * 4),
        y + near * Math.cos(x * 0.17 + t * 3),
        w,
        h,
      );
      if (ink > 0.4) return 0.5 + 0.5 * Math.sin(x * 0.006 + y * 0.01 - t * 0.8) ** 2;
      return ink > 0.05 ? 0.16 : 0;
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

  let name = null;
  function nameAt(x, y, w, h) {
    if (!name || name.w !== w || name.h !== h) {
      const [cols, rows] = [Math.ceil(w / 3), Math.ceil(h / 3)];
      const c = document.createElement("canvas");
      c.width = cols;
      c.height = rows;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.font = '800 100px "Schibsted Grotesk", sans-serif';
      const size = Math.min((cols * 0.94 * 100) / g.measureText("paprish").width, rows * 1.02);
      g.font = `800 ${size}px "Schibsted Grotesk", sans-serif`;
      g.textAlign = "center";
      g.fillText("paprish", cols / 2, rows * 0.5 + size * 0.24);
      name = { w, h, cols, rows, px: g.getImageData(0, 0, cols, rows).data };
    }
    const [i, j] = [Math.floor(x / 3), Math.floor(y / 3)];
    return i < 0 || j < 0 || i >= name.cols || j >= name.rows
      ? 0
      : name.px[(j * name.cols + i) * 4 + 3] / 255;
  }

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
    // Letters are drawn once and then copied as pixels: laying out text every frame costs ten times more.
    let [gw, gh, stamps, image, pixels, ink] = [0, 0, null, null, null, 0];

    function press(size) {
      const c = document.createElement("canvas");
      c.width = gw;
      c.height = gh;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.font = `500 ${size}px "Plex Mono", ui-monospace, monospace`;
      g.textBaseline = "top";
      stamps = new Map();
      for (const mark of new Set(WORDS + FAINT)) {
        g.clearRect(0, 0, gw, gh);
        g.fillText(mark, 0, 0);
        stamps.set(
          mark,
          g.getImageData(0, 0, gw, gh).data.filter((_, k) => k % 4 === 3),
        );
      }
      g.fillStyle = getComputedStyle(canvas).color;
      g.fillRect(0, 0, gw, gh);
      const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
      ink = (b << 16) | (gr << 8) | r;
    }

    self.draw = (time) => {
      if (!cols) return;
      const near = pointer.canvas === canvas ? pointer.on : 0;
      const bump = near
        ? (a, b) =>
            (1.5 + attention * 2.5) *
            near *
            Math.exp(-((a - pointer.x) ** 2 + (b - pointer.y) ** 2) / 26000)
        : () => 0;
      const value =
        canvas.dataset.field === "terrain"
          ? terrain({ cols, rows, cw, ch }, time, bump)
          : (x, y) => field((x + 0.5) * cw, (y + 0.5) * ch, time, w, h, bump);
      pixels.fill(0);
      const across = image.width;
      const most = pixels.length;
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const v = value(x, y);
          if (v < 0.12) continue;
          const mark =
            v > 0.3
              ? WORDS[(y * 53 + x) % WORDS.length]
              : FAINT[Math.floor((v / 0.301) * (FAINT.length - 1))];
          const stamp = stamps.get(mark);
          const strength = 0.12 + v * 0.7;
          let from = 0;
          const wide = Math.min(gw, across - x * gw);
          for (let j = 0; j < gh; j++) {
            const row = (y * gh + j) * across + x * gw;
            if (row >= most) break;
            from = j * gw;
            for (let i = 0, to = row; i < wide; i++, from++, to++)
              if (stamp[from]) pixels[to] = ((stamp[from] * strength) << 24) | ink;
          }
        }
      out.putImageData(image, 0, 0);
    };

    new ResizeObserver(() => {
      [w, h] = [canvas.clientWidth, canvas.clientHeight];
      if (!w || !h) return;
      const dpr = Math.min(devicePixelRatio, 2);
      const size = Math.round((w < 700 ? 8 : 9) * dpr);
      [gw, gh] = [Math.round(size * 0.6), size];
      [cw, ch] = [gw / dpr, gh / dpr];
      cols = Math.ceil(w / cw);
      rows = Math.ceil(h / ch);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      image = out.createImageData(canvas.width, canvas.height);
      pixels = new Uint32Array(image.data.buffer);
      press(size);
      self.draw(clock);
    }).observe(canvas);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (!cols) return;
      press(gh);
      self.draw(clock);
    });
    new IntersectionObserver(([e]) => {
      self.seen = e.isIntersecting;
    }).observe(canvas);
    return self;
  }

  for (const area of document.querySelectorAll(".hero, footer"))
    area.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const canvas = area.querySelector(".wall");
      const box = canvas.getBoundingClientRect();
      if (pointer.canvas !== canvas) pointer.on = 0;
      pointer.canvas = canvas;
      pointer.x += (e.clientX - box.left - pointer.x) * (pointer.on ? 0.35 : 1);
      pointer.y += (e.clientY - box.top - pointer.y) * (pointer.on ? 0.35 : 1);
      pointer.on = Math.min(1, pointer.on + 0.08);
    });
  document.addEventListener("attention", () => {
    attention = 1;
  });

  function tick(now) {
    if (now - last > (pointer.on > 0 ? 45 : 100)) {
      if (!paused) {
        clock += Math.min(now - last, 160) / 1000;
        pointer.on = Math.max(attention, pointer.on - 0.012, 0);
        attention = Math.max(0, attention - 0.012);
        for (const one of walls) if (one.seen) one.draw(clock);
      }
      last = now;
    }
    requestAnimationFrame(tick);
  }

  function setPaused(value) {
    paused = value;
    if (!stop) return;
    stop.ariaLabel = stop.title = paused ? "Play animations" : "Pause animations";
    stop.classList.toggle("paused", paused);
    const src = paused ? "/img/map-to-source.webp" : "/img/map-to-source-moving.webp";
    film.parentElement.querySelector("source")?.remove();
    if (film.getAttribute("src") !== src) film.src = src;
  }
  stop?.addEventListener("click", () => setPaused(!paused));
  still.addEventListener("change", () => setPaused(still.matches));

  Promise.all([
    document.fonts.load('500 12px "Plex Mono"'),
    document.fonts.load('800 12px "Schibsted Grotesk"'),
  ]).finally(() => {
    for (const c of document.querySelectorAll(".wall")) walls.push(wall(c));
    if (stop) stop.hidden = false;
    setPaused(paused);
    requestAnimationFrame(tick);
  });
}
