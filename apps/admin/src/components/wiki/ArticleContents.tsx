import React, { useEffect, useMemo, useRef, useState } from "react";
import { IconButton } from "@astryxdesign/core/IconButton";
import {
  CaretDownIcon,
  CaretRightIcon,
  ListBulletsIcon,
  LockSimpleIcon,
} from "@phosphor-icons/react";

export type ContentsEntry = {
  id: string;
  title: string;
  /** Private and covered: its subsections stay out of the list. */
  locked: boolean;
  children: { id: string; title: string; locked: boolean }[];
};

/** Past this many lines, only the section being read shows its subsections. */
const OPEN_LINES = 16;
/** How far down the page a heading counts as being read. */
const READING_LINE = 140;

/** Main scrolls beside the sidebar; on a small screen the document does. */
function scroller(): Element | null {
  const main = document.getElementById("astryx-app-shell-main");
  return main && getComputedStyle(main).overflowY !== "visible"
    ? main
    : document.scrollingElement;
}

/** The heading being read. A link just followed wins while its heading is in
 * view, since the last short sections can never reach the top. */
function useReading(ids: readonly string[]) {
  const [reading, setReading] = useState<string | null>(null);
  const followed = useRef<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const headings = ids
        .map((id) => document.getElementById(id))
        .filter((node) => node !== null);
      if (!headings.length) return;
      const tops = headings.map((node) => node.getBoundingClientRect().top);
      const pinned = followed.current
        ? headings.findIndex((node) => node.id === followed.current)
        : -1;
      if (pinned >= 0 && tops[pinned]! >= 0 && tops[pinned]! < innerHeight)
        return setReading(headings[pinned]!.id);
      let at = tops.findLastIndex((top) => top <= READING_LINE);
      const pane = scroller();
      if (
        pane &&
        pane.scrollTop > 0 &&
        pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 4
      )
        at = tops.length - 1;
      setReading(at < 0 ? null : headings[at]!.id);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(read);
    };
    const release = () => {
      followed.current = null;
    };
    read();
    // Scroll events do not bubble, so capture hears whichever one scrolls.
    document.addEventListener("scroll", schedule, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", schedule);
    window.addEventListener("wheel", release, { passive: true });
    window.addEventListener("touchmove", release, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      window.removeEventListener("wheel", release);
      window.removeEventListener("touchmove", release);
    };
  }, [ids]);
  const follow = (id: string) => {
    followed.current = id;
    setReading(id);
  };
  return [reading, follow] as const;
}

export function ArticleContents({ entries }: { entries: ContentsEntry[] }) {
  const ids = useMemo(
    () =>
      entries.flatMap(({ id, children }) => [id, ...children.map((c) => c.id)]),
    [entries],
  );
  const [reading, follow] = useReading(ids);
  const [listed, setListed] = useState(false);
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(
    new Map(),
  );
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    // Keep the current line in view inside a list longer than the screen,
    // without moving the page.
    const pane = nav.current;
    const link = pane?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!pane || !link || pane.scrollHeight <= pane.clientHeight) return;
    const line = link.getBoundingClientRect();
    const box = pane.getBoundingClientRect();
    if (line.top < box.top + 40) pane.scrollTop += line.top - box.top - 40;
    else if (line.bottom > box.bottom - 40)
      pane.scrollTop += line.bottom - box.bottom + 40;
  }, [reading]);
  const link = ({ id, title, locked }: Omit<ContentsEntry, "children">) => (
    <a
      href={`#${id}`}
      aria-current={reading === id ? "true" : undefined}
      onClick={() => follow(id)}
    >
      <span>{title}</span>
      {locked && (
        <LockSimpleIcon weight="regular" aria-label="Private section" />
      )}
    </a>
  );
  return (
    <nav
      ref={nav}
      aria-label="Contents"
      className="wiki-article-contents"
      data-listed={listed}
    >
      <p className="wiki-article-contents-title">Contents</p>
      <button
        type="button"
        className="wiki-article-contents-toggle"
        aria-expanded={listed}
        onClick={() => setListed(!listed)}
      >
        <ListBulletsIcon weight="regular" aria-hidden="true" />
        <span>Contents</span>
        <CaretDownIcon weight="regular" aria-hidden="true" />
      </button>
      <ol className="admin-fold" hidden={!listed}>
        {entries.map((entry) => {
          const { id, title, children } = entry;
          const within =
            reading === id || children.some((child) => child.id === reading);
          const open = toggled.get(id) ?? (ids.length <= OPEN_LINES || within);
          return (
            <li key={id} data-within={within || undefined}>
              <div>
                {link(entry)}
                {children.length > 0 && (
                  <IconButton
                    label={`${open ? "Hide" : "Show"} parts of ${title}`}
                    tooltip={open ? "Hide subsections" : "Show subsections"}
                    size="sm"
                    variant="ghost"
                    aria-expanded={open}
                    className="wiki-article-contents-fold"
                    icon={
                      <CaretRightIcon weight="regular" aria-hidden="true" />
                    }
                    onClick={() => setToggled(new Map(toggled).set(id, !open))}
                  />
                )}
              </div>
              {children.length > 0 && (
                <ol className="admin-fold" hidden={!open}>
                  {children.map((child) => (
                    <li key={child.id}>{link(child)}</li>
                  ))}
                </ol>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
