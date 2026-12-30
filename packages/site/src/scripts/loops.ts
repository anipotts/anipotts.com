/** One control in the footer holds every looping cover still, and the choice
 * lasts. A drawing is an image, so it is stilled by its own reduced motion
 * rule: the condition around that rule is swapped for one that always holds. */
const KEY = "covers";
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const MOVING = "@media(prefers-reduced-motion:reduce)";
const STILL = "@media(min-width:0)";

let still = false;

function apply() {
  // Browsers can keep a cached SVG animating when the OS setting changes.
  const paused = still || reduced.matches;
  const loops = document.querySelectorAll<HTMLImageElement>("img[data-loop]");
  for (const image of loops) {
    const { src } = image;
    const next = src.startsWith("data:")
      ? src.replace(paused ? MOVING : STILL, paused ? STILL : MOVING)
      : src.replace(/(?:\.still)?\.svg$/u, paused ? ".still.svg" : ".svg");
    if (src !== next) image.src = next;
  }
  const control = document.querySelector<HTMLElement>("[data-loops]");
  if (!control) return;
  control.hidden = !loops.length || reduced.matches;
  control.toggleAttribute("data-still", still);
  control.querySelector("span")!.textContent = still
    ? "play covers"
    : "pause covers";
}

export function mountLoops() {
  try {
    still = localStorage.getItem(KEY) === "still";
  } catch {
    // Storage can be off. The control still works for this visit.
  }
  apply();
  reduced.addEventListener("change", apply);
  document.addEventListener("astro:after-swap", apply);
  document.addEventListener("click", ({ target }) => {
    if (!(target instanceof Element) || !target.closest("[data-loops]")) return;
    still = !still;
    try {
      localStorage.setItem(KEY, still ? "still" : "moving");
    } catch {
      // Same as above.
    }
    apply();
  });
}
