// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useRoutedPanel } from "./useRoutedPanel";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const navigate = vi.fn();

function List({ id }: { id: string | null }) {
  const list = React.useRef<HTMLUListElement>(null);
  const { select } = useRoutedPanel({
    id,
    itemHref: (item) => `/list?item=${item}`,
    listHref: "/list",
    navigate,
    list,
  });
  return (
    <ul ref={list}>
      {["a", "b"].map((item) => (
        <li key={item}>
          <button id={item} onClick={(e) => select(item, e.currentTarget)} />
        </li>
      ))}
    </ul>
  );
}

const click = (item: string) =>
  act(async () => host.querySelector<HTMLElement>(`#${item}`)!.click());
const render = (id: string | null) =>
  act(async () => root.render(<List id={id} />));

beforeEach(() => {
  navigate.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it("adds one history entry when a second row is chosen before the first opens", async () => {
  await render(null);
  // The route has not changed yet: the panel waits a frame for its motion.
  await click("a");
  await click("a");
  await click("b");
  expect(navigate.mock.calls).toEqual([
    ["/list?item=a", { replace: false }],
    ["/list?item=b", { replace: true }],
  ]);
});

it("replaces a direct detail on close so Back does not reopen it", async () => {
  await render("a");
  await act(async () =>
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
  );
  expect(navigate).toHaveBeenCalledWith("/list", { replace: true });
});

it("goes back to the list on Escape after swapping rows", async () => {
  const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
  await render(null);
  await click("a");
  await render("a");
  await click("b");
  await render("b");
  await act(async () =>
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
  );
  expect(back).toHaveBeenCalledOnce();
});
