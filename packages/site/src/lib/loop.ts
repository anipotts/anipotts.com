import pictures from "../loops/loops.json";

interface Loop {
  /** The whole drawing, carried in the page itself. */
  src: string;
  width: number;
  height: number;
  color: string;
}

/** Each drawing moves by itself and holds still for reduced motion. */
const drawings = import.meta.glob<string>("../loops/*.svg", {
  eager: true,
  query: "?raw",
  import: "default",
});

const inline = (svg: string) =>
  `data:image/svg+xml,${svg
    .trim()
    .replaceAll('"', "'")
    .replace(/[%#<>&]/gu, encodeURIComponent)}`;

const loops = new Map<string, Loop>(
  Object.entries(pictures).flatMap(([picture, name]) => {
    const svg = drawings[`../loops/${name}.svg`];
    const size = svg?.match(/viewBox="0 0 (\d+) (\d+)"/u);
    const color = svg?.match(/<\/style><path fill="(#[0-9a-f]+)"/u)?.[1];
    if (!svg || !size || !color) throw new Error(`Unreadable loop: ${name}`);
    const drawn = {
      src: inline(svg),
      width: Number(size[1]),
      height: Number(size[2]),
      color,
    };
    return [
      [picture, drawn],
      [`/images/work/loops/${name}.svg`, drawn],
    ] as const;
  }),
);

/** The looping drawing of an uploaded cover. It is keyed by that picture, whose
 * name is a content hash, so a new upload in Admin takes the loop's place. The
 * sample records have no uploads and name the drawing itself. */
export function loop(picture: string): Loop | undefined {
  return loops.get(picture);
}
