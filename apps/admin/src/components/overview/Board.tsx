/** The board's boxes. What goes in each is AdminOverview's. */
import type { ReactNode } from "react";
import type { Icon } from "@phosphor-icons/react";
import { Withheld } from "../workspace/Workspace";
import "./board.css";

/** The grid. On Overview it is a list of tiles; around a single step it is
 * only a frame. */
export function Board({
  label,
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <div className="board">
      <ul className="board-grid" aria-label={label}>
        {children}
      </ul>
    </div>
  );
}

/** `next` is the card's own place, `beside` the one next to it, `wide` two
 * columns everywhere and `phone` two columns on a phone only. */
export function BoardCell({
  span,
  children,
}: {
  span?: "next" | "beside" | "wide" | "phone";
  children: ReactNode;
}) {
  return (
    <li className="board-cell" data-span={span}>
      {children}
    </li>
  );
}

export type TileState = "loading" | "hidden" | "ready";

/** One page's tile. Its box is the same in every state; `state` only decides
 * whether bars stand where the values go. */
export function Tile({
  name,
  href,
  external = false,
  icon: Glyph,
  span,
  tone,
  state,
  children,
}: {
  name: string;
  /** Null while where it goes is not known yet, or hidden. */
  href: string | null;
  /** Outside admin, in a new tab. */
  external?: boolean;
  icon: Icon;
  span?: "wide" | "phone";
  tone?: "bad";
  state: TileState;
  children: ReactNode;
}) {
  return (
    <BoardCell span={span}>
      <a
        className={`board-tile${state === "loading" ? " workspace-loading" : ""}`}
        href={href ?? undefined}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        data-tone={tone}
        data-still={state === "ready" ? undefined : ""}
        aria-busy={state === "loading" || undefined}
      >
        <span className="board-name">
          <Glyph weight="regular" aria-hidden="true" />
          {name}
        </span>
        <span key={state} className="board-value">
          {children}
        </span>
      </a>
    </BoardCell>
  );
}

/** A figure and the one line under it. Null is a value not drawn yet. */
export function TileFigure({
  figure,
  caption,
}: {
  figure: ReactNode | null;
  caption: ReactNode | null;
}) {
  return (
    <>
      <span className="board-figure">{figure ?? <Withheld />}</span>
      <span className="board-caption">
        {caption ?? <Withheld size="date" />}
      </span>
    </>
  );
}

/** What a tile says when it could not be read. */
export function TileDown({ children }: { children: string }) {
  return <span className="board-caption">{children}</span>;
}

/** Up to three lines, each with its time. Null is three on their way. */
export function TileLines({
  lines,
}: {
  lines: Array<{ key: string; text: ReactNode; time?: ReactNode }> | null;
}) {
  return (
    <span className="board-lines">
      {lines
        ? lines.map(({ key, text, time }) => (
            <span key={key} className="board-line">
              <span>{text}</span>
              {time && <span>{time}</span>}
            </span>
          ))
        : [0, 1, 2].map((line) => (
            <span key={line} className="board-line">
              <Withheld size="line" />
            </span>
          ))}
    </span>
  );
}

/** Still bars, all of one height, stand in for values not drawn. */
export function TileBars({
  values,
  count,
  caption,
}: {
  values: ReadonlyArray<number | null> | null;
  count: number;
  caption: ReactNode | null;
}) {
  const most = Math.max(1, ...(values ?? []).map((value) => value ?? 0));
  return (
    <>
      <span className="board-bars" aria-hidden="true">
        {Array.from({ length: count }, (_, at) => (
          <span
            key={at}
            data-empty={values?.[at] == null || undefined}
            style={{
              blockSize: values
                ? `${Math.round(((values[at] ?? 0) / most) * 100)}%`
                : "50%",
            }}
          />
        ))}
      </span>
      <span className="board-caption">
        {caption ?? <Withheld size="title" />}
      </span>
    </>
  );
}

export type DotTone = "good" | "bad" | "rest";
/** Three rows on a phone. More would not fit, and the caption counts all. */
export const DOTS = 45;

export function TileDots({
  tones,
  caption,
}: {
  tones: readonly DotTone[] | null;
  caption: ReactNode | null;
}) {
  return (
    <>
      <span className="board-dots" aria-hidden="true">
        {(tones ?? Array<DotTone>(DOTS).fill("rest"))
          .slice(0, DOTS)
          .map((tone, at) => (
            <span key={at} data-tone={tone} />
          ))}
      </span>
      <span className="board-caption">
        {caption ?? <Withheld size="title" />}
      </span>
    </>
  );
}
