// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { escapeClosesPanel } from "./escape";

afterEach(() => document.body.replaceChildren());

function press(html: string, key = "Escape", prevented = false) {
  document.body.innerHTML = html;
  let closes = false;
  const read = (event: KeyboardEvent) => {
    closes = escapeClosesPanel(event);
  };
  document.addEventListener("keydown", read);
  const target = document.querySelector("[data-target]")!;
  if (prevented)
    target.addEventListener("keydown", (event) => event.preventDefault());
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
  document.removeEventListener("keydown", read);
  return closes;
}

it("closes the panel on Escape from a row or the panel", () => {
  expect(press("<a data-target></a>")).toBe(true);
  expect(press("<a data-target></a>", "Enter")).toBe(false);
});

it("leaves Escape to a search field, an open menu or whoever took it", () => {
  expect(press("<input data-target>")).toBe(false);
  expect(press('<div role="menu"><a data-target></a></div>')).toBe(false);
  expect(press("<a data-target></a>", "Escape", true)).toBe(false);
});
