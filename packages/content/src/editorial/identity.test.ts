import { describe, expect, it } from "vitest";
import { parseEditorialIdentity } from "./identity.js";
import { editorialRecordSchema } from "./record.js";

const kinds = ["page", "work", "writing", "other", "", null, undefined, 1];
const ids = [
  "home",
  "work",
  "systems",
  "newsletter",
  "a",
  "a-b",
  "a--b",
  "-a",
  "a-",
  "A",
  "a b",
  "é",
  "a\n",
  "",
  "x".repeat(120),
  "x".repeat(121),
  null,
  undefined,
  2,
  ["home"],
];
const others: unknown[] = [
  null,
  undefined,
  "home",
  3,
  [],
  {},
  { kind: "page" },
];

describe("parseEditorialIdentity", () => {
  it("accepts exactly what the schema accepts", () => {
    const values = [
      ...others,
      ...kinds.flatMap((kind) =>
        ids.flatMap((id) => [
          { kind, id },
          { kind, id, extra: 1 },
          { kind, id, extra: undefined },
        ]),
      ),
    ];
    let accepted = 0;
    for (const value of values) {
      const schema = editorialRecordSchema.safeParse(value);
      expect(parseEditorialIdentity(value), JSON.stringify(value)).toEqual(
        schema.success ? schema.data : null,
      );
      if (schema.success) accepted++;
    }
    expect(accepted).toBeGreaterThan(10);
  });
});
