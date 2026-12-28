import { describe, expect, it } from "vitest";
import sample from "../fixtures/ops_v1.sample.json";
import type { OpsEvent, OpsRunEvent, OpsTransitionEvent } from "./ops-events";
import { opsServices, parseOpsSnapshot, type OpsState } from "./ops-v1";
import { opsActivityRows } from "./ops-view";
import {
  opsDayCounts,
  opsDayKeys,
  opsDayTone,
  opsDigest,
  opsHealthyText,
  opsHistories,
  opsHistory,
  opsMachines,
  opsNeed,
  opsPaused,
  opsRoutine,
  opsRunDays,
  opsStories,
  opsStoriesOn,
} from "./ops-insights";

// Synthetic values only, in System's shapes.
const NOW = Date.parse("2026-09-21T18:00:00Z");
const HOUR = 3_600_000;

const service = (state: OpsState, detail = "running", id = "a.job") => ({
  id,
  missingStatus: false,
  status: {
    id,
    state,
    detail,
    last_success_at: null,
    last_run_at: null,
    last_exit: null,
  } as never,
});
const change = (
  seq: number,
  at: string,
  from: OpsState | null,
  to: OpsState,
  subject = "a.job",
): OpsTransitionEvent => ({
  seq,
  at,
  kind: "transition",
  subject,
  from,
  to,
  detail: null,
});
const run = (seq: number, at: string, exit: number | null): OpsEvent => ({
  seq,
  at,
  kind: "run",
  subject: "a.job",
  exit,
  ms: 1000,
  detail: null,
});
const read = (seq: number, status: number): OpsEvent => ({
  seq,
  at: "2026-09-21T15:00:00Z",
  kind: "access",
  subject: "data.search",
  status,
  ms: 20,
  device: null,
});

describe("day keys", () => {
  it("counts Eastern calendar days, across a change to winter time", () => {
    // 03:30 UTC is still the evening before in New York.
    expect(opsDayKeys(Date.parse("2026-11-02T03:30:00Z"), 3)).toEqual([
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
    ]);
  });
});

describe("a daily strip", () => {
  const from = "2026-09-17T04:00:00Z";

  it("holds each day's worst state and leaves days before the record empty", () => {
    const { days, healthy } = opsHistory(
      service("ok"),
      [
        change(1, "2026-09-19T14:00:00Z", "ok", "failing"),
        change(2, "2026-09-19T20:00:00Z", "failing", "ok"),
      ],
      from,
      NOW,
      7,
    );
    expect(days.map((day) => day.state)).toEqual([
      null,
      null,
      "ok",
      "ok",
      "failing",
      "ok",
      "ok",
    ]);
    expect(days[4]!.problemMs).toBe(6 * HOUR);
    // Six hours out of the 110 recorded.
    expect(healthy).toBeCloseTo(1 - 6 / 110, 5);
  });

  it("carries a problem through every day it lasted", () => {
    const { days } = opsHistory(
      service("stale"),
      [change(1, "2026-09-19T14:00:00Z", "ok", "stale")],
      from,
      NOW,
      4,
    );
    expect(days.map((day) => day.state)).toEqual([
      "ok",
      "stale",
      "stale",
      "stale",
    ]);
  });

  it("does not guess the time before a first sighting", () => {
    const { days } = opsHistory(
      service("ok"),
      [change(1, "2026-09-20T14:00:00Z", null, "ok")],
      from,
      NOW,
      3,
    );
    expect(days.map((day) => day.state)).toEqual([null, "ok", "ok"]);
  });

  it("holds the current state for an entry that never changed, and nothing without a record", () => {
    expect(
      opsHistory(service("ok"), [], from, NOW, 3).days.map((day) => day.state),
    ).toEqual(["ok", "ok", "ok"]);
    const none = opsHistory(service("ok"), [], null, NOW, 3);
    expect(none.days.map((day) => day.state)).toEqual([null, null, "ok"]);
    expect(none.healthy).toBeNull();
  });

  it("keeps the last hour of the day the clocks go back", () => {
    const { days } = opsHistory(
      service("failing"),
      [change(1, "2026-11-02T04:15:00Z", "ok", "failing")],
      "2026-10-01T04:00:00Z",
      Date.parse("2026-11-02T04:30:00Z"),
      2,
    );
    expect(days.at(-1)).toMatchObject({
      day: "2026-11-01",
      state: "failing",
      problemMs: HOUR / 4,
    });
  });

  it("counts a problem under way when the record begins, and each one after", () => {
    const { incidents, days } = opsHistory(
      service("ok"),
      [
        change(1, "2026-09-19T14:00:00Z", "failing", "ok"),
        change(2, "2026-09-20T14:00:00Z", "ok", "degraded"),
        change(3, "2026-09-20T15:00:00Z", "degraded", "unknown"),
        change(4, "2026-09-20T16:00:00Z", "unknown", "failing"),
        change(5, "2026-09-20T17:00:00Z", "failing", "ok"),
      ],
      from,
      NOW,
      7,
    );
    expect(days[4]!.state).toBe("failing");
    expect(incidents).toBe(2);
  });

  it("counts from Eastern midnight in summer time, and not before it", () => {
    // The window's first day, Sep 20, starts at 04:00 UTC.
    const until = (at: string) =>
      opsHistory(service("ok"), [change(1, at, "failing", "ok")], from, NOW, 2)
        .incidents;
    expect(until("2026-09-20T04:30:00Z")).toBe(1);
    expect(until("2026-09-20T03:30:00Z")).toBe(0);
  });

  it("reads the same for every entry at once", () => {
    const events = [change(1, "2026-09-19T14:00:00Z", "ok", "stale")];
    const services = [
      service("stale"),
      service("ok", "running", "b.job"),
    ] as never as Parameters<typeof opsHistories>[0];
    const all = opsHistories(services, events, from, NOW, 4);
    for (const one of services)
      expect(all.get(one.id)).toEqual(opsHistory(one, events, from, NOW, 4));
  });

  it("never rounds a fault up to 100%", () => {
    expect(opsHealthyText(1)).toBe("100%");
    expect(opsHealthyText(0.99999)).toBe("99.9%");
    expect(opsHealthyText(0.9956)).toBe("99.5%");
    expect(opsHealthyText(0.947)).toBe("94%");
  });
});

describe("what an entry needs", () => {
  it("keeps paused on purpose apart from a fault", () => {
    const paused = service("degraded", "inference paused by configuration");
    expect(opsPaused(paused)).toBe(true);
    expect(opsNeed(paused)).toBe("paused");
    expect(opsPaused(service("failing", "x paused by configuration"))).toBe(
      false,
    );
    expect(opsNeed(service("degraded", "export failed"))).toBe("attention");
    expect(opsNeed(service("unknown"))).toBe("unproven");
    expect(opsNeed(service("ok", "never_run"))).toBe("unproven");
    expect(opsNeed(service("asleep"))).toBe("none");
    expect(opsNeed(service("ok"))).toBe("none");
  });
});

describe("machines", () => {
  it("puts a machine's checks under the machine", () => {
    const [mini] = opsServices(parseOpsSnapshot(sample)).filter(
      (entry) => entry.id === "host.ap-mini",
    );
    const machines = opsMachines([
      { ...mini!, id: "host.lexar" },
      mini!,
      { ...mini!, id: "host.ap-alienware", host: "other" },
    ]);
    expect(
      machines.map(({ host, machine, checks }) => [
        host,
        machine?.id ?? null,
        checks.map((check) => check.id),
      ]),
    ).toEqual([
      ["ap-mini", "host.ap-mini", ["host.lexar"]],
      ["ap-alienware", "host.ap-alienware", []],
    ]);
  });
});

describe("routine events", () => {
  const at = "2026-09-21T15:00:00Z";
  it.each([
    ["a run that worked", run(1, at, 0), true],
    ["a run that failed", run(1, at, 3), false],
    ["a read", read(1, 200), true],
    ["a renewed credential", read(1, 401), true],
    ["a question an older reader cannot answer", read(1, 404), true],
    ["a failed read", read(1, 503), false],
    ["losing sight of a check", change(1, at, "ok", "unknown"), true],
    ["finding it broken", change(1, at, "unknown", "failing"), false],
    ["a recovery", change(1, at, "degraded", "ok"), false],
    [
      "a machine going to sleep",
      change(1, at, "ok", "asleep", "host.ap-pro"),
      false,
    ],
  ])("%s", (_name, event, routine) => {
    expect(opsRoutine(event)).toBe(routine);
  });
});

describe("problems per day", () => {
  it("counts new problems and failed runs, never a problem changing its name", () => {
    const days = opsDayCounts(
      [
        change(1, "2026-09-20T14:00:00Z", "ok", "degraded"),
        change(2, "2026-09-20T15:00:00Z", "degraded", "failing"),
        change(3, "2026-09-20T16:00:00Z", "failing", "ok"),
        run(4, "2026-09-21T14:00:00Z", 1),
        {
          ...run(5, "2026-09-21T15:00:00Z", 0),
          detail: "2 run(s)",
        } as OpsEvent,
        read(6, 500),
        change(7, "2026-08-01T15:00:00Z", "ok", "failing"),
      ],
      NOW,
      2,
    );
    expect(days).toEqual([
      { day: "2026-09-20", problems: 1, changes: 3, runs: 0, recorded: true },
      { day: "2026-09-21", problems: 1, changes: 0, runs: 3, recorded: true },
    ]);
  });
});

describe("a chart that reaches past the record", () => {
  it("does not call a day before the first event quiet", () => {
    const days = opsDayCounts([run(1, "2026-09-20T14:00:00Z", 0)], NOW, 3);
    expect(days.map((day) => [day.day, day.recorded])).toEqual([
      ["2026-09-19", false],
      ["2026-09-20", true],
      ["2026-09-21", true],
    ]);
  });
});

describe("a day told once", () => {
  // Hours apart, so the burst folding leaves each on its own row.
  const flips = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      change(
        index + 1,
        `2026-09-21T${String(5 + index * 2).padStart(2, "0")}:00:00Z`,
        index % 2 ? "degraded" : "ok",
        index % 2 ? "ok" : "degraded",
      ),
    );

  it("folds three or more changes into one row that keeps every event", () => {
    const rows = opsActivityRows(flips(6));
    expect(rows).toHaveLength(6);
    const [row, ...rest] = opsDigest(rows);
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ count: 6, via: "degraded", flaps: 3 });
    expect(row!.events).toHaveLength(6);
    expect(row!.latest.seq).toBe(6);
    expect(row!.earliest.seq).toBe(1);
  });

  it("tells the recoveries of a day that began and ended failing", () => {
    const flapping = Array.from({ length: 6 }, (_, index) =>
      change(
        index + 1,
        `2026-09-21T${String(5 + index * 2).padStart(2, "0")}:00:00Z`,
        index % 2 ? "ok" : "failing",
        index % 2 ? "failing" : "ok",
      ),
    );
    expect(opsDigest(opsActivityRows(flapping))).toMatchObject([
      { count: 6, via: "ok", flaps: 3 },
    ]);
  });

  it("leaves two alone, and never folds across days or kinds", () => {
    const two = opsActivityRows(flips(2));
    expect(opsDigest(two)).toEqual(two);
    const mixed = opsActivityRows([
      ...flips(2),
      run(8, "2026-09-21T12:00:00Z", 1),
      change(9, "2026-09-20T14:00:00Z", "ok", "failing"),
    ]);
    expect(opsDigest(mixed)).toHaveLength(mixed.length);
  });
});

describe("a day's colour", () => {
  const day = (problemMs: number, over = {}) =>
    opsDayTone({ day: "2026-09-21", state: "degraded", problemMs, ...over });

  it("follows how long the problem lasted, not that there was one", () => {
    expect(day(60_000)).toBe("good");
    expect(day(HOUR / 2)).toBe("warning");
    expect(day(HOUR)).toBe("warning");
    expect(day(HOUR + 1)).toBe("bad");
  });

  it("rests when paused, asleep or unknown, and says nothing unrecorded", () => {
    expect(day(0, { paused: true })).toBe("rest");
    expect(day(0, { state: "asleep" })).toBe("rest");
    expect(day(0, { state: "unknown" })).toBe("rest");
    expect(day(0, { state: null })).toBeNull();
  });

  it("counts no problem time while paused on purpose", () => {
    const paused = opsHistory(
      service("degraded", "inference paused by configuration"),
      [],
      "2026-09-20T04:00:00Z",
      NOW,
      2,
    );
    expect(paused).toMatchObject({ healthy: null, incidents: 0 });
    expect(paused.days.map(opsDayTone)).toEqual(["rest", "rest"]);
    // A real failure before the pause still counts.
    const mixed = opsHistory(
      service("degraded", "inference paused by configuration"),
      [
        change(1, "2026-09-21T10:00:00Z", "ok", "failing"),
        {
          ...change(2, "2026-09-21T12:00:00Z", "failing", "degraded"),
          detail: "inference paused by configuration",
        },
      ],
      "2026-09-20T04:00:00Z",
      NOW,
      2,
    );
    expect(mixed.days.at(-1)!.problemMs).toBe(2 * HOUR);
    expect(mixed.incidents).toBe(1);
  });

  it("never lets a pause now excuse a fault recorded before it", () => {
    const after = (event: OpsTransitionEvent) =>
      opsHistory(
        service("degraded", "inference paused by configuration"),
        [event],
        "2026-09-20T04:00:00Z",
        NOW,
        2,
      );
    const at = "2026-09-21T10:00:00Z";
    for (const fault of [
      change(1, at, "ok", "failing"),
      {
        ...change(1, at, "ok", "degraded"),
        detail: "job last exit non-zero",
      },
    ]) {
      const history = after(fault);
      expect(history.days.at(-1)!.problemMs).toBeGreaterThan(0);
      expect(history.incidents).toBe(1);
    }
    // With no reason recorded, the snapshot's own is the only one.
    expect(
      after({ ...change(1, at, "ok", "degraded"), detail: null }).incidents,
    ).toBe(0);
  });
});

describe("run time by day", () => {
  const timed = (seq: number, at: string, ms: number | null): OpsRunEvent => ({
    seq,
    at,
    kind: "run",
    subject: "a.job",
    exit: 0,
    ms,
    detail: null,
  });

  it("takes the day's middle run and leaves an untimed day empty", () => {
    expect(
      opsRunDays(
        [
          timed(1, "2026-09-19T12:00:00Z", 1000),
          timed(2, "2026-09-19T13:00:00Z", 90_000),
          timed(3, "2026-09-19T14:00:00Z", 2000),
          timed(4, "2026-09-20T12:00:00Z", null),
          timed(5, "2026-09-21T12:00:00Z", 4000),
          { ...timed(6, "2026-09-21T13:00:00Z", 9), subject: "b.job" },
        ],
        "a.job",
        NOW,
        3,
      ),
    ).toEqual([
      { day: "2026-09-19", ms: 2000, runs: 3 },
      { day: "2026-09-20", ms: null, runs: 0 },
      { day: "2026-09-21", ms: 4000, runs: 1 },
    ]);
  });
});

describe("a problem and its fix as one row", () => {
  it("keeps what broke, how long it held and when it worked again together", () => {
    const { rows, used } = opsStories([
      change(1, "2026-09-21T12:00:00Z", "ok", "degraded"),
      change(2, "2026-09-21T12:10:00Z", "degraded", "failing"),
      run(3, "2026-09-21T12:12:00Z", 1),
      run(4, "2026-09-21T12:20:00Z", 0),
      change(5, "2026-09-21T12:25:00Z", "failing", "ok"),
      run(6, "2026-09-21T13:00:00Z", 1),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.story).toMatchObject({
      worst: "failing",
      state: "ok",
      open: false,
      times: 1,
      ms: 25 * 60_000,
    });
    // The run that worked, and the failure after the fix, stay their own.
    expect([...used].sort()).toEqual([1, 2, 3, 5]);
  });

  it("puts a fix that came the next day in one row, on the day it was fixed", () => {
    const { rows } = opsStories([
      change(1, "2026-09-20T14:00:00Z", "ok", "failing"),
      change(2, "2026-09-21T14:00:00Z", "failing", "ok"),
    ]);
    expect(rows.map((row) => row.day)).toEqual(["2026-09-21"]);
    expect(rows[0]!.story.ms).toBe(24 * HOUR);
  });

  it("counts the times it broke in a day and adds up only the bad time", () => {
    const { rows } = opsStories([
      change(1, "2026-09-21T10:00:00Z", "ok", "stale"),
      change(2, "2026-09-21T10:05:00Z", "stale", "ok"),
      change(3, "2026-09-21T15:00:00Z", "ok", "stale"),
      change(4, "2026-09-21T15:10:00Z", "stale", "ok"),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.story).toMatchObject({ times: 2, ms: 15 * 60_000 });
  });

  it("keeps an open problem open, under its newest failure", () => {
    const { rows } = opsStories([
      change(1, "2026-09-20T14:00:00Z", "ok", "failing"),
      run(2, "2026-09-21T14:00:00Z", 1),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      day: "2026-09-21",
      story: { open: true, ms: null, since: "2026-09-20T14:00:00Z" },
    });
  });

  it("makes up no start for a problem older than the events, and no fix for one that went quiet", () => {
    const [fixed] = opsStories([
      change(1, "2026-09-21T14:00:00Z", "failing", "ok"),
    ]).rows;
    expect(fixed!.story).toMatchObject({ since: null, ms: null, state: "ok" });
    const [quiet] = opsStories([
      change(1, "2026-09-21T14:00:00Z", "ok", "failing"),
      change(2, "2026-09-21T15:00:00Z", "failing", "unknown"),
    ]).rows;
    expect(quiet!.story).toMatchObject({ open: false, state: "unknown" });
  });

  it("makes up no start for a problem that was there when first seen", () => {
    const [fixed] = opsStories([
      change(1, "2026-09-21T12:00:00Z", null, "failing"),
      change(2, "2026-09-21T12:25:00Z", "failing", "ok"),
    ]).rows;
    expect(fixed!.story).toMatchObject({ since: null, ms: null, state: "ok" });
    const [quietFirst] = opsStories([
      change(1, "2026-09-21T12:00:00Z", "unknown", "failing"),
      change(2, "2026-09-21T12:25:00Z", "failing", "ok"),
    ]).rows;
    expect(quietFirst!.story).toMatchObject({ since: null, ms: null });
    const [open] = opsStories([
      change(1, "2026-09-21T12:00:00Z", null, "failing"),
    ]).rows;
    expect(open!.story).toMatchObject({ since: null, open: true });
  });

  it("takes the run that broke it, and no failure outside the problem", () => {
    const { rows, used } = opsStories([
      run(1, "2026-09-21T10:00:00Z", 1),
      run(2, "2026-09-21T11:55:00Z", 1),
      change(3, "2026-09-21T12:00:00Z", "ok", "failing"),
      change(4, "2026-09-21T12:25:00Z", "failing", "ok"),
      run(5, "2026-09-21T13:00:00Z", 1),
      change(6, "2026-09-21T15:00:00Z", "ok", "failing"),
      change(7, "2026-09-21T15:05:00Z", "failing", "ok"),
    ]);
    expect(rows).toHaveLength(1);
    expect([...used].sort()).toEqual([2, 3, 4, 6, 7]);
  });

  it("tells a problem on the day asked for, with its end still known", () => {
    const { rows } = opsStories([
      change(1, "2026-09-20T14:00:00Z", "ok", "failing"),
      change(2, "2026-09-21T14:00:00Z", "failing", "ok"),
    ]);
    const [row] = opsStoriesOn(rows, "2026-09-20");
    expect(row).toMatchObject({
      day: "2026-09-20",
      latest: { seq: 1 },
      story: { state: "ok", until: "2026-09-21T14:00:00Z" },
    });
    expect(opsStoriesOn(rows, "2026-09-19")).toEqual([]);
  });

  it("sees the fix that came after it went quiet, without counting the quiet", () => {
    const { rows, used } = opsStories([
      change(1, "2026-09-21T12:00:00Z", "ok", "failing"),
      change(2, "2026-09-21T12:10:00Z", "failing", "unknown"),
      change(3, "2026-09-21T13:00:00Z", "unknown", "ok"),
      change(4, "2026-09-21T14:00:00Z", "ok", "unknown"),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.story).toMatchObject({
      state: "ok",
      ms: null,
      until: "2026-09-21T13:00:00Z",
    });
    expect([...used].sort()).toEqual([1, 2, 3]);
  });

  it("holds a run once, and gives a new problem only its own reason", () => {
    const { rows } = opsStories([
      {
        ...change(1, "2026-09-21T12:00:00Z", "ok", "failing"),
        detail: "file missing",
      },
      run(2, "2026-09-21T12:02:00Z", 1),
      change(3, "2026-09-21T12:05:00Z", "failing", "ok"),
      change(4, "2026-09-21T12:10:00Z", "ok", "stale"),
    ]);
    expect(rows[0]!.events.map((event) => event.seq)).toEqual([4, 3, 2, 1]);
    expect(rows[0]!.story).toMatchObject({ open: true, reason: null });
  });
});
