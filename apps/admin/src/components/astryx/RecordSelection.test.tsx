// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RecordSelection } from "./RecordSelection";

vi.mock("@astryxdesign/core/Selector", () => ({
  Selector: ({ label, value, options, isDisabled, onChange }: any) => (
    <select
      aria-label={label}
      value={value}
      disabled={isDisabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option: any) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const options = [
  { slug: "live", title: "Live article", status: "published" },
  { slug: "moved", former_slugs: ["before"], title: "Moved article" },
  { slug: "private", title: "Private article", status: "draft" },
  { slug: "later", title: "Scheduled article", status: "scheduled" },
];
it("keeps unresolved and unpublished entries, once each, and follows a changed address", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const onChange = vi.fn();
  const value = ["missing", "private", "missing", "before"];
  await act(async () =>
    root.render(
      <RecordSelection
        label="Articles"
        noun="article"
        value={value}
        options={options}
        onChange={onChange}
      />,
    ),
  );
  // Only exceptions carry a chip: an address that resolves to nothing, and
  // an article that is not published.
  expect(host.textContent).toContain("Not on the site");
  expect(host.textContent).toContain("Not published");
  expect(onChange).not.toHaveBeenCalled();
  act(() =>
    host
      .querySelector<HTMLButtonElement>(
        '[aria-label="Move Private article up"]',
      )!
      .click(),
  );
  expect(onChange).toHaveBeenLastCalledWith(["private", "missing", "moved"]);
  act(() =>
    host
      .querySelector<HTMLButtonElement>('[aria-label="Remove missing"]')!
      .click(),
  );
  expect(onChange).toHaveBeenLastCalledWith(["private", "moved"]);
  expect(value).toHaveLength(4);
  await act(async () => root.unmount());
});
it("adds a published article as soon as it is chosen and disables all edits", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const onChange = vi.fn();
  await act(async () =>
    root.render(
      <RecordSelection
        label="Articles"
        noun="article"
        value={["missing"]}
        options={options}
        onChange={onChange}
      />,
    ),
  );
  expect(
    [...host.querySelectorAll("option")].map((option) => option.value),
  ).toEqual(["", "live", "moved"]);
  expect(onChange).not.toHaveBeenCalled();
  // Choosing an article adds it at once.
  act(() => {
    const select = host.querySelector("select")!;
    select.value = "live";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onChange).toHaveBeenLastCalledWith(["missing", "live"]);
  await act(async () =>
    root.render(
      <RecordSelection
        label="Articles"
        noun="article"
        value={["missing", "live"]}
        options={options}
        disabled
        onChange={onChange}
      />,
    ),
  );
  expect(
    [...host.querySelectorAll("button")].every(
      (button) =>
        button.disabled || button.getAttribute("aria-disabled") === "true",
    ),
  ).toBe(true);
  expect(host.querySelector("select")!.disabled).toBe(true);
  expect(
    [...host.querySelectorAll("option")].map((option) => option.value),
  ).toEqual(["", "moved"]);
  await act(async () => root.unmount());
});
it("only reorders a list whose members are decided elsewhere", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const onChange = vi.fn();
  await act(async () =>
    root.render(
      <RecordSelection
        label="Order"
        noun="project"
        fixed
        value={["live", "private"]}
        options={options}
        onChange={onChange}
      />,
    ),
  );
  expect(host.querySelector("select")).toBeNull();
  expect(host.querySelector('[aria-label^="Remove"]')).toBeNull();
  act(() =>
    host
      .querySelector<HTMLButtonElement>(
        '[aria-label="Move Live article down"]',
      )!
      .click(),
  );
  expect(onChange).toHaveBeenLastCalledWith(["private", "live"]);
  await act(async () => root.unmount());
});
