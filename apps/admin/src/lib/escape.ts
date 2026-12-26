/** Fields and layers that use Escape themselves: it clears or closes them. */
const OWNS_ESCAPE =
  "input, textarea, select, [contenteditable], [role='dialog'], [role='menu'], [role='listbox']";

/** Whether an Escape press is free to close the open panel. */
export const escapeClosesPanel = (event: KeyboardEvent): boolean =>
  event.key === "Escape" &&
  !event.defaultPrevented &&
  !(event.target as Element | null)?.closest?.(OWNS_ESCAPE);
