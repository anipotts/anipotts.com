/** A project card and its page share a cover, an icon and a title. This names
 * those three for the browser to carry, so the card opens into the page and the
 * page folds back into the card. The water around them is `peelCover`. */
import { peelCover, type Area, type CoverPlaces } from "@anipotts/brand/tide";

type Move = { back: boolean; page: string; list: string };

const PARTS = {
  "project-cover": [".cover-frame", ".project-visual .cover-frame"],
  "project-mark": [".card-mark", ".project-tile"],
  "project-title": [".card-line__name", ".project-identity h1"],
} as const;

/** Only the page has these. They leave first and arrive last. */
const WORDS = [
  ".project-summary",
  ".project-foot",
  ".project-visual .project-media__hint",
];

const isPage = (doc: Document) =>
  !!doc.querySelector(PARTS["project-cover"][1]);
const cardIn = (doc: Document, path: string) =>
  [...doc.querySelectorAll<HTMLElement>("a.experience-feature")].find(
    (card) =>
      card.getAttribute("href") === path && card.querySelector(".cover-frame"),
  );
const area = (el: Element): Area => {
  const { x, y, width, height } = el.getBoundingClientRect();
  return { x, y, width, height };
};
const inView = ({ y, height }: Area) => y + height > 0 && y < innerHeight;

const pageCover = () =>
  area(document.querySelector(PARTS["project-cover"][1])!);

function name(card: HTMLElement | null) {
  for (const [part, [inCard, onPage]] of Object.entries(PARTS))
    (card ?? document)
      .querySelector<HTMLElement>(card ? inCard : onPage)
      ?.style.setProperty("view-transition-name", part);
  if (!card)
    WORDS.forEach((words, index) => {
      const style = document.querySelector<HTMLElement>(words)?.style;
      style?.setProperty("view-transition-name", `project-words-${index}`);
      style?.setProperty("view-transition-class", "project-words");
    });
}
function forget() {
  for (const el of document.querySelectorAll<HTMLElement>(
    [...Object.values(PARTS).flat(), ...WORDS].join(),
  )) {
    el.style.removeProperty("view-transition-name");
    el.style.removeProperty("view-transition-class");
  }
}

const scrolls = new Map<string, number>();
let from: Omit<CoverPlaces, "landing"> | undefined;
let landing: Area | undefined;
let latest: Move | undefined;
let playing: HTMLImageElement | null = null;

const loopIn = (root: HTMLElement) =>
  root.querySelector<HTMLImageElement>(".cover-frame > img[data-loop]");
/** A browser restarts a loop that nothing shows. A dot of it outside the body
 * stays through the swap, so the loop plays on while its card opens. */
function hold(loop: HTMLImageElement | null) {
  if (!loop) return;
  playing = new Image(1, 1);
  playing.src = loop.src;
  playing.alt = "";
  playing.ariaHidden = "true";
  playing.style.cssText = "position:fixed;top:0;left:0;pointer-events:none";
  document.documentElement.appendChild(playing);
}
function release() {
  playing?.remove();
  delete document.documentElement.dataset.playing;
  playing = null;
}

const measure = (card: HTMLElement) => {
  const style = getComputedStyle(card);
  return {
    card: area(card),
    cover: area(card.querySelector(".cover-frame")!),
    radius: parseFloat(style.borderTopLeftRadius) || 0,
    paper: style.backgroundColor,
  };
};

/** Before the browser takes its picture of the old page. Undefined when the
 * two pages do not share a cover that is on screen. */
export function prepareCover(
  to: string,
  here: string,
  next: Document,
): Move | undefined {
  from = latest = undefined;
  release();
  forget();
  if (isPage(next)) {
    const card = cardIn(document, to);
    if (!card) return;
    const found = measure(card);
    if (!inView(found.cover)) return;
    from = found;
    scrolls.set(here, scrollY);
    name(card);
    hold(loopIn(card));
    return { back: false, page: to, list: here };
  }
  const cover = isPage(document) && cardIn(next, here);
  if (!cover) return;
  // Far down the page the cover is out of sight and cannot lead.
  landing = pageCover();
  if (!inView(landing)) return;
  name(null);
  hold(loopIn(document.querySelector<HTMLElement>(".project-visual")!));
  return { back: true, page: here, list: to };
}

/** Holds the transition. The returned function runs once the new page is in
 * the document and scrolled. */
export function carryCover(
  transition: ViewTransition,
  move: Move,
  traverse: boolean,
): () => void {
  const mount = peelCover(transition, move.back, () => ({
    ...from!,
    landing: landing!,
  }));
  latest = move;
  // A newer move may already have named its own pieces.
  const done = () => {
    if (latest !== move) return;
    forget();
    release();
  };
  void transition.finished.then(done, done);
  return () => {
    if (move.back) {
      const card = cardIn(document, move.page)!;
      if (!traverse) {
        // The link over a project returns to where its card was left.
        const saved = scrolls.get(move.list);
        if (saved !== undefined) scrollTo({ top: saved, behavior: "instant" });
        if (!inView(area(card)))
          card.scrollIntoView({ block: "center", behavior: "instant" });
      }
      from = measure(card);
      name(card);
    } else {
      landing = pageCover();
      name(null);
    }
    // The swap clears the root's attributes, so this one comes after it.
    document.documentElement.toggleAttribute("data-playing", !!playing);
    mount();
  };
}
