import type { Column } from "./table";

/** The widths a phone's rows are drawn at (openai-table.css). */
const PHONE = "@media (max-width: 640px)";

/** What a phone's row holds: the lead, then one short column that ends its
 * title line. A state wins, then the column that would give way last. Anything
 * else belongs on the lead's second line, which has the row's width. */
export function phoneEnd<T>(
  columns: readonly Column<T>[],
): Column<T> | undefined {
  const rest = columns
    .slice(1)
    .filter(
      ({ offPhone, share, width, key }) =>
        !offPhone && (isStateKey(key) || (width !== undefined && !share)),
    );
  return (
    rest.find(({ key }) => isStateKey(key)) ??
    rest.sort((a, b) => rank(a) - rank(b))[0]
  );
}

const isStateKey = (key: string) => key === "state" || key === "status";

/** The higher it is, the sooner the column gives way. */
const rank = <T>(column: Column<T>) =>
  (column.hideBelow === "wide"
    ? 40
    : column.hideBelow === "large"
      ? 30
      : column.hideBelow
        ? 20
        : 0) + (column.priority ?? 1);

/** Keep semantic rows inside their container. State remains alongside the
 * lead, with a stable shared width. Secondary facts yield before either.
 * Fixed cells retain their declared room; flexible details share spare room
 * with the lead. A phone draws no columns (openai-table.css): its row keeps
 * the lead and `phoneEnd`. */
export function tableFitRules<T>(
  columns: readonly Column<T>[],
  scope: string,
  selectionWidth = 0,
): string {
  const at = `.openai-table-frame[data-table-scope="${scope}"]`;
  const end = phoneEnd(columns);
  const phone = columns
    .map(
      (column, index) =>
        `${at} [data-column="${column.key}"] { display: ${index === 0 || column === end ? "block" : "none"} !important; width: auto !important; }`,
    )
    .join("\n");
  return `${fitRules(columns, scope, selectionWidth)}\n${PHONE} { ${phone} }`;
}

function fitRules<T>(
  columns: readonly Column<T>[],
  scope: string,
  selectionWidth: number,
): string {
  const at = `.openai-table-frame[data-table-scope="${scope}"]`;
  const isState = (column: Column<T>) => isStateKey(column.key);
  const size = (column: Column<T>, index: number) =>
    index === 0
      ? 160
      : isState(column)
        ? Math.max(144, column.width ?? 0)
        : Math.max(72, column.width ?? column.min ?? 160);
  const remaining = columns.map((column, index) => ({ column, index }));
  const candidates = remaining
    .slice(1)
    .filter(({ column }) => !isState(column))
    .sort((a, b) => rank(b.column) - rank(a.column) || b.index - a.index);
  const declarations = () => {
    const flexible = remaining.filter(
      ({ column, index }) =>
        index !== 0 &&
        !isState(column) &&
        column.width === undefined &&
        (column.share ?? 0) > 0,
    );
    const shares = flexible.reduce((sum, { column }) => sum + column.share!, 0);
    const normalization = Math.max(1, shares);
    const base = remaining.reduce(
      (sum, { column, index }) => sum + size(column, index),
      selectionWidth,
    );
    const extra = `max(0px, 100cqw - ${base}px)`;
    const fixed = remaining
      .filter((item) => item.index !== 0)
      .reduce(
        (sum, { column, index }) => sum + size(column, index),
        selectionWidth,
      );
    return columns
      .map((column, index) => {
        const visible = remaining.some((item) => item.index === index);
        const width =
          index === 0
            ? flexible.length
              ? `max(0px, 100cqw - ${fixed}px - ${extra} * ${shares / normalization})`
              : `max(0px, 100cqw - ${fixed}px)`
            : flexible.some((item) => item.index === index)
              ? `calc(${size(column, index)}px + ${extra} * ${column.share! / normalization})`
              : `min(${size(column, index)}px, max(0px, 100cqw - ${selectionWidth + 80}px))`;
        return `${at} [data-column="${column.key}"] { display: ${visible ? "table-cell" : "none"} !important; width: ${width} !important; min-width: 0 !important; max-width: none !important; }`;
      })
      .join("\n");
  };
  let rules = declarations();
  for (const candidate of candidates) {
    const need =
      selectionWidth +
      remaining.reduce(
        (sum, { column, index }) => sum + size(column, index),
        0,
      );
    remaining.splice(
      remaining.findIndex((item) => item.index === candidate.index),
      1,
    );
    rules += `\n@container (max-width: ${need - 0.5}px) { ${declarations()} }`;
  }
  return rules;
}
