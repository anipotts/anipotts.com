/** Tweaks for the blue: dark colors to compare, and the current's motion.
 *
 * Pull request previews show a "tweaks" button (PUBLIC_TWEAKS in preview.yml).
 * `astro dev` opens the same panel with ?motion. Production builds drop it.
 * Choices last for the tab and follow you between pages. "copy" puts them on
 * the clipboard, to go into AmbientFlow, the brand tokens or shared-currents.
 */
import { currentTuning, replaySharedCurrents } from "./shared-currents";

type Tier = keyof typeof currentTuning;
type Field = keyof (typeof currentTuning)["desktop"];
const FIELDS: [Field, string, number, number, number][] = [
  ["speed", "speed", 0, 4, 0.1],
  ["swell", "wave height", 0, 2, 0.05],
  ["push", "push from scrolling", 0, 0.003, 0.0001],
  ["arrive", "arrival, ms", 300, 3000, 50],
  ["cardDelay", "delay between cards, ms", 0, 300, 10],
  ["activeFps", "frames a second while scrolling", 30, 60, 30],
  ["tide", "page drift, px", 0, 40, 1],
];
/** Dark colors to compare. The first of each is the site's own, so it is
 * never painted over. */
const LOOKS = {
  waves: {
    royal: ["#3a62cc", "#345ac0", "#2f51b1", "#2a48a1", "#253f90"],
    sky: ["#2068b5", "#1d61ae", "#1a59a3", "#185097", "#164789"],
    lagoon: ["#0b7090", "#0c6687", "#0d5a7c", "#0e4e70", "#0f4265"],
    indigo: ["#4a55cf", "#424bbd", "#3a42ab", "#323999", "#2b3187"],
    before: ["#24509c", "#1f4490", "#1c3a86", "#1a327c", "#172b70"],
  },
  page: {
    deeper: ["#152f73", "#112662", "#0e1f53", "#0b1845", "#081236"],
    lighter: ["#1f4298", "#193682", "#142b6c", "#0f2158", "#0a1843"],
    darkest: ["#101f4c", "#0d1a43", "#0b163a", "#091231", "#070e28"],
  },
} satisfies Record<string, Record<string, string[]>>;
type Look = keyof typeof LOOKS;
/** The darkest page comes close to the card's own ground, so cards lift. */
const LIFTED = "#1a2650";
const STORE = "current-tuner";
const defaults = structuredClone(currentTuning);
const compact = matchMedia("(max-width: 1023px)");
const tier = (): Tier => (compact.matches ? "compact" : "desktop");

type Saved = {
  values?: typeof currentTuning;
  looks?: Partial<Record<Look, string>>;
  surfaces?: boolean;
  folded?: boolean;
};
function read(): Saved | null {
  try {
    const raw = sessionStorage.getItem(STORE);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}
let saved: Saved = {};
function save() {
  try {
    sessionStorage.setItem(
      STORE,
      JSON.stringify({ ...saved, values: currentTuning }),
    );
  } catch {}
}

const chosen = (look: Look) => {
  const names = Object.keys(LOOKS[look]);
  const name = saved.looks?.[look];
  // A tab can remember a color that has since been renamed.
  return name && names.includes(name) ? name : names[0];
};
/** The colors to paint, or nothing for the site's own. */
const blues = (look: Look) =>
  Object.entries(LOOKS[look])
    .slice(1)
    .find(([name]) => name === chosen(look))?.[1];
/** Paints the chosen colors over the site's own, in dark mode only. The client
 * router replaces the head, so this runs again on every page. */
function paint() {
  const list = (name: string, values: string[]) =>
    values.map((value, i) => `--${name}-${i + 1}:${value}!important`).join(";");
  const waves = blues("waves");
  const page = blues("page");
  let css = "";
  if (waves)
    css += `html[data-theme="dark"] .ambient-flow{${list("flow", waves)}}`;
  if (page)
    css += `html[data-theme="dark"]{${list("tide", page)};--color-background:${page[0]}!important}html[data-theme="dark"]:not([data-deep-canvas],.editorial-detail),html[data-theme="dark"]:not([data-deep-canvas],.editorial-detail) body{background-color:${page[0]}!important}`;
  if (chosen("page") === "darkest")
    css += `html[data-theme="dark"] :is(.work-card,.writing-card,.experience-feature,.press-mention,.writing-sheet){--paper-surface:${LIFTED}!important;--paper-surface-hover:${LIFTED}!important}`;
  let style = document.getElementById("current-tuner-colors");
  if (!style) {
    style = document.createElement("style");
    style.id = "current-tuner-colors";
    document.head.appendChild(style);
  }
  style.textContent = css;
  // The canvas past the page's ends and the phone's browser bar follow along.
  (window as Window & { __apCanvasSync?: () => void }).__apCanvasSync?.();
}

// Surfaces that carry the moving currents, and the still geometry around them.
const MOVING: [string, string][] = [
  [".page-current", "page tide: slow drift"],
  [".press-mention", "press feature"],
  [".experience-feature", "featured work"],
  [".work-card", "work card"],
  [".writing-sheet", "writing list"],
];
const STILL: [string, string][] = [
  [".detail-waves", "article header waves: still, morph on open"],
];

let panel: HTMLElement | undefined;
let layer: HTMLElement | undefined;
function outline() {
  layer?.remove();
  layer = undefined;
  if (!saved.surfaces) return;
  layer = document.createElement("div");
  layer.className = "current-tuner-surfaces";
  const mark = (el: Element, label: string, still: boolean) => {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const tag = document.createElement("div");
    tag.dataset.still = String(still);
    tag.style.cssText = `left:${box.left + scrollX}px;top:${box.top + scrollY}px;width:${box.width}px;height:${box.height}px`;
    tag.innerHTML = `<span></span>`;
    tag.firstElementChild!.textContent = label;
    layer!.appendChild(tag);
  };
  for (const [selector, label] of MOVING)
    document
      .querySelectorAll(
        selector === ".page-current"
          ? selector
          : `${selector}:has(> [data-shared-current])`,
      )
      .forEach((el) =>
        mark(
          el,
          selector === ".page-current"
            ? label
            : `${label}: arrives, drifts, pushed`,
          false,
        ),
      );
  for (const [selector, label] of STILL)
    document.querySelectorAll(selector).forEach((el) => mark(el, label, true));
  document.body.appendChild(layer);
}

function render() {
  if (!panel) {
    panel = document.createElement("aside");
    panel.className = "current-tuner";
    panel.setAttribute("aria-label", "current tuner");
    panel.innerHTML = `<style>
      .current-tuner{position:fixed;left:12px;bottom:12px;z-index:2147483000;width:min(336px,calc(100vw - 24px));max-height:calc(100svh - 24px);overflow:auto;padding:10px;border-radius:.9rem;background:#0a1626;color:#eaf2fd;font:500 12px/1.35 ui-sans-serif,system-ui,-apple-system,sans-serif;box-shadow:0 8px 30px rgb(0 0 0/.25)}
      .current-tuner button{all:unset;cursor:pointer;padding:7px 10px;border-radius:.6rem;background:rgb(255 255 255/.08)}
      .current-tuner button:hover{background:rgb(255 255 255/.16)}
      .current-tuner button[aria-pressed=true]{background:#2d6cd3;color:#fff}
      .current-tuner button:focus-visible,.current-tuner input:focus-visible{outline:2px solid #2d6cd3;outline-offset:2px}
      .current-tuner [data-row]{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
      .current-tuner [data-tier]{margin-right:auto;color:#b8c5d8}
      .current-tuner label{display:grid;grid-template-columns:1fr auto;gap:2px 8px;margin-top:8px;color:#b8c5d8}
      .current-tuner output{color:#eaf2fd;font-variant-numeric:tabular-nums}
      .current-tuner input{grid-column:1/-1;width:100%;accent-color:#2d6cd3}
      .current-tuner fieldset{all:unset;display:flex;flex-wrap:wrap;gap:4px;margin-top:10px}
      .current-tuner legend,.current-tuner summary,.current-tuner [data-note]{padding:0;margin-bottom:5px;color:#b8c5d8}
      .current-tuner fieldset button{display:flex;align-items:center;gap:6px}
      .current-tuner i{display:block;width:26px;height:14px;border-radius:4px}
      .current-tuner details{margin-top:10px}
      .current-tuner summary{cursor:pointer;margin:0;padding:4px 0}
      .current-tuner summary:focus-visible{outline:2px solid #2d6cd3;outline-offset:2px}
      .current-tuner [data-note]{margin:10px 0 0}
      html[data-theme=dark] .current-tuner [data-note],html:not([data-theme=dark]) .current-tuner fieldset{display:none}
      .current-tuner[data-folded=true]{width:auto;padding:4px}
      .current-tuner[data-folded=true] :is([data-body],[data-tier],button:not([data-fold])){display:none}
      .current-tuner-surfaces{position:absolute;inset:0 auto auto 0;z-index:2147482999;pointer-events:none}
      .current-tuner-surfaces div{position:absolute;box-sizing:border-box;border:2px dashed #ff3d9a;border-radius:16px}
      .current-tuner-surfaces div[data-still=true]{border-color:#2fd3b5;border-radius:0}
      .current-tuner-surfaces span{position:absolute;left:6px;top:6px;padding:2px 6px;border-radius:6px;background:#ff3d9a;color:#fff;font:600 11px/1.3 ui-sans-serif,system-ui,sans-serif}
      .current-tuner-surfaces div[data-still=true] span{background:#2fd3b5;color:#06231d}
    </style><div data-row></div><div data-body><p data-note>the colors here are for dark mode. switch to dark to try them.</p><div data-looks></div><details><summary>motion, <span data-tier></span></summary><div data-fields></div></details></div>`;
    const row = panel.querySelector("[data-row]")!;
    const button = (text: string, act: () => void, pressed?: () => boolean) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.addEventListener("click", () => {
        act();
        if (pressed) b.setAttribute("aria-pressed", String(pressed()));
      });
      if (pressed) b.setAttribute("aria-pressed", String(pressed()));
      row.appendChild(b);
      return b;
    };
    button("tweaks", () => {
      saved.folded = !saved.folded;
      save();
      render();
    }).dataset.fold = "";
    button("replay", replaySharedCurrents);
    button(
      "surfaces",
      () => {
        saved.surfaces = !saved.surfaces;
        save();
        outline();
      },
      () => Boolean(saved.surfaces),
    );
    const copy = button("copy", () => {
      const text = `waves: ${chosen("waves")}, page: ${chosen("page")}\n${JSON.stringify(currentTuning, null, 2)}`;
      const said = (word: string) => {
        copy.textContent = word;
        setTimeout(() => (copy.textContent = "copy"), 1200);
      };
      navigator.clipboard?.writeText(text).then(
        () => said("copied"),
        () => said("blocked"),
      );
    });
    button("reset", () => {
      Object.assign(currentTuning.desktop, defaults.desktop);
      Object.assign(currentTuning.compact, defaults.compact);
      delete saved.looks;
      save();
      render();
    });
    const looks = panel.querySelector("[data-looks]")!;
    for (const look of Object.keys(LOOKS) as Look[]) {
      const set = document.createElement("fieldset");
      set.innerHTML = `<legend></legend>`;
      set.firstElementChild!.textContent =
        look === "waves" ? "waves in cards" : "page behind";
      for (const [name, colors] of Object.entries(LOOKS[look])) {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.look = look;
        b.dataset.name = name;
        const swatch = document.createElement("i");
        swatch.style.background = `linear-gradient(90deg,${colors.join()})`;
        b.appendChild(swatch);
        b.appendChild(document.createTextNode(name));
        b.addEventListener("click", () => {
          saved.looks = { ...saved.looks, [look]: name };
          save();
          render();
        });
        set.appendChild(b);
      }
      looks.appendChild(set);
    }
    const fields = panel.querySelector("[data-fields]")!;
    for (const [key, name, min, max, step] of FIELDS) {
      const label = document.createElement("label");
      label.innerHTML = `<span></span><output></output><input type="range">`;
      label.querySelector("span")!.textContent = name;
      const input = label.querySelector("input")!;
      Object.assign(input, { min, max, step });
      input.dataset.field = key;
      input.addEventListener("input", () => {
        currentTuning[tier()][key] = Number(input.value);
        label.querySelector("output")!.textContent = input.value;
        save();
      });
      fields.appendChild(label);
    }
  }
  if (!panel.isConnected) document.body.appendChild(panel);
  panel.dataset.folded = String(Boolean(saved.folded));
  panel
    .querySelector("[data-fold]")!
    .setAttribute("aria-expanded", String(!saved.folded));
  panel.querySelector("[data-tier]")!.textContent =
    tier() === "compact" ? "under 1024px wide" : "1024px wide and up";
  panel
    .querySelectorAll<HTMLElement>("[data-look]")
    .forEach((b) =>
      b.setAttribute(
        "aria-pressed",
        String(chosen(b.dataset.look as Look) === b.dataset.name),
      ),
    );
  paint();
  panel
    .querySelectorAll<HTMLInputElement>("input[data-field]")
    .forEach((input) => {
      const value = currentTuning[tier()][input.dataset.field as Field];
      input.value = String(value);
      input.parentElement!.querySelector("output")!.textContent = String(value);
    });
}

/** `shown` puts the closed panel on every page, as previews do. */
export function installTuner(shown = false) {
  const param = new URLSearchParams(location.search).get("motion");
  if (param === "off") {
    try {
      sessionStorage.removeItem(STORE);
    } catch {}
    return;
  }
  const stored = read();
  if (!stored && param === null && !shown) return;
  saved = stored ?? { folded: param === null };
  if (saved.values) {
    Object.assign(currentTuning.desktop, saved.values.desktop);
    Object.assign(currentTuning.compact, saved.values.compact);
  }
  save();
  render();
  outline();
  compact.addEventListener("change", render);
  window.addEventListener("resize", outline);
  document.addEventListener("astro:after-swap", paint);
  document.addEventListener("astro:page-load", () => {
    render();
    // Measure once the page's own entrance has placed the cards.
    setTimeout(outline, 1000);
  });
  setTimeout(outline, 1000);
}
