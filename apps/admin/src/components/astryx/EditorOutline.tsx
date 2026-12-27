import React, { useEffect, useState } from "react";

export type OutlineItem = { id: string; label: string };

/** How far under the window's top a section counts as the one being edited:
 * below the sticky editor bar, on phones below both bars. */
const READING_LINE = 180;

/**
 * A long page's sections. Beside the fields it is a column that stays put
 * and marks the section being edited; without the room it is one row of links
 * above them (styles/editor.css, `.editor-outlined`).
 */
export function EditorOutline({
  label,
  items,
}: {
  label: string;
  items: OutlineItem[];
}) {
  const ids = items.map((item) => item.id).join(" ");
  const [current, setCurrent] = useState(items[0]?.id);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const all = ids.split(" ");
      const passed = all.filter((id) => {
        const node = document.getElementById(id);
        return node && node.getBoundingClientRect().top <= READING_LINE;
      });
      setCurrent(passed.at(-1) ?? all[0]);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(measure);
    };
    measure();
    // Main scrolls on desktop and the document on phones; capture hears both.
    document.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [ids]);
  return (
    <nav aria-label={label} className="editor-outline">
      {items.map((item) => (
        <a
          key={item.id}
          href={`#${item.id}`}
          aria-current={item.id === current ? "location" : undefined}
          // Moving about the page is not a step Back should undo.
          onClick={(event) => {
            event.preventDefault();
            document.getElementById(item.id)?.scrollIntoView();
          }}
        >
          {item.label}
        </a>
      ))}
    </nav>
  );
}
