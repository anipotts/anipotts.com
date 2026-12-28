import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";

/** jsdom has no modal dialogs, which the sheet is. */
export function dialogs() {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
}

/** Draws a page with an open panel in the browser, presses its Details button
 * and gives back the list it opens. jsdom has no width, so it is the sheet. */
export async function openDetails(page: ReactElement): Promise<HTMLElement> {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  dialogs();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(page));
  const button = host.querySelector<HTMLButtonElement>(
    '.panel-info button[aria-label="Details"]',
  )!;
  await act(async () => button.click());
  const list = document
    .querySelector(".workspace-info")!
    .cloneNode(true) as HTMLElement;
  await act(async () => root.unmount());
  host.remove();
  return list;
}

/** The list's rows as label and value. */
export const infoFacts = (list: Element): Record<string, string> =>
  Object.fromEntries(
    [...list.querySelectorAll(".workspace-info-row")].map((row) => [
      row.querySelector("dt")!.textContent!,
      row.querySelector("dd")!.textContent!,
    ]),
  );
