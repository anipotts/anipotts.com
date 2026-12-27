import type { Column } from "./table";

/** The widths a phone's rows are drawn at (openai-table.css). */
const PHONE = "@media (max-width: 640px)";

/** Keep semantic rows inside their container. State remains alongside the
 * lead, with a stable shared width. Secondary facts yield before either.
 * Fixed cells retain their declared room; flexible details share spare room
 * with the lead. On a phone a `phoneLine` column gives its place to line 2. */
export function tableFitRules<T>(
  columns: readonly Column<T>[],
  scope: string,
  selectionWidth = 0,
): string {
  const rules = fitRules(columns, scope, selectionWidth);
  return columns.some(({ phoneLine }) => phoneLine)
    ? `${rules}\n${PHONE} { ${fitRules(columns, scope, selectionWidth, true)} }`
    : rules;
}

function fitRules<T>(
  columns: readonly Column<T>[],
  scope: string,
  selectionWidth: number,
  phone = false,
): string {
  const at = `.openai-table-frame[data-table-scope="${scope}"]`;
  const isState = (column: Column<T>) =>
    column.key === "state" || column.key === "status";
  const size = (column: Column<T>, index: number) =>
    index === 0
      ? 160
      : isState(column)
        ? Math.max(144, column.width ?? 0)
        : Math.max(72, column.width ?? column.min ?? 160);
  const rank = (column: Column<T>) =>
    (column.hideBelow === "wide"
      ? 40
      : column.hideBelow === "large"
        ? 30
        : column.hideBelow
          ? 20
          : 0) + (column.priority ?? 1);
  const remaining = columns
    .map((column, index) => ({ column, index }))
    .filter(({ column }) => !phone || !column.phoneLine);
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
