const demo = document.getElementById("demo");
const buttons = [...demo.querySelectorAll("button")];
const path = demo.querySelector("path");
const dot = demo.querySelector("circle");
path.setAttribute("pathLength", "1");

function draw() {
  const from = demo.querySelector('[aria-pressed="true"]');
  const box = demo.getBoundingClientRect();
  const a = from.getBoundingClientRect();
  const line = document.getElementById(from.dataset.to).getClientRects()[0];
  const x1 = a.right - box.left + 4;
  const y1 = a.top + a.height / 2 - box.top;
  const x2 = line.left - box.left - 7;
  const y2 = line.top + line.height / 2 - box.top;
  // A sentence that starts mid-line is reached along the space above its words.
  const margin = demo.querySelector(".sheet").getBoundingClientRect().left - box.left + 26;
  const mid = (x1 + margin) / 2;
  const inLine = x2 > margin + 40;
  const y = inLine ? line.top - box.top + 1 : y2;
  const end = inLine ? `L${x2 - 6} ${y} Q${x2 + 4} ${y} ${x2 + 4} ${y2 - 5}` : `L${x2} ${y}`;
  path.setAttribute("d", `M${x1} ${y1} C${mid} ${y1} ${mid} ${y} ${margin} ${y} ${end}`);
  dot.setAttribute("cx", x1);
  dot.setAttribute("cy", y1);
}

for (const button of buttons)
  button.addEventListener("click", () => {
    for (const b of buttons) {
      b.setAttribute("aria-pressed", String(b === button));
      document.getElementById(b.dataset.to).classList.toggle("on", b === button);
    }
    draw();
    path.classList.remove("draw");
    path.getBoundingClientRect();
    path.classList.add("draw");
    if (innerWidth <= 860)
      document.getElementById(button.dataset.to).scrollIntoView({ block: "center" });
  });

new ResizeObserver(draw).observe(demo);
document.fonts.ready.then(draw);

const agent = navigator.userAgent;
const mine = /Windows/.test(agent)
  ? "windows"
  : /Mac OS X/.test(agent) && !/iPhone|iPad/.test(agent)
    ? "mac"
    : /Linux/.test(agent) && !/Android/.test(agent)
      ? "linux"
      : null;
const own = mine && document.getElementById(mine);
if (own) own.parentElement.prepend(own);
