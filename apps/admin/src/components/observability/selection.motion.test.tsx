// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useOpsSelection } from "./selection";

let root: Root;
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "startViewTransition");
});

it("counts two quick picks as one step back to the list", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const frames: (() => void)[] = [];
  document.startViewTransition = ((apply: () => void) => {
    frames.push(apply);
    return { ready: Promise.resolve(), finished: Promise.resolve() };
  }) as unknown as Document["startViewTransition"];
  const push = vi.spyOn(window.history, "pushState");
  const host = document.createElement("div");
  root = createRoot(host);
  function List() {
    const { selected, open } = useOpsSelection(null, {
      path: "/observability/status",
      param: "entry",
    });
    return (
      <>
        <button onClick={(event) => open("job.one", event.currentTarget)} />
        <button onClick={(event) => open("job.two", event.currentTarget)} />
        <p>{selected}</p>
      </>
    );
  }
  act(() => root.render(<List />));
  const [one, two] = host.querySelectorAll("button");
  // Both land before the browser draws the first one.
  act(() => {
    one!.click();
    two!.click();
  });
  act(() => frames.forEach((frame) => frame()));
  expect(push).toHaveBeenCalledTimes(1);
  expect(window.location.search).toBe("?entry=job.two");
  expect(host.querySelector("p")!.textContent).toBe("job.two");
});

it("focuses a linked panel once it mounts, however late its data arrives", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  function List({ ready }: { ready: boolean }) {
    const { selected, panelRef } = useOpsSelection("job.one", {
      path: "/observability/status",
      param: "entry",
    });
    return ready ? (
      <aside ref={panelRef} tabIndex={-1}>
        {selected}
      </aside>
    ) : null;
  }
  act(() => root.render(<List ready={false} />));
  expect(document.activeElement).toBe(document.body);
  act(() => root.render(<List ready />));
  expect(document.activeElement).toBe(host.querySelector("aside"));
  host.remove();
});
