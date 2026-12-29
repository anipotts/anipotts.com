// The paper and both sets of folds share the card's original viewBox.
// No snapshot of the page, card content or media is needed.
export function weaveSurface(
  host: HTMLElement,
  svg: SVGSVGElement,
  paths: SVGPathElement[],
  theme: boolean,
) {
  const paper = document.createElementNS("http://www.w3.org/2000/svg", "path");
  // Keep both inks legible where folds overlap, without changing the
  // actual paper colour or filtering the media above it.
  const base = theme
    ? getComputedStyle(host).getPropertyValue("--paper-surface")
    : "";
  const tint = (color: string, ground: string) =>
    `color-mix(in srgb,${ground} var(--fold-contrast, 0%),${color})`;
  const outgoing = paths.map((path) => {
    const old = path.cloneNode(false) as SVGPathElement;
    if (theme)
      old.setAttribute("fill", tint(getComputedStyle(path).fill, base));
    return old;
  });
  if (theme) {
    host.style.backgroundColor = base;
    for (const path of paths)
      path.style.fill = tint(
        path.getAttribute("fill")!,
        "var(--paper-surface)",
      );
    host.parentElement?.setAttribute("data-turning-paper", "");
    paper.setAttribute("fill", "var(--paper-surface)");
    svg.insertBefore(paper, paths[0]);
  }
  for (const path of outgoing) svg.insertBefore(path, paths[0]);
  // The outgoing set owns the current frame until the next draw.
  for (const path of paths) path.setAttribute("d", "");
  return {
    paint(folds: string[], surface: string, energy: number) {
      if (theme)
        svg.style.setProperty(
          "--fold-contrast",
          `${(energy * 32).toFixed(1)}%`,
        );
      if (theme) paper.setAttribute("d", surface);
      outgoing.forEach((path, i) => path.setAttribute("d", folds[i] ?? ""));
    },
    clear() {
      paper.remove();
      outgoing.forEach((path) => path.remove());
      if (theme) {
        svg.style.removeProperty("--fold-contrast");
        for (const path of paths) path.style.removeProperty("fill");
        host.style.removeProperty("background-color");
        host.parentElement?.removeAttribute("data-turning-paper");
      }
    },
  };
}
