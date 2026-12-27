type CanvasWindow = Window & { __apCanvasSync?: () => void };
const installed = new WeakMap<Document, () => void>();

/** Keep the browser canvas beside the visible surface, so pulling past either
 * end of a page shows the color that end finishes on. Artwork retains its own
 * palette; only the canvas behind it changes. */
export function syncPageCanvas(doc: Document): void {
  const previous = installed.get(doc);
  if (previous) {
    previous();
    return;
  }
  const win = doc.defaultView as CanvasWindow | null;
  if (!win) return;
  let frame: number | undefined;
  const eligible = () => doc.documentElement.matches(".editorial-detail");
  const tidal = () => Boolean(doc.querySelector("body > .page-current"));
  let step = 0;
  /** On a listing the tide deepens down the page: past the middle the canvas
   * is the bottom's blue, and the browser's bar follows the blue under it. */
  const refreshTide = () => {
    const root = doc.documentElement;
    const room = root.scrollHeight - win.innerHeight;
    const on = tidal();
    const deep = on && room > 1 && win.scrollY > room / 2;
    const next = on
      ? 1 +
        Math.round(
          4 * Math.min(1, Math.max(0, win.scrollY / root.scrollHeight)),
        )
      : 0;
    const changed =
      root.hasAttribute("data-deep-canvas") !== deep || next !== step;
    if (root.hasAttribute("data-deep-canvas") !== deep)
      root.toggleAttribute("data-deep-canvas", deep);
    // A page that fits shows both ends at once, and the canvas has one color.
    root.toggleAttribute("data-fits", on && room <= 1);
    step = next;
    return changed;
  };
  const refresh = (force = true) => {
    const root = doc.documentElement;
    let reading = false;
    if (eligible()) {
      const sheet = doc.querySelector("[data-detail-sheet]");
      if (sheet) reading = sheet.getBoundingClientRect().top <= 0;
      // Short project pages reach the footer while the header is still visible.
      // Match paper at the page end, including pages that cannot scroll at all.
      reading ||=
        win.scrollY > 0 &&
        win.scrollY + win.innerHeight >= root.scrollHeight - 1;
      reading ||=
        root.scrollHeight <= win.innerHeight &&
        Boolean(doc.querySelector("body > .foot"));
    }
    const changed = root.hasAttribute("data-reading-canvas") !== reading;
    if (changed) root.toggleAttribute("data-reading-canvas", reading);
    const moved = refreshTide();
    if (!force && !changed && !moved) return;
    root.style.colorScheme = root.dataset.theme === "dark" ? "dark" : "light";
    const style = win.getComputedStyle(root);
    const color =
      (step > 1 && style.getPropertyValue(`--tide-${step}`).trim()) ||
      style.backgroundColor;
    const meta = doc.querySelector('meta[name="theme-color"]');
    if (
      color &&
      color !== "transparent" &&
      color !== "rgba(0, 0, 0, 0)" &&
      meta?.getAttribute("content") !== color
    ) {
      meta?.setAttribute("content", color);
    }
  };
  const schedule = () => {
    if (frame !== undefined || !(eligible() || tidal())) return;
    frame = win.requestAnimationFrame(() => {
      frame = undefined;
      refresh(false);
    });
  };
  const sync = () => refresh();
  installed.set(doc, sync);
  // Reuse the early Shell theme observer and pageshow handler. Their callback
  // delegates here once the body and this module are available.
  win.__apCanvasSync = sync;
  win.addEventListener("scroll", schedule, { passive: true });
  win.addEventListener("resize", schedule, { passive: true });
  win.addEventListener("pagehide", () => {
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    frame = undefined;
  });
  doc.addEventListener("astro:after-swap", sync);
  doc.addEventListener("astro:page-load", sync);
  sync();
}
