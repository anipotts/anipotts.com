import { expect, it } from "vitest";
import { setOptionalField } from "./optional-field";

const source = "---\ntitle: A\nopening: Hello\n---\nBody\n";

it("removes a cleared field instead of leaving an empty value", () => {
  expect(setOptionalField(source, "opening", " ")).toBe(
    "---\ntitle: A\n---\nBody\n",
  );
  expect(setOptionalField(source, "other", "")).toBe(source);
  expect(setOptionalField(source, "opening", "Hi there ")).toContain(
    'opening: "Hi there "',
  );
});
