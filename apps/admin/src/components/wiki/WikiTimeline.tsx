import React, {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { TimerIcon } from "@phosphor-icons/react";
import type {
  WikiEvent,
  WikiKind,
  WikiSummary,
} from "../../lib/private-reader-wiki";
import { countWikiKinds } from "../../lib/wiki-search";
import { wikiDate } from "../../lib/wiki-text";
import { StateNotice } from "../workspace/Workspace";
import { useWiki } from "./context";
import { WikiKindChips, wikiKindColor } from "./WikiKindChips";
import { WikiLine, WikiLink } from "./WikiText";
import "./timeline.css";

/** One moment. Articles that record the same line share it. */
type Moment = {
  key: string;
  at: string;
  text: string;
  articles: WikiSummary[];
};
/** `month` is 0 when only the year is known. */
type Month = { month: number; moments: Moment[] };
type Year = { year: number; count: number; months: Month[] };
type Order = "newest" | "oldest";

const MONTHS = Array.from({ length: 12 }, (_, index) =>
  wikiDate(`2000-${String(index + 1).padStart(2, "0")}`).replace(" 2000", ""),
);

export function timelineYears(
  events: readonly WikiEvent[],
  bySlug: ReadonlyMap<string, WikiSummary>,
  picked: ReadonlySet<WikiKind>,
  order: Order,
): Year[] {
  const moments = new Map<string, Moment>();
  for (const { at, text, slug } of events) {
    const article = bySlug.get(slug);
    if (!article || (picked.size && !picked.has(article.kind))) continue;
    const key = `${at} ${text}`;
    const known = moments.get(key);
    if (!known) moments.set(key, { key, at, text, articles: [article] });
    else if (!known.articles.includes(article)) known.articles.push(article);
  }
  const way = order === "newest" ? -1 : 1;
  const parts = (at: string) => at.split("-").map(Number);
  // What has no month leads its year, and what has no day leads its month,
  // whichever way time runs: neither has a place among the days.
  const rank = (value: number | undefined) => (value ? value * way : -100);
  const sorted = [...moments.values()].sort((a, b) => {
    const [yearA, monthA, dayA] = parts(a.at);
    const [yearB, monthB, dayB] = parts(b.at);
    return (
      (yearA! - yearB!) * way ||
      rank(monthA) - rank(monthB) ||
      rank(dayA) - rank(dayB)
    );
  });
  const years: Year[] = [];
  for (const moment of sorted) {
    const [year, month = 0] = parts(moment.at);
    if (years.at(-1)?.year !== year)
      years.push({ year: year!, count: 0, months: [] });
    const last = years.at(-1)!;
    last.count += 1;
    if (last.months.at(-1)?.month !== month)
      last.months.push({ month, moments: [] });
    last.months.at(-1)!.moments.push(moment);
  }
  return years;
}

const eventCount = (count: number) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? "event" : "events"}`;
const yearId = (year: number) => `wiki-time-${year}`;
const monthId = (year: number, month: number) => `wiki-time-${year}-${month}`;

/** "Sep 14" inside its month; a month or a year alone is said in full. */
function when(at: string) {
  const [, month, day] = at.split("-");
  return day
    ? `${MONTHS[Number(month) - 1]!.slice(0, 3)} ${Number(day)}`
    : wikiDate(at);
}

const YearSection = memo(function YearSection({ year }: { year: Year }) {
  return (
    <section
      className="wiki-time-year"
      id={yearId(year.year)}
      data-year={year.year}
      aria-labelledby={`${yearId(year.year)}-name`}
      // About how tall it will be, for the scrollbar's sake.
      style={
        {
          "--wiki-time-tall": `${year.count * 3.25 + year.months.length * 2 + 4}rem`,
        } as CSSProperties
      }
    >
      <header>
        <h2 id={`${yearId(year.year)}-name`} tabIndex={-1}>
          {year.year}
        </h2>
        <p>{eventCount(year.count)}</p>
      </header>
      <div className="wiki-time-months">
        {year.months.map(({ month, moments }) => (
          <section key={month} id={monthId(year.year, month)}>
            <h3>{month ? MONTHS[month - 1] : `Sometime in ${year.year}`}</h3>
            <ol>
              {moments.map(({ key, at, text, articles }) => (
                <li key={key} style={wikiKindColor(articles[0]!.kind)}>
                  <time dateTime={at}>{when(at)}</time>
                  <div>
                    <p>
                      <WikiLine text={text} />
                    </p>
                    <p className="wiki-time-from">
                      {articles
                        .filter(({ slug }) => !text.includes(`[[${slug}|`))
                        .map((article) => (
                          <WikiLink key={article.slug} slug={article.slug}>
                            {article.title}
                          </WikiLink>
                        ))}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </section>
  );
});

/** Events in each year, and in each month of the year being read. The years
 * are one slider: press, drag or use the arrow keys to go there. */
function Density({
  years,
  current,
  onYear,
  onMonth,
}: {
  years: readonly Year[];
  current: number;
  onYear: (year: number) => void;
  onMonth: (year: number, month: number) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [aim, setAim] = useState<number | null>(null);
  const dragging = useRef(false);
  const byYear = useMemo(
    () => new Map(years.map((year) => [year.year, year])),
    [years],
  );
  const first = Math.min(...byYear.keys());
  const last = Math.max(...byYear.keys());
  const span = last - first + 1;
  const most = Math.max(...years.map(({ count }) => count));
  const all = Array.from({ length: span }, (_, index) => first + index);
  const shown = aim ?? current;
  const count = byYear.get(shown)?.count ?? 0;
  const months = byYear.get(current)?.months ?? [];
  const inMonth = (month: number) =>
    months.find((found) => found.month === month)?.moments.length ?? 0;
  const mostInMonth = Math.max(1, ...MONTHS.map((_, i) => inMonth(i + 1)));
  const at = (event: React.PointerEvent) => {
    const box = strip.current!.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    return first + Math.min(span - 1, Math.max(0, Math.floor(share * span)));
  };
  const step = (from: number, by: 1 | -1) => {
    let year = from + by;
    while (year >= first && year <= last && !byYear.has(year)) year += by;
    return byYear.has(year) ? year : from;
  };
  // Every year when there is room, else the fives or tens.
  const every = span <= 12 ? 1 : span <= 45 ? 5 : 10;
  return (
    <div className="wiki-time-density">
      <p className="wiki-time-now" aria-hidden="true">
        <strong>{shown}</strong>
        <span>{count ? eventCount(count) : "No events"}</span>
      </p>
      <div
        ref={strip}
        className="wiki-time-strip"
        role="slider"
        tabIndex={0}
        aria-label="Year"
        aria-valuemin={first}
        aria-valuemax={last}
        aria-valuenow={current}
        aria-valuetext={`${current}, ${eventCount(byYear.get(current)?.count ?? 0)}`}
        onPointerDown={(event) => {
          if (event.button) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          dragging.current = true;
          setAim(at(event));
        }}
        onPointerMove={(event) => {
          if (dragging.current || event.pointerType === "mouse")
            setAim(at(event));
        }}
        onPointerUp={(event) => {
          if (!dragging.current) return;
          dragging.current = false;
          const year = at(event);
          setAim(null);
          // An empty year goes to the nearest one with something in it.
          onYear(
            [...byYear.keys()].reduce((best, next) =>
              Math.abs(next - year) < Math.abs(best - year) ? next : best,
            ),
          );
        }}
        onPointerCancel={() => {
          dragging.current = false;
          setAim(null);
        }}
        onPointerLeave={() => !dragging.current && setAim(null)}
        onKeyDown={(event) => {
          const go: Record<string, () => number> = {
            ArrowRight: () => step(current, 1),
            ArrowUp: () => step(current, 1),
            ArrowLeft: () => step(current, -1),
            ArrowDown: () => step(current, -1),
            Home: () => first,
            End: () => last,
          };
          if (!go[event.key]) return;
          event.preventDefault();
          onYear(go[event.key]!());
        }}
      >
        {all.map((year) => (
          <span
            key={year}
            className="wiki-time-bar"
            data-current={year === current || undefined}
            data-aim={year === aim || undefined}
            style={
              {
                "--wiki-time-share": (byYear.get(year)?.count ?? 0) / most,
              } as CSSProperties
            }
          >
            <i data-empty={!byYear.has(year) || undefined} />
            {year % every === 0 && <b>{year}</b>}
          </span>
        ))}
      </div>
      <div
        className="wiki-time-strip-months"
        role="group"
        aria-label={`Months of ${current}`}
      >
        {MONTHS.map((name, index) => {
          const found = inMonth(index + 1);
          return (
            <button
              key={name}
              type="button"
              disabled={!found}
              aria-label={`${name} ${current}, ${eventCount(found)}`}
              title={`${name} ${current}, ${eventCount(found)}`}
              style={
                { "--wiki-time-share": found / mostInMonth } as CSSProperties
              }
              onClick={() => onMonth(current, index + 1)}
            >
              <i />
              <span aria-hidden="true">
                {name[0]}
                <span>{name.slice(1, 3)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Every dated event, on one page. */
export function WikiTimeline() {
  const { events, index, bySlug, revealed } = useWiki();
  const [order, setOrder] = useState<Order>("newest");
  const [picked, setPicked] = useState<ReadonlySet<WikiKind>>(new Set());
  const years = useMemo(
    () => timelineYears(events, bySlug, picked, order),
    [events, bySlug, picked, order],
  );
  const counts = useMemo(
    () => countWikiKinds(events.map(({ slug }) => bySlug.get(slug)!)),
    [events, bySlug],
  );
  const total = years.reduce((sum, { count }) => sum + count, 0);
  const list = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<number | null>(null);
  const current = years.some(({ year }) => year === seen)
    ? seen!
    : (years[0]?.year ?? 0);
  useEffect(() => {
    if (!list.current || typeof IntersectionObserver === "undefined") return;
    // The year being read is the one across a line below the density strip.
    const line = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting)
            setSeen(Number((entry.target as HTMLElement).dataset.year));
      },
      { rootMargin: "-32% 0px -67% 0px" },
    );
    for (const year of list.current.querySelectorAll("[data-year]"))
      line.observe(year);
    return () => line.disconnect();
  }, [years]);
  const jump = useRef(0);
  useEffect(() => {
    const stop = () => cancelAnimationFrame(jump.current);
    const own = { capture: true, passive: true };
    for (const type of ["wheel", "touchstart"])
      window.addEventListener(type, stop, own);
    return () => {
      stop();
      for (const type of ["wheel", "touchstart"])
        window.removeEventListener(type, stop, own);
    };
  }, []);
  const go = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    // Years are only guessed at until they are drawn, a frame or two after
    // they come into view, so the target moves under the first jump. Follow
    // it for a moment, unless the reader scrolls on.
    window.cancelAnimationFrame(jump.current);
    let frames = 0;
    const settle = () => {
      target.scrollIntoView({ block: "start" });
      if (++frames < 15) jump.current = requestAnimationFrame(settle);
    };
    settle();
  };
  const covered = revealed ? 0 : index.events.length - events.length;
  if (!events.length)
    return (
      <>
        <h1 className="wiki-title">Timeline</h1>
        <StateNotice
          kind="empty"
          icon={TimerIcon}
          title={
            covered ? "Every dated event is covered" : "No dated events yet"
          }
        />
      </>
    );
  let decade = 0;
  return (
    <div className="wiki-time">
      <header className="wiki-time-head">
        <div>
          <h1 className="wiki-title">Timeline</h1>
          <p>
            {eventCount(total)} in {years.length}{" "}
            {years.length === 1 ? "year" : "years"}
            {covered > 0 && `, ${covered.toLocaleString("en-US")} covered`}
          </p>
        </div>
        <SegmentedControl
          label="Order"
          value={order}
          size="sm"
          onChange={(next) => {
            setOrder(next as Order);
            setSeen(null);
          }}
        >
          <SegmentedControlItem value="newest" label="Newest first" />
          <SegmentedControlItem value="oldest" label="Oldest first" />
        </SegmentedControl>
      </header>
      <WikiKindChips
        label="Kinds on the timeline"
        counts={counts}
        picked={picked}
        onPicked={setPicked}
        colored
      />
      {years.length > 0 ? (
        <>
          <Density
            years={years}
            current={current}
            onYear={(year) => {
              setSeen(year);
              go(yearId(year));
            }}
            onMonth={(year, month) => go(monthId(year, month))}
          />
          <div className="wiki-time-years" ref={list}>
            {years.map((year) => {
              const next = Math.floor(year.year / 10) * 10;
              const opens = next !== decade;
              decade = next;
              return (
                <React.Fragment key={year.year}>
                  {opens && (
                    <p className="wiki-time-decade" aria-hidden="true">
                      {next}s
                    </p>
                  )}
                  <YearSection year={year} />
                </React.Fragment>
              );
            })}
          </div>
        </>
      ) : (
        <StateNotice kind="empty" title="No events of this kind" />
      )}
    </div>
  );
}
