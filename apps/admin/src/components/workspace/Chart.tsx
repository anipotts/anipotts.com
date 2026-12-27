import React, { useId, useState } from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { VStack } from "@astryxdesign/core/VStack";
import { chartRuns, type ChartScale } from "../../lib/chart";
import { Private } from "./still";

/**
 * Admin's one chart. Bars for what adds up over a day (steps, problem time),
 * a line for a reading at a moment (weight, a run's length). Its colours are
 * the --chart-* tokens in themes/chart-colors.css and nothing else sets them.
 */
export type ChartKind = "bars" | "line";
export type ChartPoint = {
  key: string;
  /** "Wed, Dec 9". */
  name: string;
  /** "Dec 9", under the plot. */
  tick: string;
  /** Null where nothing was recorded: a gap, never a zero. */
  value: number | null;
  /** The value, or what is said in its place. */
  text: string;
  note?: string | null;
  /** A day still filling up, or one past its limit. */
  tone?: "part" | "bad";
  opens?: boolean;
};

const share = (value: number, { min, max }: ChartScale) =>
  ((value - min) / (max - min)) * 100;
/** A point's centre across the plot, in percent. */
const across = (index: number, count: number) => ((index + 0.5) / count) * 100;

type MarksProps = {
  kind: ChartKind;
  points: readonly Pick<ChartPoint, "key" | "value" | "tone">[];
  scale: ChartScale;
  /** Empty points a line may cross. */
  reach?: number;
  active?: number | null;
};

/** The marks, in percent of the plot, so they need no measuring and the
 * server draws what the browser keeps. */
function Marks({ kind, points, scale, reach = 0, active }: MarksProps) {
  const count = points.length;
  if (kind === "bars")
    return points.map(({ key, value, tone }, index) =>
      value === null ? null : (
        <span
          key={key}
          className="chart-bar"
          data-tone={tone}
          data-active={index === active || undefined}
          style={{
            insetInlineStart: `${(index / count) * 100}%`,
            inlineSize: `${100 / count}%`,
            blockSize: `${share(value, scale)}%`,
          }}
        />
      ),
    );
  const runs = chartRuns(
    points.map(({ value }) => value),
    reach,
  );
  const readings = runs.flat();
  // Readings days apart each get a dot: the line between them is a guess.
  const sparse = readings.length < count * 0.7;
  const newest = readings.at(-1)?.index;
  return (
    <>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        {runs
          .filter((run) => run.length > 1)
          .map((run) => (
            <polyline
              key={run[0]!.index}
              points={run
                .map(
                  ({ index, value }) =>
                    `${across(index, count).toFixed(3)},${(100 - share(value, scale)).toFixed(3)}`,
                )
                .join(" ")}
            />
          ))}
      </svg>
      {runs.flatMap((run) =>
        run
          .filter(
            ({ index }) =>
              sparse || run.length === 1 || index === (active ?? newest),
          )
          .map(({ index, value }) => (
            <span
              key={index}
              className="chart-dot"
              data-active={index === (active ?? newest) || undefined}
              style={{
                insetInlineStart: `${across(index, count)}%`,
                insetBlockEnd: `${share(value, scale)}%`,
              }}
            />
          )),
      )}
    </>
  );
}

/** A trend in a table row: the marks alone. The cells beside it hold the
 * numbers. */
export function ChartSpark({
  covered,
  ...marks
}: Omit<MarksProps, "active"> & { covered?: boolean }) {
  return (
    <span
      className="chart-spark"
      data-covered={covered || undefined}
      aria-hidden="true"
    >
      <Marks {...marks} />
    </span>
  );
}

export type ChartTone =
  "mark" | "part" | "average" | "good" | "warning" | "bad";

/** What each colour stands for, in words. */
export function ChartKey({
  items,
  className,
}: {
  items: ReadonlyArray<readonly [tone: ChartTone, text: string]>;
  className?: string;
}) {
  return (
    <HStack
      as="ul"
      gap={4}
      wrap="wrap"
      className={`chart-key ${className ?? ""}`.trim()}
      aria-label="Key"
    >
      {items.map(([tone, text]) => (
        <li key={tone} data-tone={tone}>
          {text}
        </li>
      ))}
    </HStack>
  );
}

/** At most this many dates under the plot, so they fit a detail panel. */
const DATE_LABELS = 4;

/**
 * One series over a range, with the chosen point read out above it. Pointing
 * at a point, or the arrow keys, read it; a click or Enter opens it.
 */
export function Chart({
  label,
  kind,
  points,
  scale,
  reach,
  tickText,
  average = null,
  rest,
  items,
  covered = false,
  onOpen,
}: {
  label: string;
  kind: ChartKind;
  points: readonly ChartPoint[];
  scale: ChartScale;
  reach?: number;
  tickText: (tick: number) => string;
  /** Drawn as a dashed line. */
  average?: number | null;
  /** What the readout says while nothing is pointed at. */
  rest: { text: string; note: string };
  /** The key, left out when one colour says it all. */
  items?: React.ComponentProps<typeof ChartKey>["items"];
  covered?: boolean;
  onOpen?: (index: number, trigger: HTMLElement) => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const summary = useId();
  const { ticks } = scale;
  const count = points.length;
  const active = picked !== null && picked < count ? picked : null;
  const point = active === null ? null : points[active]!;
  const said = point ?? points.at(-1)!;
  const every = Math.max(1, Math.ceil(count / DATE_LABELS));
  const open = (index: number, trigger: HTMLElement) => {
    if (points[index]!.opens) onOpen?.(index, trigger);
  };
  const indexAt = (event: React.MouseEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const along = (event.clientX - box.left) / (box.width || 1);
    return Math.min(count - 1, Math.max(0, Math.floor(along * count)));
  };
  return (
    <VStack gap={4} className="chart" data-covered={covered || undefined}>
      {/* The slider says one point at a time, so the whole is said here. */}
      <VisuallyHidden id={summary}>
        {`${covered ? "Hidden" : rest.text}, ${rest.note}`}
      </VisuallyHidden>
      <HStack
        as="p"
        gap={3}
        wrap="wrap"
        className="chart-readout"
        aria-hidden="true"
      >
        <strong>
          <Private>{point ? point.text : rest.text}</Private>
        </strong>
        <span>
          {point ? point.name : rest.note}
          {point?.note && !covered && `, ${point.note}`}
        </span>
      </HStack>
      <HStack gap={3}>
        <VStack className="chart-scale" aria-hidden="true">
          {ticks.map((tick) => (
            <span
              key={tick}
              style={{ insetBlockEnd: `${share(tick, scale)}%` }}
            >
              <Private>{tickText(tick)}</Private>
            </span>
          ))}
        </VStack>
        <VStack className="chart-field">
          <VStack
            className="chart-plot"
            data-opens={(onOpen && point?.opens) || undefined}
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-describedby={summary}
            aria-valuemin={1}
            aria-valuemax={count}
            aria-valuenow={(active ?? count - 1) + 1}
            aria-valuetext={`${said.name}, ${covered ? "hidden" : [said.text, said.note].filter(Boolean).join(", ")}`}
            onPointerMove={(event) => setPicked(indexAt(event))}
            onPointerDown={(event) => setPicked(indexAt(event))}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setPicked(null);
            }}
            onFocus={(event) => {
              if (event.currentTarget.matches(":focus-visible"))
                setPicked((now) => now ?? count - 1);
            }}
            onBlur={() => setPicked(null)}
            onClick={(event) => {
              // A finger reads the point first; the table opens it.
              if ((event.nativeEvent as PointerEvent).pointerType !== "touch")
                open(indexAt(event), event.currentTarget);
            }}
            onKeyDown={(event) => {
              const from = active ?? count - 1;
              const to = {
                ArrowLeft: from - 1,
                ArrowRight: from + 1,
                Home: 0,
                End: count - 1,
              }[event.key];
              if (event.key === "Enter" && onOpen)
                open(from, event.currentTarget);
              else if (to !== undefined)
                setPicked(Math.min(count - 1, Math.max(0, to)));
              else return;
              event.preventDefault();
            }}
          >
            {ticks.map((tick) => (
              <span
                key={tick}
                className="chart-line"
                style={{ insetBlockEnd: `${share(tick, scale)}%` }}
              />
            ))}
            {active !== null && (
              <span
                className="chart-band"
                style={{
                  insetInlineStart: `${(active / count) * 100}%`,
                  inlineSize: `${100 / count}%`,
                }}
              />
            )}
            <Marks
              kind={kind}
              points={points}
              scale={scale}
              reach={reach}
              active={active}
            />
            {average !== null && !covered && (
              <span
                className="chart-average"
                style={{ insetBlockEnd: `${share(average, scale)}%` }}
              />
            )}
          </VStack>
          <VStack className="chart-dates" aria-hidden="true">
            {points.map((each, index) =>
              (count - 1 - index) % every === 0 ? (
                <span
                  key={each.key}
                  data-edge={
                    index === count - 1
                      ? "end"
                      : index === 0
                        ? "start"
                        : undefined
                  }
                  style={{ insetInlineStart: `${across(index, count)}%` }}
                >
                  {each.tick}
                </span>
              ) : null,
            )}
          </VStack>
        </VStack>
      </HStack>
      {items && !covered && <ChartKey items={items} />}
    </VStack>
  );
}
