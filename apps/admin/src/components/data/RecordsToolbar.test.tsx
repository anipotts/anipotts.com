// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordsToolbar } from "./RecordsView";
import { SourceNamesContext } from "./source-catalog";
import { deviceName } from "../../lib/naming";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const host = document.createElement("div");
document.body.appendChild(host);
const root = createRoot(host);
afterEach(() => act(() => root.render(null)));

describe("record filters", () => {
  it("offers every kind in one accessible Type menu", async () => {
    const navigate = vi.fn();
    await act(() =>
      root.render(
        <RecordsToolbar
          route={{ view: "records", kind: "all", source: null, id: null }}
          navigate={navigate}
        />,
      ),
    );
    const trigger = host.querySelector<HTMLButtonElement>(
      '[aria-label="Type: All"]',
    )!;
    expect(trigger).not.toBeNull();
    await act(() => trigger.click());
    const kinds = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ];
    expect(kinds.slice(0, 3).map((item) => item.textContent)).toEqual([
      "All types",
      "Messages",
      "Browsing",
    ]);
    const contacts = kinds.find((item) =>
      item.textContent?.includes("Contacts"),
    );
    expect(contacts).toBeDefined();
    await act(() => contacts!.click());
    expect(navigate).toHaveBeenCalledWith("/data/records?kind=contact", {
      replace: true,
    });
  });
  it("lists messages by person from any type", async () => {
    const navigate = vi.fn();
    const onGrouping = vi.fn();
    await act(() =>
      root.render(
        <RecordsToolbar
          route={{ view: "records", kind: "all", source: null, id: null }}
          navigate={navigate}
          grouping="day"
          onGrouping={onGrouping}
        />,
      ),
    );
    const press = (text: string) =>
      act(() =>
        [...host.querySelectorAll("button")]
          .find((node) => node.textContent?.startsWith(text))!
          .click(),
      );
    await press("By person");
    expect(onGrouping).toHaveBeenCalledWith("person");
    expect(navigate).toHaveBeenLastCalledWith("/data/records?kind=message", {
      replace: true,
    });
    await press("Browsing");
    expect(navigate).toHaveBeenLastCalledWith(
      "/data/records?kind=browsing_day",
      { replace: true },
    );
  });
  it("offers only the kinds the store holds, most first, with their counts", async () => {
    await act(() =>
      root.render(
        <RecordsToolbar
          route={{ view: "records", kind: "idea", source: null, id: null }}
          navigate={vi.fn()}
          counts={
            new Map([
              ["contact", 12],
              ["message", 1204],
              ["not_a_kind_admin_knows", 3],
            ])
          }
        />,
      ),
    );
    await act(() =>
      host.querySelector<HTMLButtonElement>('[aria-label^="Type:"]')!.click(),
    );
    const kinds = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ].map((item) => item.textContent);
    // The open filter stays listed, at none.
    expect(kinds).toEqual([
      "All types",
      "Messages1,204",
      "Contacts12",
      "Ideas0",
    ]);
  });
  it("names an active kind and prevents interaction when disabled", async () => {
    await act(() =>
      root.render(
        <RecordsToolbar
          route={{ view: "records", kind: "contact", source: null, id: null }}
          navigate={vi.fn()}
          disabled
        />,
      ),
    );
    expect(host.querySelector('[aria-label="Type: Contacts"]')).not.toBeNull();
    expect(host.textContent).toContain("Type: Contacts");
    expect(host.querySelector("[inert]")).not.toBeNull();
  });
  it("distinguishes identical source names by device and filters the exact source", async () => {
    const navigate = vi.fn();
    const sources = new Map([
      [
        "codex-mini",
        {
          name: "Codex",
          tile: { id: "codex", kind: "source" } as const,
          device: "ap-mini",
        },
      ],
      [
        "codex-pro",
        {
          name: "Codex",
          tile: { id: "codex", kind: "source" } as const,
          device: "ap-pro",
        },
      ],
    ]);
    await act(() =>
      root.render(
        <SourceNamesContext value={sources}>
          <RecordsToolbar
            route={{ view: "records", kind: "all", source: null, id: null }}
            navigate={navigate}
          />
        </SourceNamesContext>,
      ),
    );
    await act(() =>
      host
        .querySelector<HTMLButtonElement>('[aria-label="Source: All"]')!
        .click(),
    );
    const menu = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ];
    const mini = menu.find(
      (item) => item.textContent === `Codex on ${deviceName("ap-mini")}`,
    );
    expect(mini).toBeDefined();
    expect(
      menu.some(
        (item) => item.textContent === `Codex on ${deviceName("ap-pro")}`,
      ),
    ).toBe(true);
    await act(() => mini!.click());
    expect(navigate).toHaveBeenCalledWith("/data/records?source=codex-mini", {
      replace: true,
    });
  });
});
