import { afterEach, describe, expect, it, vi } from "vitest";
import { strictReaders } from "./strict-json";

const readers = () =>
  strictReaders("sample", () => {
    throw new Error("Sample reply outside the contract");
  });
const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
afterEach(() => warn.mockClear());

describe("a contract's fields", () => {
  it("lets an old client read a newer reply without the new field", () => {
    const { fields } = readers();
    expect(fields({ id: 1, added: "private" }, ["id"])).toEqual({ id: 1 });
  });

  it("lets a new client read an older reply without its optional field", () => {
    const { fields } = readers();
    expect(fields({ id: 1 }, ["id"], ["added"])).toEqual({ id: 1 });
    expect(fields({ id: 1, added: 2 }, ["id"], ["added"])).toEqual({
      id: 1,
      added: 2,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("refuses a missing required field or a value that is not an object", () => {
    const { fields } = readers();
    for (const value of [{ other: 1 }, null, [], "id", new Date()])
      expect(() => fields(value, ["id"])).toThrow("outside the contract");
  });

  it("logs each unknown name once, never a value or a key that is not a name", () => {
    const { fields } = readers();
    const reply = { id: 1, added: "private value", "Private Person": 1 };
    fields(reply, ["id"]);
    fields(reply, ["id"]);
    expect(warn.mock.calls.flat()).toEqual([
      "Ignored unknown field in sample reply: added",
      "Ignored unknown field in sample reply: other",
    ]);
  });

  it("stops logging after 20 names", () => {
    const { fields } = readers();
    const many = Object.fromEntries(
      Array.from({ length: 50 }, (_, index) => [`field_${index}`, index]),
    );
    expect(fields(many, [])).toEqual({});
    expect(warn).toHaveBeenCalledTimes(20);
  });
});
