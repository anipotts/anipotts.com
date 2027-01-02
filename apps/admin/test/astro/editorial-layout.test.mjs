import { beforeEach, describe, expect, it, vi } from "vitest";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import reactRenderer from "@astrojs/react/server.js";
import { JSDOM } from "jsdom";
import { env as workerEnv } from "cloudflare:workers";
import RecordPage from "../../src/pages/content/[collection]/[id].astro";
import CatalogPage from "../../src/dev/dev-catalog.astro";
import { contentDatabase } from "../../../www/test/content-database.mjs";

// Only data boundaries are synthetic. Astro compiles the real routes/layout and
// renders the real React shell, including slot handling and island instructions.
const boundary = vi.hoisted(() => ({ unavailable: false, draft: null }));
const published = contentDatabase();
published.publish({
  kind: "writing",
  id: "live-post",
  text: "---\ntitle: Live post\nsummary: On the site\nstatus: published\npublished_at: 2026-09-20\n---\nBody",
  operation: "11111111-1111-4111-8111-111111111111",
});

vi.mock("../../src/lib/public-site-url", () => ({
  publicSiteUrl: "https://example.com",
}));
vi.mock("../../src/lib/editorial-inventory-server", () => ({
  loadEditorialInventory: async () => ({
    records: [],
    groups: [],
    searchEntries: [],
    unavailable: false,
  }),
}));
// The production editor, as astro dev and the Worker read it: an EDITORIAL
// Durable Object binding whose draft reads are the synthetic boundary.
Object.assign(workerEnv, {
  EDITORIAL_ENABLED: "true",
  CONTENT_DB: published,
  DRAFTS_DB: {},
  EDITORIAL: {
    getByName: () => ({
      get: async () => {
        if (boundary.unavailable) throw new Error("storage_unavailable");
        return boundary.draft;
      },
    }),
  },
});

async function render(page, path, params = {}) {
  const container = await AstroContainer.create();
  container.addServerRenderer({
    name: "@astrojs/react",
    renderer: reactRenderer,
  });
  container.addClientRenderer({
    name: "@astrojs/react",
    entrypoint: "@astrojs/react/client.js",
  });
  const response = await container.renderToResponse(page, {
    request: new Request(`http://localhost${path}`),
    params,
    partial: false,
  });
  const html = await response.text();
  const document = new JSDOM(html).window.document;
  return { status: response.status, document };
}

describe("EditorialLayout Astro rendering", () => {
  beforeEach(() => {
    boundary.unavailable = false;
    boundary.draft = null;
    workerEnv.CONTENT_DB = published;
  });

  it("opens a published record from the content store without a draft", async () => {
    const { status, document } = await render(
      RecordPage,
      "/content/writing/live-post",
      { collection: "writing", id: "live-post" },
    );
    expect(status).toBe(200);
    expect(document.title).toBe("Live post | Admin");
    expect(
      document
        .querySelector('astro-island[component-export="EditorialApp"]')
        .getAttribute("props"),
    ).toContain('"editorRecord"');
  });

  it("says a record is unavailable, not missing, when the content store fails", async () => {
    workerEnv.CONTENT_DB = {};
    const { status, document } = await render(
      RecordPage,
      "/content/writing/live-post",
      { collection: "writing", id: "live-post" },
    );
    expect(status).toBe(503);
    expect(document.querySelector("[role=main]")?.textContent).toContain(
      "Record unavailable",
    );
  });

  it.each([
    ["projects", "/content/projects", "Back to Portfolio"],
    ["writing", "/content/writing", "Back to Writing"],
  ])(
    "preserves the missing %s fallback, back to its own library",
    async (collection, library, label) => {
      const { status, document } = await render(
        RecordPage,
        `/content/${collection}/missing`,
        {
          collection,
          id: "missing",
        },
      );
      expect(status).toBe(404);
      const main = document.querySelector("[role=main]");
      expect(main?.textContent).toContain("Record not found");
      expect(
        [...main.querySelectorAll(`a[href="${library}"]`)].map(
          (link) => link.textContent,
        ),
      ).toContain(label);
    },
  );

  it("preserves the unavailable fallback when the private reader fails", async () => {
    boundary.unavailable = true;
    const { status, document } = await render(
      RecordPage,
      "/content/writing/missing",
      {
        collection: "writing",
        id: "missing",
      },
    );
    expect(status).toBe(503);
    const main = document.querySelector("[role=main]");
    expect(main?.textContent).toContain("Record unavailable");
    expect(
      [...main.querySelectorAll('a[href="/content/writing"]')].map(
        (link) => link.textContent,
      ),
    ).toContain("Back to Writing");
  });

  it("retains client hydration instructions for the actual catalog and shell", async () => {
    const { status, document } = await render(
      CatalogPage,
      "/content/dev-catalog",
    );
    expect(status).toBe(200);
    expect(document.querySelector("h1")?.textContent).toBe("Admin components");
    const shell = document.querySelector(
      'astro-island[component-export="EditorialApp"]',
    );
    const catalog = shell?.querySelector(
      'astro-island[component-export="DevOpenAICatalog"]',
    );
    expect(shell?.getAttribute("client")).toBe("load");
    expect(catalog?.getAttribute("client")).toBe("load");
    const scripts = [...document.scripts].map((script) => script.textContent);
    const registration = scripts.find((script) =>
      script.includes("customElements.define"),
    );
    const load = scripts.find(
      (script) =>
        script.includes("window.dispatchEvent") &&
        script.includes("astro:load"),
    );
    expect(registration).toBeDefined();
    expect(load).toBeDefined();
    // Exercise the emitted bootstrap in an empty document, where no island
    // can connect or import modules. Compiler quote/minifier choices are free.
    const runtime = new JSDOM("", { runScripts: "outside-only" });
    try {
      const loaded = vi.fn();
      runtime.window.addEventListener("astro:load", loaded);
      runtime.window.eval(registration);
      runtime.window.eval(load);
      expect(runtime.window.customElements.get("astro-island")).toBeTypeOf(
        "function",
      );
      expect(runtime.window.Astro?.load).toBeTypeOf("function");
      expect(loaded).toHaveBeenCalledTimes(1);
    } finally {
      runtime.window.close();
    }
  });
});

it("reopens a private-only project in the real Astro editor route", async () => {
  boundary.draft = {
    key: "content/public/projects/new-project.md",
    source: "---\ntitle: New project\npublic_state: hidden\n---\n",
    revision: 1,
    updatedAt: 1000,
    discardedAt: null,
    basePublicationId: null,
    baseSourceSha256: "a".repeat(64),
  };
  const { status, document } = await render(
    RecordPage,
    "/content/projects/new-project",
    { collection: "projects", id: "new-project" },
  );
  expect(status).toBe(200);
  expect(document.title).toBe("New project | Admin");
  const shell = document.querySelector(
    'astro-island[component-export="EditorialApp"]',
  );
  const props = shell.getAttribute("props");
  expect(props).toContain('"editorRecord"');
  expect(props).toContain('"work"');
  expect(props).toContain('"new-project"');
  expect(document.querySelector("[role=main]")?.textContent).not.toContain(
    "Record not found",
  );
});
