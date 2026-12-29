import { navigate } from "astro:transitions/client";
import { wakeCurrent } from "../lib/shared-currents";

const modes = ["flow", "turn", "cascade"];
const requested = new URL(location.href).searchParams.get("motion") || "";
const saved = sessionStorage.getItem("water-motion") || "";
let mode = modes.includes(requested)
  ? requested
  : modes.includes(saved)
    ? saved
    : modes[0];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const visible = (el: Element) => {
  const box = el.getBoundingClientRect();
  return box.top < innerHeight && box.bottom > 0 && box.width > 0;
};
function choreograph(enter: boolean) {
  if (reduced.matches) return [];
  const main = document.querySelector("main");
  if (!main) return [];
  const items = Array.from(
    main.querySelectorAll<HTMLElement>(
      "h1, .hero-summary, .page-hero > :not(h1), .head-row, .work-card, .writing-card, .press-mention, .experience-feature, .section-label, main > section:not(:has(h1,.work-card,.writing-card,.section-label,.press-mention,.experience-feature))",
    ),
  ).filter(visible);
  const targets = items.filter(
    (el) => !items.some((other) => other !== el && other.contains(el)),
  );
  return targets.map((el, i) => {
    const title = el.tagName === "H1";

    const dx = enter ? -1 : 1;
    const delay = Math.min(i, 6) * (enter ? 48 : 12);
    const start: Keyframe =
      mode === "turn"
        ? {
            transform: `perspective(1100px) rotateY(${dx * (title ? 65 : 24)}deg) scaleX(.96)`,
            opacity: 0,
          }
        : mode === "cascade"
          ? {
              transform: `translateX(${dx * (title ? 18 : 32)}px) scaleX(${title ? 1 : 0.96})`,
              filter: title ? "blur(6px)" : "none",
              opacity: 0,
            }
          : {
              transform: `scaleX(${enter ? 0.97 : 1.015})`,
              opacity: 1,
            };
    const finish: Keyframe = { transform: "none", filter: "none", opacity: 1 };
    return el.animate(enter ? [start, finish] : [finish, start], {
      duration: enter ? 560 : 185,
      delay,
      fill: enter ? "backwards" : "forwards",
      easing: enter
        ? "cubic-bezier(.16,.8,.24,1)"
        : "cubic-bezier(.55,0,.9,.55)",
    });
  });
}
function drawControls() {
  const panel = document.querySelector<HTMLElement>("[data-motion-preview]");
  if (!panel) return;
  const buttons = panel.querySelectorAll("button");
  buttons.forEach((button, i) => {
    if (i < modes.length)
      button.setAttribute("aria-pressed", String(mode === modes[i]));
    button.onclick = () => {
      if (i < modes.length) {
        mode = modes[i];
        sessionStorage.setItem("water-motion", mode);
        drawControls();
        if (!reduced.matches) {
          wakeCurrent();
          choreograph(true);
        }
      } else void navigate(location.pathname === "/" ? "/work" : "/");
    };
  });
}
drawControls();
document.addEventListener("astro:after-swap", drawControls);
document.addEventListener("water:leave", (event) => {
  const { signal } = (event as CustomEvent).detail;
  const animations = choreograph(false);
  signal.addEventListener(
    "abort",
    () => animations.forEach((a) => a.cancel()),
    { once: true },
  );
});
document.addEventListener("water:enter", () => {
  choreograph(true);
});
