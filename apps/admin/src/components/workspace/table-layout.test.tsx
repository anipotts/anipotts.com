import { describe, expect, it } from "vitest";
import type { Column } from "./Workspace";
import { phoneEnd, tableFitRules } from "./table-layout";

type Row = { id: string; title: string };
const columns: Column<Row>[] = [
  { key: "title", header: "Title", render: (row) => row.title },
  {
    key: "summary",
    header: "Summary",
    share: 0.5,
    min: 80,
    hideBelow: "large",
    render: () => "Summary",
  },
  {
    key: "state",
    header: "State",
    width: 96,
    render: () => "Published",
  },
  {
    key: "updated",
    header: "Updated",
    width: 112,
    align: "end",
    numeric: true,
    render: () => "12d ago",
  },
];
describe("narrow table information", () => {
  it("lets shared diagnostics expand on desktop while state stays fixed", () => {
    const rules = tableFitRules(
      [
        { key: "title", header: "Incident", render: () => null },
        { key: "state", header: "State", width: 144, render: () => null },
        {
          key: "detail",
          header: "Detail",
          share: 0.6,
          min: 0,
          render: () => null,
        },
      ],
      "diagnostics",
    );
    expect(rules).toMatch(
      /data-column="detail"[^}]*width: calc\(72px \+ max\(0px, 100cqw - 376px\) \* 0.6\)/,
    );
    expect(rules).toMatch(/data-column="state"[^}]*width: min\(144px/);
    expect(rules).toMatch(/data-column="detail"[^}]*display: none/);
  });
  it("retains the state at every generated container width, while secondary facts yield", () => {
    const rules = tableFitRules(columns, "narrow");
    expect(rules).not.toMatch(/data-column="state"[^}]*display: none/);
    expect(rules).toMatch(/data-column="summary"[^}]*display: none/);
    expect(rules).toMatch(/data-column="updated"[^}]*display: none/);
    expect(rules).toContain("min(144px, max(0px, 100cqw - 80px))");
  });
  it("keeps badge anchors stable across tables instead of proportionally squeezing them", () => {
    const rules = tableFitRules(columns, "plain");
    const selected = tableFitRules(columns, "selected", 44);
    expect(rules).toContain("100cqw - 144px");
    expect(selected).toContain("100cqw - 188px");
    expect(selected).toContain("min(144px, max(0px, 100cqw - 124px))");
    const status = tableFitRules(
      columns.map((c) => ({ ...c, key: c.key === "state" ? "status" : c.key })),
      "overview",
    );
    expect(status).not.toMatch(/data-column="status"[^}]*display: none/);
  });
  it("leaves a column out on every phone width where line 2 already says it", () => {
    const at = (offPhone: boolean) =>
      tableFitRules(
        [
          { key: "name", header: "From", render: () => null },
          {
            key: "words",
            header: "What it says",
            share: 0.6,
            min: 200,
            offPhone,
            render: () => null,
          },
          { key: "when", header: "When", width: 96, render: () => null },
        ],
        "records",
      ).split("@media (max-width: 640px)");
    const [wide, phone] = at(true);
    expect(wide).toMatch(/data-column="words"[^}]*display: table-cell/);
    expect(phone).toMatch(/data-column="words"[^}]*display: none/);
    expect(phone).not.toMatch(/data-column="words"[^}]*display: table-cell/);
    expect(phone).toMatch(/data-column="when"[^}]*display: block/);
  });
  it("gives a phone's row its lead and one short column", () => {
    const column = (key: string, more: Partial<Column<object>> = {}) => ({
      key,
      header: key,
      render: () => null,
      ...more,
    });
    const end = (...rest: Column<object>[]) =>
      phoneEnd([column("name"), ...rest])?.key;
    const time = column("when", { width: 116, priority: 2 });
    // Long words never sit beside the name.
    expect(end(column("words", { share: 0.6 }), time)).toBe("when");
    expect(end(column("words", { share: 0.6 }))).toBeUndefined();
    expect(end(time, column("state", { width: 144 }))).toBe("state");
    expect(end(column("links", { width: 80, hideBelow: "large" }), time)).toBe(
      "when",
    );
    const [, phone] = tableFitRules(
      [column("name"), column("words", { share: 0.6 }), time],
      "records",
    ).split("@media (max-width: 640px)");
    expect(phone).toMatch(/data-column="name"[^}]*display: block/);
    expect(phone).toMatch(/data-column="words"[^}]*display: none/);
    expect(phone).toMatch(/data-column="when"[^}]*display: block/);
  });
});
