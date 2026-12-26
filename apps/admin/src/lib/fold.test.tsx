// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "../components/workspace/Workspace";
import { fold, foldRest, mirrored, settleFold } from "./fold";

type Played = {
  target: Element;
  frames: Keyframe[];
  timing: KeyframeAnimationOptions;
  end: () => void;
  cancel: ReturnType<typeof vi.fn>;
};
let played: Played[] = [];
let root: Root;
let host: HTMLElement;

/** Every row is 20px tall and sits under the one before it. */
beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  played = [];
  window.matchMedia = vi.fn(() => ({ matches: false })) as never;
  Element.prototype.animate = function (frames, timing) {
    let end = () => {};
    const finished = new Promise<void>((resolve) => (end = resolve));
    const cancel = vi.fn();
    played.push({
      target: this,
      frames: frames as Keyframe[],
      timing: timing as KeyframeAnimationOptions,
      end,
      cancel,
    });
    return { finished, cancel } as never;
  };
  Element.prototype.getBoundingClientRect = function () {
    const at = [...(this.parentElement?.children ?? [])].indexOf(this);
    return { top: at * 20, bottom: at * 20 + 20 } as DOMRect;
  };
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      return this.children.length * 20;
    },
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  settleFold();
  act(() => root.unmount());
  host.remove();
  delete (Element.prototype as Partial<Element>).animate;
  Reflect.deleteProperty(HTMLElement.prototype, "offsetHeight");
});

type Row = { id: string; group: string };
const ROWS: Row[] = ["a", "b"].flatMap((group) =>
  [1, 2].map((at) => ({ id: `${group}${at}`, group })),
);
function Table() {
  return (
    <DataTable<Row>
      rows={ROWS}
      rowKey="id"
      label="Rows"
      noun={["row", "rows"]}
      tableId="fold-test"
      groupBy={({ group }) => group}
      columns={[{ key: "id", header: "Id", render: ({ id }) => id }]}
    />
  );
}

function Rest() {
  const [all, setAll] = useState(false);
  return (
    <div>
      <ol>
        {(all ? [1, 2, 3] : [1]).map((at) => (
          <li key={at}>{at}</li>
        ))}
      </ol>
      <button
        aria-expanded={all}
        onClick={({ currentTarget }) => foldRest(currentTarget, 1, setAll)}
      />
    </div>
  );
}

function List() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        aria-expanded={open}
        onClick={({ currentTarget }) => {
          const list = host.querySelector("ul")!;
          fold(list, () => setOpen(!open), {
            trigger: currentTarget,
            leaving: open ? [...list.querySelectorAll<HTMLElement>(".in")] : [],
          });
        }}
      />
      <ul>
        <li>above</li>
        {open && <li className="in">one</li>}
        {open && <li className="in">two</li>}
        <li>below</li>
      </ul>
    </>
  );
}
const click = () => act(() => host.querySelector("button")!.click());
const of = (text: string) =>
  played.find(({ target }) => target.textContent === text);

describe("fold", () => {
  it("keeps every quick click on a table's groups", () => {
    act(() => root.render(<Table />));
    const toggles = [
      ...host.querySelectorAll<HTMLElement>(".admin-table-group-toggle"),
    ];
    const shown = () =>
      [...host.querySelectorAll("tr[data-record-id]")].map((row) =>
        row.getAttribute("data-record-id"),
      );
    act(() => toggles[0]!.click());
    act(() => toggles[1]!.click());
    act(() => settleFold());
    expect(shown()).toEqual([]);
    act(() => toggles[0]!.click());
    act(() => toggles[0]!.click());
    act(() => toggles[0]!.click());
    expect(shown()).toEqual(["a1", "a2"]);
  });

  it("reopens a long list clicked again while it closes", () => {
    act(() => root.render(<Rest />));
    click();
    expect(host.querySelectorAll("li")).toHaveLength(3);
    click();
    click();
    expect(host.querySelectorAll("li")).toHaveLength(3);
    click();
    act(() => settleFold());
    expect(host.querySelectorAll("li")).toHaveLength(1);
  });

  it("uncovers new rows in place while the rows below travel", () => {
    act(() => root.render(<List />));
    click();
    expect(host.querySelectorAll(".in")).toHaveLength(2);
    expect(played[0]!.frames.map(({ blockSize }) => blockSize)).toEqual([
      "40px",
      "80px",
    ]);
    expect(of("below")!.frames[0]).toEqual({ transform: "translateY(-40px)" });
    expect(of("one")!.frames.map(({ offset }) => offset)).toEqual([
      0, 0, 0.5, 1,
    ]);
    expect(of("above")).toBeUndefined();
  });

  it("keeps closing rows until they are covered and turns the caret now", async () => {
    act(() => root.render(<List />));
    click();
    played = [];
    click();
    expect(host.querySelectorAll(".in")).toHaveLength(2);
    expect(host.querySelector("button")!.getAttribute("aria-expanded")).toBe(
      "false",
    );
    expect(played.every(({ timing }) => timing.direction === "reverse")).toBe(
      true,
    );
    await act(async () => played[0]!.end());
    expect(host.querySelectorAll(".in")).toHaveLength(0);
    expect(played.every(({ cancel }) => cancel.mock.calls.length)).toBe(true);
  });

  it("finishes a close under way before the next change", () => {
    act(() => root.render(<List />));
    click();
    click();
    act(() => settleFold());
    expect(host.querySelectorAll(".in")).toHaveLength(0);
  });

  it("changes at once for less motion", () => {
    window.matchMedia = vi.fn(() => ({ matches: true })) as never;
    act(() => root.render(<List />));
    click();
    click();
    expect(host.querySelectorAll(".in")).toHaveLength(0);
    expect(played).toHaveLength(0);
  });

  it("mirrors a curve so a close starts as fast as an opening", () => {
    expect(mirrored("cubic-bezier(0.24, 1, 0.4, 1)")).toBe(
      "cubic-bezier(0.6, 0, 0.76, 0)",
    );
    expect(mirrored("ease")).toBe("ease");
  });
});
