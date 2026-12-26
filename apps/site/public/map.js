// Draws this page as a map: its headings are the branches, and marked sentences are the points.
{
  const { find, still, marks } = window.paprish;
  const $ = (id) => document.getElementById(id);
  const [map, stage, world, quote] = ["map", "map-view", "world", "quote"].map($);
  const svg = world.querySelector("svg");
  const go = quote.querySelector("button");
  const [open, close] = [$("open-map"), $("close-map")];
  const h1 = document.querySelector("h1");
  const tidy = (s) => {
    const words = s.replace(/\s+/g, " ").trim();
    return words[0].toUpperCase() + words.slice(1);
  };
  let nodes = [];
  let chosen = null;
  let at = { x: 0, y: 0, k: 1 };

  function make(kind, label, el, text, color, range) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `node ${kind}`;
    b.textContent = label;
    b.ariaPressed = "false";
    if (color) b.style.setProperty("--k", color);
    const node = { b, el, text, range, kind, kids: [] };
    b.addEventListener("click", () => (chosen === node ? leave(node) : choose(node)));
    b.addEventListener("focus", () => b.matches(":focus-visible") && choose(node));
    world.append(b);
    nodes.push(node);
    return node;
  }

  function build() {
    for (const n of nodes) n.b.remove();
    nodes = [];
    const pointsIn = (el) =>
      [...el.querySelectorAll("[data-point]")].map((p) => [
        p.dataset.point,
        p,
        tidy(p.textContent),
      ]);
    const root = make(
      "root",
      tidy(h1.textContent),
      h1,
      tidy(document.querySelector(".say p").textContent),
    );
    const add = (label, el, text, color, points) => {
      const branch = make("branch", label, el, text, color);
      for (const [name, p, words, range] of points)
        branch.kids.push(make("leaf", name, p, words, color, range));
      root.kids.push(branch);
    };
    add(
      "What it is",
      h1,
      tidy(document.querySelector(".say p").textContent),
      "var(--question)",
      pointsIn($("top")),
    );
    for (const s of document.querySelectorAll("[data-branch]"))
      add(
        s.dataset.branch,
        s.querySelector("h2"),
        tidy(s.querySelector("h2").textContent),
        `var(--${s.dataset.kind})`,
        pointsIn(s),
      );
    const mine = marks();
    if (mine.length)
      add(
        "Your highlights",
        h1,
        "What you highlighted while reading.",
        "light-dark(#7a5b00, #ffd34d)",
        mine.map((m) => [
          m.text.length > 46 ? `${m.text.slice(0, 46).replace(/\s\S*$/, "")}` : m.text,
          m.range.startContainer.parentElement,
          m.text,
          m.range,
        ]),
      );
    return root;
  }

  const curve = (x1, y1, x2, y2, color) => {
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const mid = (x1 + x2) / 2;
    p.setAttribute("d", `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
    p.style.stroke = color;
    svg.append(p);
  };

  function lay(root) {
    svg.replaceChildren();
    const tree = innerWidth < 900;
    map.classList.toggle("tree", tree);
    if (tree) return;
    const size = new Map(nodes.map((n) => [n, { w: n.b.offsetWidth, h: n.b.offsetHeight }]));
    const [rowGap, blockGap] = [9, 26];
    const tall = (b) =>
      Math.max(
        size.get(b).h,
        b.kids.reduce((s, k) => s + size.get(k).h + rowGap, -rowGap),
      );
    const total = root.kids.reduce((s, b) => s + tall(b) + blockGap, 0);
    // The first branches go down the right side, the rest down the left, about half the height each.
    const sides = [[], []];
    let sum = 0;
    for (const b of root.kids) {
      sides[sum < total / 2 ? 0 : 1].push(b);
      sum += tall(b) + blockGap;
    }
    const place = (n, x, y) => {
      n.b.style.left = `${x}px`;
      n.b.style.top = `${y - size.get(n).h / 2}px`;
    };
    const r = size.get(root);
    place(root, -r.w / 2, 0);
    for (const [i, side] of sides.entries()) {
      const dir = i ? -1 : 1;
      const height = side.reduce((s, b) => s + tall(b) + blockGap, -blockGap);
      let y = -height / 2;
      for (const b of side) {
        const color = b.b.style.getPropertyValue("--k");
        const [bw, h] = [size.get(b).w, tall(b)];
        const cy = y + h / 2;
        const bx = dir * (r.w / 2 + 96);
        place(b, dir > 0 ? bx : bx - bw, cy);
        curve(dir * (r.w / 2), 0, bx, cy, color);
        let ky = cy - b.kids.reduce((s, k) => s + size.get(k).h + rowGap, -rowGap) / 2;
        for (const k of b.kids) {
          const { w, h: kh } = size.get(k);
          const kx = bx + dir * (bw + 52);
          place(k, dir > 0 ? kx : kx - w, ky + kh / 2);
          curve(bx + dir * bw, cy, kx, ky + kh / 2, color);
          ky += kh + rowGap;
        }
        y += h + blockGap;
      }
    }
    frame();
  }

  const show = () => {
    world.style.transform = `translate(${at.x}px, ${at.y}px) scale(${at.k})`;
  };
  function frame() {
    let [l, t, r, b] = [0, 0, 0, 0];
    for (const { b: n } of nodes) {
      l = Math.min(l, n.offsetLeft);
      t = Math.min(t, n.offsetTop);
      r = Math.max(r, n.offsetLeft + n.offsetWidth);
      b = Math.max(b, n.offsetTop + n.offsetHeight);
    }
    const [w, h] = [stage.clientWidth, stage.clientHeight];
    const [top, foot] = [64, 96];
    const k = Math.min(1.25, (w - 48) / (r - l), (h - top - foot) / (b - t));
    at = { k, x: w / 2 - ((l + r) / 2) * k, y: top + (h - top - foot) / 2 - ((t + b) / 2) * k };
    show();
  }
  function zoom(k, x, y) {
    const next = Math.min(2.4, Math.max(0.3, at.k * k));
    at.x = x - ((x - at.x) * next) / at.k;
    at.y = y - ((y - at.y) * next) / at.k;
    at.k = next;
    show();
  }

  function choose(node) {
    chosen = node;
    for (const n of nodes) n.b.ariaPressed = String(n === node);
    quote.classList.toggle("hint", !node);
    quote.querySelector("p").textContent = node
      ? node.text
      : matchMedia("(hover: none)").matches
        ? "Tap a point to see its sentence."
        : "Click a point to see its sentence. Drag to move, scroll to zoom.";
    go.textContent = node?.kind === "leaf" ? "Go to this sentence" : "Go to this section";
    if (!node) return;
    const box = node.b.getBoundingClientRect();
    if (map.classList.contains("tree")) return node.b.scrollIntoView({ block: "center" });
    const pad = 90;
    const dx =
      box.left < pad
        ? pad - box.left
        : box.right > innerWidth - pad
          ? innerWidth - pad - box.right
          : 0;
    const dy =
      box.top < pad
        ? pad - box.top
        : box.bottom > innerHeight - 130
          ? innerHeight - 130 - box.bottom
          : 0;
    if (!dx && !dy) return;
    world.classList.add("glide");
    at.x += dx;
    at.y += dy;
    show();
    setTimeout(() => world.classList.remove("glide"), 460);
  }

  /** Headings in sight fly to their points, and back. */
  function morph(change, back) {
    const pairs = nodes
      .filter(
        (n) =>
          n.kind !== "leaf" &&
          n.b.textContent !== "What it is" &&
          n.b.textContent !== "Your highlights",
      )
      .map((n) => [n.el, n.b])
      .filter(([h]) => {
        const r = h.getBoundingClientRect();
        return back || (r.bottom > 0 && r.top < innerHeight);
      });
    if (!document.startViewTransition || still.matches) return change();
    const name = (i, on) =>
      pairs.forEach((p, n) => {
        p[i].style.viewTransitionName = on ? `head-${n}` : "";
      });
    name(back ? 1 : 0, true);
    const t = document.startViewTransition(() => {
      name(back ? 1 : 0, false);
      change();
      if (back)
        for (const p of pairs) {
          const r = p[0].getBoundingClientRect();
          if (r.bottom < 0 || r.top > innerHeight) p[0].dataset.away = "";
        }
      pairs.forEach((p, n) => {
        if (!("away" in p[0].dataset)) p[back ? 0 : 1].style.viewTransitionName = `head-${n}`;
        delete p[0].dataset.away;
      });
    });
    t.finished.finally(() => {
      for (const p of pairs) for (const el of p) el.style.viewTransitionName = "";
    });
  }

  function enter() {
    if (map.open) return;
    // Nodes can only be measured while the dialog is shown.
    map.style.visibility = "hidden";
    map.showModal();
    const root = build();
    lay(root);
    map.close();
    map.style.visibility = "";
    morph(() => {
      map.showModal();
      if (!map.classList.contains("tree")) show();
      document.documentElement.style.overflow = "hidden";
      choose(null);
      nodes[0].b.focus({ focusVisible: false });
    });
  }
  function leave(node) {
    const target = node?.kind === "root" ? null : node?.el;
    morph(() => {
      map.close();
      document.documentElement.style.overflow = "";
      if (node?.kind === "root") scrollTo({ top: 0, behavior: "instant" });
      else if (target) jump(node);
    }, true);
    if (!target) open.focus({ preventScroll: true });
  }
  function jump(node) {
    const how = $("how");
    if (how.classList.contains("pinned") && how.contains(node.el)) {
      const i = [...how.querySelectorAll(".beats span")].indexOf(node.el);
      const part = i < 0 ? 0 : [0.02, 0.3, 0.97][i];
      scrollTo({
        top: how.offsetTop + (how.offsetHeight - innerHeight) * part,
        behavior: "instant",
      });
      return;
    }
    const tab = node.el.closest('[role="tab"]');
    if (tab) tab.click();
    (node.kind === "leaf" ? node.el : node.el.closest("section")).scrollIntoView({
      block: node.kind === "leaf" ? "center" : "start",
      behavior: "instant",
    });
    if (node.kind === "leaf" && !node.range) find(node.el);
  }

  open.hidden = false;
  open.addEventListener("click", enter);
  close.addEventListener("click", () => leave());
  go.addEventListener("click", () => leave(chosen));
  map.addEventListener("cancel", (e) => {
    e.preventDefault();
    leave();
  });
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea")) return;
    if (e.key.toLowerCase() === "m") return map.open ? leave() : enter();
    if (!map.open || !e.key.startsWith("Arrow")) return;
    e.preventDefault();
    const from = (chosen ?? nodes[0]).b.getBoundingClientRect();
    const [cx, cy] = [from.left + from.width / 2, from.top + from.height / 2];
    const [dx, dy] = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    let best = null;
    for (const n of nodes) {
      const r = n.b.getBoundingClientRect();
      const [x, y] = [r.left + r.width / 2 - cx, r.top + r.height / 2 - cy];
      const ahead = x * dx + y * dy;
      if (ahead < 6) continue;
      const cost = ahead + Math.abs(x * dy + y * dx) * 2.4;
      if (!best || cost < best.cost) best = { n, cost };
    }
    if (best) {
      best.n.b.focus({ preventScroll: true });
      choose(best.n);
    }
  });

  /* Drag, wheel and pinch */
  const held = new Map();
  stage.addEventListener("pointerdown", (e) => {
    if (map.classList.contains("tree") || e.target.closest(".node")) return;
    stage.setPointerCapture(e.pointerId);
    held.set(e.pointerId, [e.clientX, e.clientY]);
    stage.classList.add("held");
  });
  stage.addEventListener("pointermove", (e) => {
    const was = held.get(e.pointerId);
    if (!was) return;
    const others = [...held].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    if (others.length) {
      const [ox, oy] = others[0];
      const before = Math.hypot(was[0] - ox, was[1] - oy);
      const after = Math.hypot(e.clientX - ox, e.clientY - oy);
      zoom(after / Math.max(before, 1), (e.clientX + ox) / 2, (e.clientY + oy) / 2);
    } else {
      at.x += e.clientX - was[0];
      at.y += e.clientY - was[1];
      show();
    }
    held.set(e.pointerId, [e.clientX, e.clientY]);
  });
  for (const end of ["pointerup", "pointercancel"])
    stage.addEventListener(end, (e) => {
      held.delete(e.pointerId);
      if (!held.size) stage.classList.remove("held");
    });
  stage.addEventListener(
    "wheel",
    (e) => {
      if (map.classList.contains("tree")) return;
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY);
    },
    { passive: false },
  );
  addEventListener("resize", () => {
    if (!map.open) return;
    const root = build();
    lay(root);
    choose(null);
  });
}
