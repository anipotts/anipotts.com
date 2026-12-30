import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\s+/g, " ");
const shell = read("../../styles/shell.css");
const observability = read("../observability/observability-workspace.css");
const kit = read("../workspace/workspace.css");
const header = read("./WorkspaceHeader.css");
// styles/theme-contract.test.ts holds the gutter, and lib/breakpoints.test.ts
// with Workspace.test.tsx the named column ranges.
describe("workspace page frames", () => {
  it("leaves the one gutter to the shell", () => {
    // Data and Observability pages sit in the frame as they are; neither
    // resets it to set a gutter of its own.
    for (const css of [kit, observability])
      expect(css).not.toContain("admin-page-frame");
  });

  it("never counts columns by position", () => {
    for (const css of [shell, kit, observability])
      expect(css).not.toMatch(/nth-child|nth-last-child/);
  });

  it("keeps every sidebar icon on one centerline", () => {
    // Astryx centres an 18px icon in a 16px slot, so the glyph starts a pixel
    // outside it; the search button holds the icon's own width instead.
    expect(shell).toContain("--admin-icon-inset: calc(var(--spacing-9) / 4);");
    expect(header).toContain(
      ".approved-workspace-header .editorial-header-search { padding-inline-start: var(--admin-icon-inset); }",
    );
    expect(header).toContain(
      ".editorial-workspace-nav .editorial-header-search > span:first-child > span:first-child:not(#\\#):not(#\\#) { width: calc(var(--spacing-9) / 2); flex: none; }",
    );
    // In the rail there is no label to align to, so the icon takes the middle.
    expect(header).toContain(
      ".editorial-header-search { padding-inline: 0; justify-content: center; }",
    );
  });

  it("draws the group headings and the current page's icon in the theme's accent", () => {
    expect(header).toContain(
      '.admin-unified-nav [aria-current="page"] svg { color: var(--color-icon-accent); }',
    );
    // Headings and chevrons take the accent, as the approved sidebar did.
    expect(header).toContain(
      ".admin-unified-nav [data-sidebar-group], .admin-unified-nav [data-sidebar-group] svg { color: var(--color-text-accent); }",
    );
    expect(header).not.toMatch(
      /\[data-sidebar-group\][^{]*\{[^}]*color: var\(--color-text-secondary\)/,
    );
    // The accent is the theme's own token; the shell keeps no copies.
    for (const css of [header, shell]) expect(css).not.toMatch(/--ws-/);
  });

  it("separates the sidebar groups with space and pins pages to one inset", () => {
    expect(header).toContain(
      ".admin-unified-nav { display: flex; flex-direction: column; gap: var(--spacing-2);",
    );
    expect(header).toContain(
      '.admin-unified-nav [data-sidebar-group] + [role="group"] > div { display: flex; flex-direction: column; gap: var(--spacing-0-5); padding-inline-start: 0; }',
    );
    // Overview, Career and Wiki sit as close together as the pages in a group.
    expect(header).toContain(
      ".admin-unified-nav-pages { display: flex; flex-direction: column; gap: var(--spacing-0-5); }",
    );
  });
});
