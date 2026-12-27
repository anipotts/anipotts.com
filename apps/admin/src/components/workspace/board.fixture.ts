/** Finds a board tile by its page's name, for tests. */
export function tile(host: HTMLElement, name: string): HTMLElement {
  const found = [...host.querySelectorAll<HTMLElement>(".board-tile")].find(
    (each) => each.querySelector(".board-name")?.textContent === name,
  );
  if (!found) throw new Error(`No ${name} tile`);
  return found;
}

export const tileText = (host: HTMLElement, name: string) =>
  tile(host, name).querySelector(".board-value")!.textContent;
