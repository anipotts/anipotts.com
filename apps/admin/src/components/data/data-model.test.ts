import { expect, it } from "vitest";
import { parseRecord, recordDay } from "./data-model";

const on = (occurred_at: string, date_precision: string) =>
  parseRecord({
    record_id: `rec-${"0".repeat(32)}`,
    kind: "work_day",
    title: "Synthetic day",
    source_id: "synthetic",
    status: "current",
    tier: "open",
    occurred_at,
    date_precision,
  })!;

it("never puts a day dated in UTC under tomorrow", () => {
  const evening = Date.parse("2026-12-28T01:00:00Z"); // 8 PM Eastern, Dec 27
  expect(recordDay(on("2026-12-28T00:00:00Z", "day"), evening)).toBe(
    "2026-12-27",
  );
  expect(recordDay(on("2026-12-26T00:00:00Z", "day"), evening)).toBe(
    "2026-12-26",
  );
  expect(recordDay(on("2026-12-28T00:30:00Z", "second"), evening)).toBe(
    "2026-12-27",
  );
});
