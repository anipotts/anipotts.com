import { describe, expect, it, vi } from "vitest";
import { createPrivateReaderSession } from "./private-reader-client";
import { PRIVATE_READER_HEALTH_PATH } from "./private-reader-credential";
import { PRIVATE_READER_ORIGIN } from "./private-reader-fetch";
import {
  HEALTH_CREDENTIAL_ENDPOINT,
  HealthDailyError,
  healthDailyPath,
  parseHealthDaily,
  readHealthDaily,
} from "./private-reader-health";

// Synthetic values only, in System's exact shape (store.health_daily behind
// the personal_context_data_v1 envelope).
const NONE = {
  sleep_h: null,
  sleep_deep_h: null,
  sleep_core_h: null,
  sleep_rem_h: null,
  sleep_awake_h: null,
  steps: null,
  distance_mi: null,
  flights: null,
  active_kcal: null,
  walking_speed_mph: null,
  resting_hr_bpm: null,
  hr_avg_bpm: null,
  hr_min_bpm: null,
  hr_max_bpm: null,
  hrv_avg_ms: null,
  spo2_avg_pct: null,
  weight_lbs: null,
  body_fat_pct: null,
};
const day = (date: string, extra: Record<string, unknown> = {}) => ({
  date,
  ...NONE,
  steps: 1000,
  ...extra,
});
const reply = (
  items: unknown[],
  days = 30,
  page: Record<string, unknown> = {},
  envelope: Record<string, unknown> = {},
) => ({
  schema: "personal_context_data_v1",
  response_observed_at: "2026-09-22T19:00:00Z",
  data: { items, days, latest: {}, ...page },
  ...envelope,
});

describe("the daily health contract", () => {
  it("reads System's own shape, nulls included", () => {
    const first = { sleep_h: 7.5, steps: 1001, distance_mi: 0.5 };
    const second = { steps: null, hrv_avg_ms: 60, weight_lbs: 150 };
    const latest = { weight_lbs: { date: "2026-09-20", value: 150 } };
    expect(
      parseHealthDaily(
        reply([day("2026-09-21", first), day("2026-09-20", second)], 30, {
          latest,
        }),
        30,
      ),
    ).toEqual({
      observedAt: "2026-09-22T19:00:00Z",
      days: 30,
      items: [day("2026-09-21", first), day("2026-09-20", second)],
      latest,
    });
  });

  it("accepts an optional push time, checks it, and never reads it", () => {
    // The last phone sync comes from the ops snapshot's health.ingest row.
    const parsed = parseHealthDaily(
      reply([], 7, { last_push_at: "2026-09-22T18:40:00Z" }),
      7,
    );
    expect(parsed).not.toHaveProperty("lastPushAt");
    expect(JSON.stringify(parsed)).not.toContain("18:40");
    expect(parseHealthDaily(reply([], 7, { last_push_at: null }), 7).days).toBe(
      7,
    );
    expect(() =>
      parseHealthDaily(reply([], 7, { last_push_at: "yesterday" }), 7),
    ).toThrow(HealthDailyError);
  });

  it.each([
    ["a missing field", reply([{ date: "2026-09-21", steps: 1 }])],
    ["a missing latest page", reply([], 30, { latest: undefined })],
    [
      "an empty latest reading",
      reply([], 30, {
        latest: { steps: { date: "2026-09-21", value: null } },
      }),
    ],
    ["another schema", reply([], 30, {}, { schema: "health_daily_v1" })],
    ["a range other than asked", reply([], 7)],
    [
      "more days than the range",
      reply([day("2026-09-21"), day("2026-09-20")], 1),
    ],
    ["a string reading", reply([day("2026-09-21", { steps: "1000" })])],
    ["fractional steps", reply([day("2026-09-21", { steps: 10.5 })])],
    ["a negative reading", reply([day("2026-09-21", { resting_hr_bpm: -1 })])],
    ["an impossible sleep", reply([day("2026-09-21", { sleep_h: 25 })])],
    [
      "a non-finite reading",
      reply([day("2026-09-21", { hrv_avg_ms: Infinity })]),
    ],
    ["an impossible date", reply([day("2026-02-30")])],
    ["a timestamp for a date", reply([day("2026-09-21T00:00:00Z")])],
    [
      "an unreadable observation time",
      reply([], 30, {}, { response_observed_at: "now" }),
    ],
    ["items that are not objects", reply([["2026-09-21", 1]])],
  ])("rejects the whole reply for %s", (_name, value) => {
    expect(() => parseHealthDaily(value, 30)).toThrow(HealthDailyError);
  });

  it("reads a newer reply and drops the fields it does not know", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const latest = { steps: { date: "2026-09-21", value: 1000 } };
    const known = reply([day("2026-09-21")], 30, { latest });
    const newer = reply(
      [day("2026-09-21", { glucose: 97, mood: "private mood" })],
      30,
      {
        latest: {
          steps: { ...latest.steps, origin: "private origin" },
          glucose: { date: "2026-09-21", value: 97 },
        },
        workouts: ["private workout"],
      },
      { debug: true },
    );
    expect(parseHealthDaily(newer, 30)).toEqual(parseHealthDaily(known, 30));
    const logged = warn.mock.calls.flat().join("\n");
    for (const name of ["glucose", "mood", "origin", "workouts", "debug"])
      expect(logged).toContain(name);
    expect(logged).not.toMatch(/private|97/);
    warn.mockRestore();
  });

  it("reads an older reply that has no optional field yet", () => {
    const older = parseHealthDaily(reply([day("2026-09-21")]), 30);
    expect(older.items).toHaveLength(1);
    expect(older.latest).toEqual({});
  });

  it("keeps one row per date, the first in System's order", () => {
    const parsed = parseHealthDaily(
      reply([day("2026-09-21", { steps: 5 }), day("2026-09-21", { steps: 9 })]),
      30,
    );
    expect(parsed.items.map((item) => item.steps)).toEqual([5]);
  });

  it("asks only for a range System serves", () => {
    expect(healthDailyPath(30)).toBe("/v1/health/daily?days=30");
    for (const days of [0, 367, 1.5, -1, Number.NaN])
      expect(() => healthDailyPath(days)).toThrow();
    expect(HEALTH_CREDENTIAL_ENDPOINT).toBe(PRIVATE_READER_HEALTH_PATH);
  });
});

describe("the health read", () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const session = (_scope: string[], fetcher: typeof fetch) =>
    createPrivateReaderSession({
      fetch: fetcher,
      csrf: async () => "c".repeat(64),
      endpoint: HEALTH_CREDENTIAL_ENDPOINT,
    });
  const issuing = (scope: string[]) =>
    vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = new URL(String(input), "https://admin.anipotts.com");
      if (url.pathname === HEALTH_CREDENTIAL_ENDPOINT) {
        const now = Math.floor(Date.now() / 1000);
        return json({
          credential: "synthetic.jws",
          scope,
          expiresAt: now + 60,
        });
      }
      return json(reply([day("2026-09-21")], 7));
    });

  it("sends one bearer to the exact route, nothing stored", async () => {
    const fetcher = issuing(["health:read"]);
    const health = session(["health:read"], fetcher as unknown as typeof fetch);
    await health.start();
    const data = await readHealthDaily(health, 7, {
      fetch: fetcher as unknown as typeof fetch,
    });
    expect(data.items).toHaveLength(1);
    const [input, init] = fetcher.mock.calls.at(-1)!;
    expect(String(input)).toBe(
      `${PRIVATE_READER_ORIGIN}/v1/health/daily?days=7`,
    );
    expect(init).toMatchObject({
      method: "GET",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      headers: { Authorization: "Bearer synthetic.jws" },
    });
  });

  it("checks the scope again before the renewed send after a 401", async () => {
    // The first credential is health:read; the renewal hands back a Data
    // one. Nothing may go out with it.
    let issued = 0;
    const fetcher = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        const url = new URL(String(input), "https://admin.anipotts.com");
        if (url.pathname === HEALTH_CREDENTIAL_ENDPOINT) {
          issued += 1;
          const now = Math.floor(Date.now() / 1000);
          return json({
            credential: issued === 1 ? "health-token" : "data-token",
            scope:
              issued === 1 ? ["health:read"] : ["data:read", "activity:read"],
            expiresAt: now + 60,
          });
        }
        return json({ error: "expired" }, 401);
      },
    );
    const health = session([], fetcher as unknown as typeof fetch);
    await health.start();
    await expect(
      readHealthDaily(health, 7, { fetch: fetcher as unknown as typeof fetch }),
    ).rejects.toMatchObject({ failure: "forbidden" });
    const sent = fetcher.mock.calls
      .filter(([input]) => String(input).includes("/v1/health/daily"))
      .map(
        ([, init]) =>
          ((init as RequestInit | undefined)?.headers as Record<string, string>)
            ?.Authorization,
      );
    expect(sent).toEqual(["Bearer health-token"]);
    expect(health.getState()).toEqual({ status: "cleared", reason: "denied" });
  });

  it("refuses and clears a credential with any other scope before sending", async () => {
    for (const scope of [["data:read"], ["health:read", "data:read"], []]) {
      const fetcher = issuing(scope);
      const health = session(scope, fetcher as unknown as typeof fetch);
      await health.start();
      const before = fetcher.mock.calls.length;
      await expect(
        readHealthDaily(health, 7, {
          fetch: fetcher as unknown as typeof fetch,
        }),
      ).rejects.toMatchObject({ failure: "forbidden" });
      expect(fetcher.mock.calls.length).toBe(before);
      expect(health.getState()).toEqual({
        status: "cleared",
        reason: "denied",
      });
    }
  });
});
