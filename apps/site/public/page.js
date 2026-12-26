{
  const $ = (id) => document.getElementById(id);
  const all = (query, from = document) => [...from.querySelectorAll(query)];
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const span = (x, from, to) => {
    const t = clamp((x - from) / (to - from));
    return t * t * (3 - 2 * t);
  };
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const keep = {
    get(key) {
      try {
        return JSON.parse(localStorage.getItem(key));
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {}
    },
  };

  let hush;
  function say(text) {
    $("toast").textContent = text;
    $("toast").classList.add("show");
    clearTimeout(hush);
    hush = setTimeout(() => $("toast").classList.remove("show"), 3200);
  }

  function find(el) {
    el.scrollIntoView({ block: "center", behavior: still.matches ? "auto" : "smooth" });
    el.classList.remove("found");
    el.getBoundingClientRect();
    el.classList.add("found");
    setTimeout(() => el.classList.remove("found"), 3300);
  }

  /* Bar and reading stats */
  const bar = $("bar");
  const began = Date.now();
  let read = 0;
  const hero = document.querySelector(".hero");
  const offer = hero.querySelector("[data-get]");
  const give = bar.querySelector(".button");
  /** The room the hidden button leaves, which the icon beside it takes up. */
  const room = () =>
    bar.style.setProperty(
      "--room",
      `${give.offsetWidth + Number.parseFloat(getComputedStyle(bar).columnGap)}px`,
    );
  new ResizeObserver(room).observe(give);
  function where() {
    const past = scrollY > hero.offsetHeight - 80;
    const foot = $("end").getBoundingClientRect().top;
    // Comes on fast, then settles, over the first stretch of scrolling.
    const frost = 1 - (1 - clamp(scrollY / 320)) ** 2.4;
    bar.style.setProperty("--frost", frost.toFixed(3));
    bar.classList.toggle("past", past && foot > 60);
    bar.classList.toggle("tucked", past && foot > innerHeight * 0.75);
    bar.classList.toggle("offer", offer.getBoundingClientRect().bottom < 40);
    read = Math.max(read, clamp((scrollY + innerHeight) / document.documentElement.scrollHeight));
  }

  let marks = [];
  function stats() {
    const seconds = Math.round((Date.now() - began) / 1000);
    const time =
      seconds < 60 ? `${seconds} seconds` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
    const made = marks.length
      ? `made ${marks.length} highlight${marks.length > 1 ? "s" : ""}`
      : "made no highlights yet";
    $("stats").textContent =
      `You have read ${Math.round(read * 100)}% of this page in ${time}, and ${made}. Select any sentence to highlight it, just as you would in Paprish.`;
  }
  new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    stats();
    const timer = setInterval(() => {
      stats();
      if ($("end").getBoundingClientRect().top > innerHeight) clearInterval(timer);
    }, 1000);
  }).observe($("stats"));

  /* A paper becomes a map */
  const how = $("how");
  const demo = $("demo");
  const pin = how.querySelector(".pin");
  const sheet = demo.querySelector(".sheet");
  const points = all("button", demo);
  const source = (b) => $(b.dataset.to);
  const beats = all(".beats span", how);
  const titles = [how.querySelector("h2"), ...beats];
  const [thread, dot, links] = [">path", ">circle", ">g"].map((q) =>
    demo.querySelector(`.thread ${q}`),
  );
  thread.setAttribute("pathLength", "1");
  let scene = null;

  function wire() {
    const box = demo.getBoundingClientRect();
    const from = points.find((b) => b.ariaPressed === "true");
    const a = from.getBoundingClientRect();
    const line = source(from).getClientRects()[0];
    const x1 = a.right - box.left + 4;
    const y1 = a.top + a.height / 2 - box.top;
    const x2 = line.left - box.left - 7;
    const y2 = line.top + line.height / 2 - box.top;
    const edge = sheet.getBoundingClientRect().left - box.left + 26;
    const mid = (x1 + edge) / 2;
    const inside = x2 > edge + 40;
    const y = inside ? line.top - box.top + 1 : y2;
    // A sentence that starts mid-line is reached along the space above its words.
    const end = inside ? `L${x2 - 6} ${y} Q${x2 + 4} ${y} ${x2 + 4} ${y2 - 5}` : `L${x2} ${y}`;
    thread.setAttribute("d", `M${x1} ${y1} C${mid} ${y1} ${mid} ${y} ${edge} ${y} ${end}`);
    dot.setAttribute("cx", x1);
    dot.setAttribute("cy", y1);
    const root = points[0].getBoundingClientRect();
    const x = root.left - box.left + 18;
    const top = root.bottom - box.top;
    links.replaceChildren(
      ...points.slice(1).map((b) => {
        const r = b.getBoundingClientRect();
        const cy = r.top + r.height / 2 - box.top;
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute(
          "d",
          `M${x} ${top} V${cy - 12} Q${x} ${cy} ${x + 12} ${cy} H${r.left - box.left}`,
        );
        return path;
      }),
    );
  }

  function rest() {
    sheet.style.transform = "";
    for (const t of titles) t.style.transform = "";
    for (const b of points) b.style.cssText = "";
    for (const part of [thread, dot, links]) part.style.opacity = "";
    for (const b of points) source(b).classList.add("lit");
  }

  function measure() {
    how.classList.remove("pinned");
    rest();
    scene = null;
    if (innerWidth >= 900 && !still.matches) {
      how.classList.add("pinned");
      const fits = pin.scrollHeight <= innerHeight + 1;
      if (!fits) how.classList.remove("pinned");
      else {
        const box = demo.getBoundingClientRect();
        const s = sheet.getBoundingClientRect();
        scene = {
          // How far each title sits from the middle, where it starts above the paper.
          titles: titles.map((t) => (box.width - t.offsetWidth) / 2),
          shift: box.left + (box.width - s.width) / 2 - s.left,
          from: points.map((b) => {
            const at = b.getBoundingClientRect();
            const line = source(b).getClientRects()[0];
            return {
              x: line.left - at.left,
              y: line.top + line.height / 2 - at.top - at.height / 2,
            };
          }),
        };
      }
    }
    settled = null;
    wire();
    play();
  }

  let settled = null;
  function play() {
    if (!scene) {
      for (const b of points) source(b).classList.toggle("on", b.ariaPressed === "true");
      return;
    }
    const box = how.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) return;
    const p = clamp(-box.top / (box.height - innerHeight));
    const move = span(p, 0.4, 0.7);
    sheet.style.transform = `translateX(${scene.shift * (1 - move)}px)`;
    for (const [i, t] of titles.entries())
      t.style.transform = `translateX(${scene.titles[i] * (1 - move)}px)`;
    for (const [i, b] of points.entries()) {
      source(b).classList.toggle("lit", p > 0.1 + i * 0.05);
      const k = span(p, 0.42 + i * 0.035, 0.68 + i * 0.035);
      const { x, y } = scene.from[i];
      const slide = x + scene.shift * (1 - move);
      b.style.transform = `translate(${slide * (1 - k)}px, ${y * (1 - k)}px) scale(${0.86 + 0.14 * k})`;
      b.style.opacity = span(k, 0, 0.3);
      b.style.pointerEvents = k > 0.95 ? "" : "none";
    }
    links.style.opacity = span(p, 0.8, 0.88);
    thread.style.opacity = dot.style.opacity = span(p, 0.86, 0.92);
    const beat = p < 0.12 ? 0 : p < 0.45 ? 1 : 2;
    for (const [i, s] of beats.entries()) s.classList.toggle("now", i === beat);
    const now = p > 0.86;
    if (now !== settled) {
      settled = now;
      for (const b of points) source(b).classList.toggle("on", now && b.ariaPressed === "true");
      if (now) {
        wire();
        redraw();
      }
    }
  }
  function redraw() {
    thread.classList.remove("draw");
    thread.getBoundingClientRect();
    thread.classList.add("draw");
  }
  for (const b of points)
    b.addEventListener("click", () => {
      for (const o of points) {
        o.ariaPressed = String(o === b);
        source(o).classList.toggle("on", o === b);
      }
      wire();
      redraw();
      if (innerWidth <= 896) source(b).scrollIntoView({ block: "center" });
    });
  for (const b of points)
    source(b).addEventListener("click", () => {
      if (!getSelection().isCollapsed) return;
      b.click();
      if (innerWidth <= 896) b.scrollIntoView({ block: "center" });
    });

  let due = false;
  addEventListener(
    "scroll",
    () => {
      if (due) return;
      due = true;
      requestAnimationFrame(() => {
        due = false;
        play();
        where();
      });
    },
    { passive: true },
  );
  addEventListener("resize", () => {
    measure();
    where();
  });
  still.addEventListener("change", measure);
  document.fonts.ready.then(() => {
    measure();
    where();
  });

  /* Five views */
  const tabs = all('[role="tab"]');
  const list = document.querySelector(".tabs");
  function view(i, focus) {
    for (const [j, t] of tabs.entries()) {
      const on = i === j;
      t.ariaSelected = String(on);
      t.tabIndex = on ? 0 : -1;
      const panel = $(t.getAttribute("aria-controls"));
      panel.classList.toggle("on", on);
      panel.inert = !on;
      if (!on) continue;
      if (focus) t.focus({ preventScroll: true });
      if (list.scrollWidth > list.clientWidth)
        list.scrollTo({
          left: t.offsetLeft - (list.clientWidth - t.offsetWidth) / 2,
          behavior: "smooth",
        });
    }
  }
  for (const [i, t] of tabs.entries()) t.addEventListener("click", () => view(i));
  list.addEventListener("keydown", (e) => {
    const at = tabs.findIndex((t) => t.ariaSelected === "true");
    const to = {
      ArrowDown: at + 1,
      ArrowRight: at + 1,
      ArrowUp: at - 1,
      ArrowLeft: at - 1,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    view((to + tabs.length) % tabs.length, true);
  });

  /* Loupe over screenshots */
  const loupe = document.createElement("div");
  loupe.className = "loupe";
  document.body.append(loupe);
  if (matchMedia("(hover: hover) and (pointer: fine)").matches)
    for (const img of all("img[data-loupe]")) {
      img.addEventListener("pointermove", (e) => {
        const r = img.getBoundingClientRect();
        const zoom = 2.1;
        const half = loupe.offsetWidth / 2 - 3;
        loupe.style.backgroundImage = `url("${img.currentSrc}")`;
        loupe.style.backgroundSize = `${r.width * zoom}px ${r.height * zoom}px`;
        loupe.style.backgroundPosition = `${half - (e.clientX - r.left) * zoom}px ${half - (e.clientY - r.top) * zoom}px`;
        loupe.style.translate = `${e.clientX}px ${e.clientY}px`;
        loupe.classList.add("on");
      });
      img.addEventListener("pointerleave", () => loupe.classList.remove("on"));
      addEventListener("scroll", () => loupe.classList.remove("on"), { passive: true });
    }

  /* Recall card */
  const card = $("card");
  const answer = $("answer");
  const verdict = $("verdict");
  const german = $("s-german");
  const today = new Date().toLocaleDateString("en-CA");
  const known = keep.get("paprish.recall");
  function judge(strong, rest) {
    const b = document.createElement("b");
    b.textContent = strong;
    verdict.replaceChildren(b, ` ${rest}`);
  }
  if (known?.day && known.day < today) {
    const day = new Date(`${known.day}T12:00`).toLocaleDateString("en", { weekday: "long" });
    $("kind").textContent = "Back again";
    verdict.textContent = `You got this right on ${day}. Still know it?`;
  }
  card.addEventListener("submit", (e) => {
    e.preventDefault();
    const given = answer.value.trim().replace(",", ".").replace(/%$/, "");
    card.classList.remove("wrong", "right");
    card.getBoundingClientRect();
    if (!given) {
      verdict.textContent = "Type the number you remember.";
      answer.focus();
    } else if (Number(given) === 28.4) {
      card.classList.add("right");
      const times = (known?.times ?? 0) + (known?.day === today ? 0 : 1);
      judge(
        "Right.",
        times > 1
          ? "It would now come back in a few days."
          : "It comes back tomorrow, here too if you visit.",
      );
      keep.set("paprish.recall", { day: today, times });
      answer.blur();
    } else {
      card.classList.add("wrong");
      judge(
        "Not quite.",
        Number(given) === 41.8
          ? "That is the English to French score."
          : "Have another look at the sentence.",
      );
      answer.select();
    }
  });
  $("where").addEventListener("click", () => {
    if (!scene) return find(german);
    points[2].click();
    scrollTo({
      top: how.offsetTop + (how.offsetHeight - innerHeight) * 0.97,
      behavior: still.matches ? "auto" : "smooth",
    });
  });

  /* Downloads */
  const agent = navigator.userAgent;
  const phone =
    /iPhone|iPad|Android|Mobile/.test(agent) ||
    (/Mac OS X/.test(agent) && navigator.maxTouchPoints > 1);
  const mine = phone
    ? null
    : /Windows/.test(agent)
      ? "windows"
      : /Mac OS X/.test(agent)
        ? "mac"
        : /Linux|X11/.test(agent)
          ? "linux"
          : null;
  const own = mine && $(mine);
  const gets = all("[data-get]");
  if (own?.querySelector(".file")) {
    own.classList.add("mine");
    own.parentElement.prepend(own);
    const logo = own.querySelector("h3 svg");
    for (const g of gets) g.prepend(logo.cloneNode(true));
    gets.at(-1).lastElementChild.textContent =
      `Download for ${own.querySelector("h3").textContent.trim()}`;
  } else if (phone) gets.at(-1).lastElementChild.textContent = "Get it for your computer";
  for (const b of all(".copy")) {
    b.hidden = !navigator.clipboard;
    b.addEventListener("click", async () => {
      await navigator.clipboard.writeText(b.previousElementSibling.textContent);
      b.textContent = "Copied";
      setTimeout(() => {
        b.textContent = "Copy";
      }, 1600);
    });
  }

  /* Highlights, kept as character offsets inside a section */
  const marker = $("marker");
  const COLORS = { yellow: "#ffe27a", green: "#bfe8b8", pink: "#ffc6d9" };
  const canMark = "highlights" in CSS;
  const home = (node) =>
    (node.nodeType === 1 ? node : node.parentElement)?.closest("main > section, .hero");
  const lengthTo = (root, node, offset) => {
    const r = document.createRange();
    r.setStart(root, 0);
    r.setEnd(node, offset);
    return r.toString().length;
  };
  function rangeOf({ s, a, b }) {
    const root = $(s);
    if (!root) return null;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const r = document.createRange();
    let n = 0;
    let open = false;
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const end = n + t.length;
      if (!open && a < end) {
        r.setStart(t, a - n);
        open = true;
      }
      if (open && b <= end) {
        r.setEnd(t, b - n);
        return r;
      }
      n = end;
    }
    return null;
  }
  function paint() {
    for (const c of Object.keys(COLORS)) {
      const made = marks.filter((m) => m.c === c).map((m) => m.range);
      if (made.length) CSS.highlights.set(c, new Highlight(...made));
      else CSS.highlights.delete(c);
    }
    keep.set(
      "paprish.marks",
      marks.map(({ s, a, b, c, text }) => ({ s, a, b, c, text })),
    );
  }
  function selected() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const root = home(range.startContainer);
    if (!root?.id || root !== home(range.endContainer) || sel.toString().trim().length < 2)
      return null;
    const a = lengthTo(root, range.startContainer, range.startOffset);
    const b = lengthTo(root, range.endContainer, range.endOffset);
    return {
      s: root.id,
      a,
      b,
      text: sel.toString().replace(/\s+/g, " ").trim(),
      box: range.getBoundingClientRect(),
    };
  }
  if (canMark) {
    marks = (keep.get("paprish.marks") ?? []).flatMap((m) => {
      const range = rangeOf(m);
      return range && range.toString().replace(/\s+/g, " ").trim() === m.text
        ? [{ ...m, range }]
        : [];
    });
    paint();
    const clear = document.createElement("button");
    clear.type = "button";
    clear.ariaLabel = "Remove the highlight";
    clear.innerHTML =
      '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>';
    const put = (c) => {
      const now = selected();
      if (!now) return;
      marks = marks.filter((m) => m.s !== now.s || m.b <= now.a || m.a >= now.b);
      if (c) marks.push({ ...now, c, range: rangeOf(now) });
      paint();
      stats();
      getSelection().removeAllRanges();
      marker.hidden = true;
      if (c && marks.length === 1) say("Highlighted. It will still be here next time.");
    };
    for (const [c, color] of Object.entries(COLORS)) {
      const b = document.createElement("button");
      b.type = "button";
      b.ariaLabel = `Highlight in ${c}`;
      b.append(document.createElement("i"));
      b.firstChild.style.setProperty("--c", color);
      b.addEventListener("click", () => put(c));
      marker.append(b);
    }
    clear.addEventListener("click", () => put(null));
    marker.append(clear);
    marker.addEventListener("pointerdown", (e) => e.preventDefault());
    let wait;
    document.addEventListener("selectionchange", () => {
      clearTimeout(wait);
      wait = setTimeout(() => {
        const now = selected();
        marker.hidden = !now;
        if (!now) return;
        clear.hidden = !marks.some((m) => m.s === now.s && m.b > now.a && m.a < now.b);
        const coarse = matchMedia("(pointer: coarse)").matches;
        const wide = marker.offsetWidth;
        const left = Math.min(
          Math.max(now.box.left + now.box.width / 2 - wide / 2, 8),
          innerWidth - wide - 8,
        );
        const above = now.box.top - marker.offsetHeight - 10;
        marker.style.left = `${left + scrollX}px`;
        marker.style.top = `${(coarse || above < 70 ? now.box.bottom + (coarse ? 26 : 10) : above) + scrollY}px`;
      }, 180);
    });
  }

  /* Keys, and a word for those who type it */
  let typed = "";
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, textarea")) return;
    const seen = $("views").getBoundingClientRect();
    if (/^[1-5]$/.test(e.key) && seen.top < innerHeight * 0.7 && seen.bottom > innerHeight * 0.3)
      view(Number(e.key) - 1);
    if (e.key.length === 1) typed = (typed + e.key.toLowerCase()).slice(-9);
    if (typed === "attention") {
      typed = "";
      say("It is all you need.");
      document.dispatchEvent(new Event("attention"));
    }
  });
  console.log(
    "%cYou read the source too.%c\nThis page is plain HTML, CSS and a few small scripts: https://github.com/esmond-adjei/paprish/tree/main/apps/site\nNow type the most famous word in machine learning.",
    "font:700 20px system-ui;color:#1240e0",
    "font:14px/1.6 system-ui",
  );
}
