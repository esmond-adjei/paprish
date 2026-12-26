// A working map of the sample paper: open a branch, click a point, read its sentence.
{
  const live = document.getElementById("live");
  const KINDS = { gist: "ink", prior_work: "prior", figure: "result" };
  const NS = "http://www.w3.org/2000/svg";
  const add = (to, tag, name, text) => {
    const el = document.createElement(tag);
    if (name) el.className = name;
    if (text) el.textContent = text;
    to.append(el);
    return el;
  };

  live.replaceChildren();
  const pane = add(live, "div", "pane");
  const world = add(pane, "div", "world");
  const svg = document.createElementNS(NS, "svg");
  svg.ariaHidden = "true";
  world.append(svg);
  const quote = add(live, "div", "quote");
  quote.ariaLive = "polite";
  const zoom = add(pane, "div", "zoom");
  for (const [label, path, by] of [
    ["Zoom in", "M10 4v12M4 10h12", 1.25],
    ["Zoom out", "M4 10h12", 0.8],
    ["Show the whole map", "M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4", 0],
  ]) {
    const b = add(zoom, "button");
    b.type = "button";
    b.ariaLabel = label;
    b.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${path}"/></svg>`;
    b.addEventListener("click", () => (by ? scale(by) : frame()));
  }

  /** Every point under a branch, in order, however deep it sits. */
  const under = (id) => PAPER.filter((n) => n.up === id).flatMap((n) => [n, ...under(n.id)]);
  const root = PAPER.find((n) => !n.up);
  const branches = PAPER.filter((n) => n.up === root.id);
  let open = null;
  let chosen = null;
  let at = { x: 0, y: 0, k: 1 };

  function make(n, kind) {
    const b = add(world, "button", `node ${kind}${n.weak ? " weak" : ""}`, n.label);
    b.type = "button";
    b.style.setProperty("--k", `var(--${KINDS[n.type] ?? n.type})`);
    n.b = b;
    b.addEventListener("click", () => {
      if (drew) return;
      if (kind === "branch") {
        open = open === n ? null : n;
        chosen = n.quote && open ? n : null;
        lay();
      } else {
        chosen = chosen === n ? null : n;
        tell();
      }
    });
    return b;
  }
  make(root, "root");
  for (const n of branches) {
    make(n, "branch");
    n.kids = under(n.id);
    if (n.kids.length) add(n.b, "i", "", String(n.kids.length));
  }

  function tell() {
    for (const n of PAPER) n.b?.setAttribute("aria-pressed", String(n === chosen));
    quote.replaceChildren();
    if (chosen?.quote) {
      add(quote, "q", "", chosen.quote);
      const where = `Page ${chosen.page}${chosen.section ? `, ${chosen.section.replace(/^[\d.]+\s*/, "")}` : ""}`;
      add(
        quote,
        "span",
        "",
        chosen.weak ? `${where}. The paper only partly supports this point.` : where,
      );
    } else
      quote.textContent = open
        ? "Click a point to see its sentence."
        : "Open a branch to see its points.";
    const list = live.classList.contains("list");
    if (list && chosen) chosen.b.after(quote);
    else live.append(quote);
  }

  const place = (n, x, y) => {
    n.x = x;
    n.y = y;
    n.b.style.transform = `translate(${x}px, ${y}px)`;
  };
  /** Runs straight past the neighbors in its column, then bends. */
  function curve(x1, y1, bend, x2, y2, n) {
    const p = document.createElementNS(NS, "path");
    const mid = (bend + x2) / 2;
    p.setAttribute("d", `M${x1} ${y1} H${bend} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
    p.style.stroke = n.b.style.getPropertyValue("--k");
    svg.append(p);
  }
  function lay() {
    live.classList.toggle("list", live.clientWidth < 560);
    for (const n of branches) {
      n.b.ariaExpanded = String(n === open);
      const count = n.b.querySelector("i");
      if (count) count.hidden = n === open;
      let last = n.b;
      for (const k of n.kids) {
        if (n === open && !k.b) make(k, "leaf");
        else if (n !== open && k.b) {
          k.b.remove();
          k.b = null;
        }
        if (k.b) {
          last.after(k.b);
          last = k.b;
        }
      }
    }
    svg.replaceChildren();
    tell();
    if (live.classList.contains("list")) return;
    const shown = PAPER.filter((n) => n.b);
    for (const n of shown) [n.w, n.h] = [n.b.offsetWidth, n.b.offsetHeight];
    // Claim, branches and points each keep a column, so opening one branch never hides another.
    const tall = (list, gap) => list.reduce((sum, n) => sum + n.h + gap, -gap);
    const stack = (list, gap, x, lead, middle, from) => {
      let y = middle - tall(list, gap) / 2;
      for (const n of list) {
        place(n, x, y);
        curve(from.x + from.w, from.y + from.h / 2, x - lead, x, y + n.h / 2, n);
        y += n.h + gap;
      }
    };
    place(root, 0, -root.h / 2);
    stack(branches, 12, root.w + 64, 64, 0, root);
    if (open?.kids.length) {
      const room = Math.max(0, (tall(branches, 12) - tall(open.kids, 8)) / 2);
      const middle = Math.max(-room, Math.min(room, open.y + open.h / 2));
      stack(
        open.kids,
        8,
        root.w + 64 + Math.max(...branches.map((n) => n.w)) + 60,
        56,
        middle,
        open,
      );
    }
    frame();
  }

  const show = () => {
    world.style.transform = `translate(${at.x}px, ${at.y}px) scale(${at.k})`;
  };
  function frame() {
    const shown = PAPER.filter((n) => n.b);
    const l = Math.min(...shown.map((n) => n.x));
    const t = Math.min(...shown.map((n) => n.y));
    const r = Math.max(...shown.map((n) => n.x + n.w));
    const b = Math.max(...shown.map((n) => n.y + n.h));
    const [w, h] = [pane.clientWidth, pane.clientHeight];
    const k = Math.min(1.15, (w - 48) / (r - l), (h - 48) / (b - t));
    at = { k, x: w / 2 - ((l + r) / 2) * k, y: h / 2 - ((t + b) / 2) * k };
    show();
  }
  function scale(by, x = pane.clientWidth / 2, y = pane.clientHeight / 2) {
    const k = Math.min(2.2, Math.max(0.35, at.k * by));
    at = { k, x: x - ((x - at.x) * k) / at.k, y: y - ((y - at.y) * k) / at.k };
    show();
  }

  let from = null;
  let drew = false;
  pane.addEventListener("pointerdown", (e) => {
    drew = false;
    if (e.button || e.target.closest(".zoom") || live.classList.contains("list")) return;
    from = [e.clientX, e.clientY];
  });
  addEventListener("pointermove", (e) => {
    if (!from) return;
    const [dx, dy] = [e.clientX - from[0], e.clientY - from[1]];
    if (!drew && Math.hypot(dx, dy) < 5) return;
    drew = true;
    pane.classList.add("held");
    at.x += dx;
    at.y += dy;
    from = [e.clientX, e.clientY];
    show();
  });
  for (const end of ["pointerup", "pointercancel"])
    addEventListener(end, () => {
      from = null;
      pane.classList.remove("held");
      setTimeout(() => {
        drew = false;
      });
    });
  // Plain scrolling stays with the page; holding Ctrl, or pinching a trackpad, zooms the map.
  pane.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey || live.classList.contains("list")) return;
      e.preventDefault();
      const box = pane.getBoundingClientRect();
      scale(Math.exp(-e.deltaY * 0.01), e.clientX - box.left, e.clientY - box.top);
    },
    { passive: false },
  );

  let wide = 0;
  new ResizeObserver(() => {
    if (live.clientWidth === wide) return;
    wide = live.clientWidth;
    lay();
  }).observe(live);
  document.fonts.ready.then(lay);
}
