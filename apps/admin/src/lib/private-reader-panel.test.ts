import { describe, expect, it, vi } from "vitest";
import fixture from "../fixtures/data_v1.synthetic.json";
import { PRIVATE_READER_PANEL_PATH } from "./private-reader-credential";
import {
  PANEL_CREDENTIAL_ENDPOINT,
  PanelError,
  panelPath,
  parsePanel,
} from "./private-reader-panel";

// Synthetic, and a service this site has never heard of: nothing below may
// need the site to know what is measured.
const metric = (over: Record<string, unknown> = {}) => ({
  key: "soil_moisture",
  label: "Soil moisture",
  group: "Garden",
  unit: "%",
  digits: 1,
  kind: "level",
  icon: "no-such-glyph",
  detail: false,
  stale: false,
  latest: { date: "2026-09-22", value: 41.5 },
  points: [
    ["2026-09-20", 40],
    ["2026-09-22", 41.5],
  ],
  ...over,
});
const reply = (over: Record<string, unknown> = {}) => ({
  version: "panel_v1",
  service: "garden",
  observed_at: "2026-09-22T19:00:00.000Z",
  today: "2026-09-22",
  days: 30,
  updated: { at: "2026-09-22T18:40:00Z", stale: false },
  metrics: [metric()],
  ...over,
});

describe("the panel contract", () => {
  it("reads a service it knows nothing about", () => {
    const panel = parsePanel(reply(), "garden");
    expect(panel).toMatchObject({
      service: "garden",
      today: "2026-09-22",
      updated: { at: "2026-09-22T18:40:00Z", stale: false },
    });
    const [only] = panel.metrics;
    expect(only).toMatchObject({ label: "Soil moisture", group: "Garden" });
    expect([...only!.values]).toEqual([
      ["2026-09-20", 40],
      ["2026-09-22", 41.5],
    ]);
  });

  it("reads one that never arrived, or stopped before the window", () => {
    const [never, quiet] = parsePanel(
      reply({
        updated: { at: null, stale: false },
        metrics: [
          metric({ latest: null, points: [] }),
          metric({
            key: "rain",
            stale: true,
            latest: { date: "2025-01-02", value: -3 },
            points: [],
          }),
        ],
      }),
      "garden",
    ).metrics;
    expect(never!.latest).toBeNull();
    expect(quiet).toMatchObject({ stale: true, latest: { value: -3 } });
  });

  it("reads the development sample", () => {
    expect(
      parsePanel(fixture.panels.health, "health").metrics.length,
    ).toBeGreaterThan(5);
  });

  it.each([
    ["another service's reply", reply({ service: "health" })],
    ["another version", reply({ version: "panel_v2" })],
    ["an empty field", reply({ updated: undefined })],
    ["a missing field", { version: "panel_v1", service: "garden" }],
    ["an unreadable time", reply({ observed_at: "now" })],
    ["an impossible today", reply({ today: "2026-02-30" })],
    ["a window past a year", reply({ days: 367 })],
    ["a repeated key", reply({ metrics: [metric(), metric()] })],
    ["too many metrics", reply({ metrics: Array(65).fill(metric()) })],
    ["an unknown kind", reply({ metrics: [metric({ kind: "ratio" })] })],
    ["markup for an icon", reply({ metrics: [metric({ icon: "<svg>" })] })],
    [
      "a label past its length",
      reply({ metrics: [metric({ label: "x".repeat(61) })] }),
    ],
    ["too many digits", reply({ metrics: [metric({ digits: 4 })] })],
    [
      "a string reading",
      reply({ metrics: [metric({ points: [["2026-09-22", "41.5"]] })] }),
    ],
    [
      "a non-finite reading",
      reply({ metrics: [metric({ points: [["2026-09-22", Infinity]] })] }),
    ],
    [
      "a null reading",
      reply({ metrics: [metric({ points: [["2026-09-22", null]] })] }),
    ],
    [
      "a day out of order",
      reply({
        metrics: [
          metric({
            points: [
              ["2026-09-22", 1],
              ["2026-09-20", 1],
            ],
          }),
        ],
      }),
    ],
    [
      "a day after today",
      reply({ metrics: [metric({ points: [["2026-09-23", 1]] })] }),
    ],
    [
      "a newest day that is not the latest",
      reply({ metrics: [metric({ latest: null })] }),
    ],
    [
      "a total below zero",
      reply({
        metrics: [metric({ kind: "total", points: [["2026-09-22", -1]] })],
      }),
    ],
    ["something else entirely", ["panel_v1"]],
  ])("rejects the whole reply for %s", (_name, value) => {
    expect(() => parsePanel(value, "garden")).toThrow(PanelError);
  });

  it("reads a newer reply and drops the fields it does not know", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const newer = reply({
      debug: "private debug",
      metrics: [metric({ note: "private note" })],
    });
    expect(parsePanel(newer, "garden")).toEqual(parsePanel(reply(), "garden"));
    const logged = warn.mock.calls.flat().join("\n");
    for (const name of ["debug", "note"]) expect(logged).toContain(name);
    expect(logged).not.toContain("private");
    warn.mockRestore();
  });

  it("asks only for a plain name", () => {
    expect(panelPath("health")).toBe("/v1/panels/health");
    for (const name of ["", "Health", "a/b", "../data", "a?b=1"])
      expect(() => panelPath(name)).toThrow();
    expect(PANEL_CREDENTIAL_ENDPOINT).toBe(PRIVATE_READER_PANEL_PATH);
  });
});
