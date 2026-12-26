/** The width each header cell of a rendered table takes at full width, read
 * from the rules the table writes (table-layout.ts). For tests: jsdom does
 * not lay a table out. */
export function columnWidths(table: Element): string[] {
  const frame = table.closest(".openai-table-frame");
  const rules =
    frame?.parentElement?.querySelector("style")?.textContent ??
    frame?.querySelector("style")?.textContent ??
    "";
  return [...table.querySelectorAll("thead th[data-column]")].map((cell) => {
    const key = cell.getAttribute("data-column");
    const width = rules.match(
      new RegExp(
        `\\[data-column="${key}"\\] \\{ display: [a-z-]+ !important; width: ([^;]+) !important`,
      ),
    )?.[1];
    if (!width) throw new Error(`No width rule for the ${key} column`);
    return width;
  });
}
