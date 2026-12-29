import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { parse, stringify } from "yaml";
import {
  serve,
  fileAssets,
  renderedDir,
  workerWithManifestAssets,
  executionContext,
  worker,
} from "./worker-runtime.mjs";
import {
  contentDatabase as emptyDatabase,
  contentEnv as cms,
  sha256 as hash,
} from "./content-database.mjs";
import { collectGitSeed } from "../../../scripts/content/content-d1-seed.mjs";

// Actual emitted Astro/Worker rendering with a synthetic SQLite D1 adapter.
// This proves read/query/render integration, not provider D1 transaction semantics.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const source = (kind, id) =>
  readFileSync(join(root, "content/public", kind, `${id}.md`), "utf8");
const original = source("writing", "awareness-is-alpha");
const seedFixture = await collectGitSeed(root);
function database() {
  const db = emptyDatabase();
  for (const row of seedFixture.records)
    db.publish({
      kind: row.record.kind,
      id: row.record.id,
      text: row.source,
      operation: `git-seed.${row.record.kind}.${row.record.id}`,
    });
  db.resetFixtureVersion();
  return db;
}
function edit(raw, fields, body) {
  const front = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  return `---\n${stringify({ ...parse(front[1]), ...fields })}---\n${body ?? raw.slice(front[0].length)}`;
}
const staleAssets = fileAssets(renderedDir);
const paths = [
  "/",
  "/writing",
  "/work",
  "/systems",
  "/writing/awareness-is-alpha",
  "/work/chainedchat",
  "/feed.xml",
  "/search-index.json",
  "/sitemap.xml",
  "/api/content-version",
];

test("published homepage honors stored section order and visibility", async () => {
  const db = database();
  try {
    const home = source("pages", "home");
    const data = parse(home.match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
    data.sections.intro.heading = "Sentinel homepage intro";
    data.sections.past_work.label = "Sentinel homepage work";
    data.sections.latest_thoughts.label = "Sentinel homepage writing";
    const render = async (fields = {}) => {
      db.publish({
        kind: "page",
        id: "home",
        text: edit(home, { ...data, ...fields }),
      });
      const response = await serve("/", cms(db));
      assert.equal(response.status, 200);
      return response.text();
    };
    const labels = [
      "Sentinel homepage intro",
      "Sentinel homepage work",
      "Sentinel homepage writing",
    ];
    const assertOrder = (html, ordered) => {
      const positions = ordered.map((label) => html.indexOf(label));
      assert.ok(
        positions.every((position) => position >= 0),
        "each requested section is rendered",
      );
      assert.deepEqual(
        [...positions].sort((a, b) => a - b),
        positions,
        "DOM reading order follows stored section order",
      );
      for (const label of ordered)
        assert.equal(html.split(label).length - 1, 1, "sections render once");
    };
    assertOrder(await render(), labels);
    assertOrder(
      await render({
        section_order: ["latest_thoughts", "past_work", "intro"],
      }),
      [...labels].reverse(),
    );
    data.sections.intro.visible = false;
    const hiddenIntro = await render({
      section_order: ["latest_thoughts", "intro", "past_work"],
    });
    assertOrder(hiddenIntro, [labels[2], labels[1]]);
    assert.ok(
      !hiddenIntro.includes(labels[0]),
      "a hidden intro is absent from the response",
    );
    assert.doesNotMatch(
      hiddenIntro,
      /aria-label="experience"/,
      "the intro's experience group follows intro visibility",
    );
    data.sections.past_work.visible = false;
    data.sections.latest_thoughts.visible = false;
    const hiddenAll = await render();
    for (const label of labels)
      assert.ok(
        !hiddenAll.includes(label),
        "each section respects its visibility flag",
      );
  } finally {
    db.close();
  }
});

test("published project card overrides reach the homepage card", async () => {
  const db = database();
  try {
    db.publish({
      kind: "work",
      id: "agents",
      text: edit(source("projects", "agents"), {
        homepage_placement: "work",
        // Keep the subject inside the limited homepage selection as the real
        // project catalog grows; this test exercises authored card overrides.
        homepage_order: 10000,
        card_title: "Sentinel card title",
        card_copy: "Sentinel wide copy",
        card_copy_compact: "Sentinel **compact** copy",
      }),
    });
    const response = await serve("/", cms(db));
    assert.equal(response.status, 200);
    const html = await response.text();
    const card = html.match(
      /<a\b[^>]*href="\/work\/agents"[^>]*>[\s\S]*?<\/a>/,
    )?.[0];
    assert.ok(
      card,
      "the published project is rendered as a homepage work card",
    );
    assert.match(card, /Sentinel card title/);
    assert.match(card, /Sentinel wide copy/);
    assert.match(
      card,
      /responsive-copy__compact[^>]*>\s*<span class="inline-copy">Sentinel <strong>compact<\/strong> copy<\/span>/,
      "the authored compact variant and inline formatting reach responsive markup",
    );
  } finally {
    db.close();
  }
});

// The verification API never revalidates.
const uncached = new Set(["/api/content-version"]);
const cmsTag = (version) =>
  new RegExp(`^"cms1-v${version}-[0-9a-f]{24}"$`, "u");
/** A published 200 revalidates against a version validator; everything else
 * (404, verification) stays no-store without one. A published picture may stay
 * in the visitor's own browser. Shared caches stay out either way. */
function version(
  response,
  expected,
  { cacheable = false, media = false } = {},
) {
  assert.equal(response.headers.get("x-content-version"), String(expected));
  assert.equal(response.headers.get("x-content-schema"), "1");
  if (cacheable) {
    assert.equal(
      response.headers.get("cache-control"),
      "public, max-age=0, must-revalidate",
    );
    assert.match(response.headers.get("etag") ?? "", cmsTag(expected));
  } else {
    assert.equal(
      response.headers.get("cache-control"),
      media ? "private, max-age=604800, immutable" : "no-store",
    );
    assert.equal(response.headers.get("etag"), null);
  }
  assert.equal(response.headers.get("cdn-cache-control"), "no-store");
  assert.equal(
    response.headers.get("cloudflare-cdn-cache-control"),
    "no-store",
  );
}

test("article source links expose authored metadata with safe internal and external navigation", async () => {
  const db = database();
  try {
    for (const fixture of [
      {
        artifact_url: "https://example.test/source",
        artifact_label: "Sentinel source",
        artifact_type: "repo",
        label: "Sentinel source",
        external: true,
      },
      {
        artifact_url: "/work/quantercise",
        artifact_label: "Sentinel internal source",
        label: "Sentinel internal source",
        external: false,
      },
      {
        artifact_url: "#source-proof",
        artifact_label: "  ",
        artifact_type: "gist",
        label: "view gist",
        external: false,
      },
      {
        artifact_url: "https://example.test/fallback",
        label: "view source",
        external: true,
      },
      {
        artifact_label: "Sentinel missing source",
        label: undefined,
        external: false,
      },
    ]) {
      const { label, external, ...fields } = fixture;
      db.publish({ text: edit(original, fields) });
      const response = await serve("/writing/awareness-is-alpha", cms(db));
      assert.equal(response.status, 200);
      const html = await response.text();
      const link = html.match(
        /<a\b[^>]*class="[^"]*\barticle-source\b[^"]*"[^>]*>[\s\S]*?<\/a>/,
      )?.[0];
      if (!label) {
        assert.equal(
          link,
          undefined,
          "metadata without a destination must not add an empty link",
        );
        assert.ok(!html.includes("Sentinel missing source"));
        continue;
      }
      assert.ok(link, `source link for ${fields.artifact_url}`);
      assert.ok(link.includes(`href="${fields.artifact_url}"`));
      assert.ok(
        link.includes(label),
        "the authored label or metadata fallback names the link",
      );
      if (external) {
        assert.match(link, /target="_blank"/);
        assert.match(link, /rel="noopener noreferrer"/);
        assert.ok(link.includes(`aria-label="${label} (opens in new tab)"`));
      } else {
        assert.doesNotMatch(
          link,
          /\btarget=|\brel=/,
          "internal destinations stay in the current tab",
        );
      }
    }
  } finally {
    db.close();
  }
});

test("activated CMS fails closed without its database, even with old asset responses", async () => {
  for (const path of paths) {
    const response = await serve(path, cms(undefined, { ASSETS: staleAssets }));
    assert.equal(response.status, 503, path);
    assert.equal(await response.text(), "Content unavailable", path);
    assert.equal(response.headers.get("cache-control"), "no-store", path);
  }
});

test("every runtime mode but cms fails closed, even when the database is healthy", async () => {
  // Git is never a runtime source on its own: absent and "legacy" refuse the
  // same way any unknown mode does, on every content surface.
  const db = database();
  try {
    db.publish();
    for (const CONTENT_RUNTIME of [
      undefined,
      "legacy",
      null,
      "CMS",
      "disabled",
      "",
      false,
    ]) {
      for (const path of [
        "/",
        "/writing",
        "/writing/awareness-is-alpha",
        "/work",
        "/work/chainedchat",
        "/systems",
        "/feed.xml",
        "/sitemap.xml",
        "/search-index.json",
        "/api/content-version",
        `/images/editorial/${"a".repeat(64)}.png`,
      ]) {
        const response = await serve(path, {
          ...cms(db),
          CONTENT_RUNTIME,
          ASSETS: staleAssets,
        });
        assert.equal(response.status, 503, `${CONTENT_RUNTIME} ${path}`);
        assert.equal(await response.text(), "Content unavailable");
        assert.equal(response.headers.get("cache-control"), "no-store");
      }
    }
    // An env with no CONTENT_RUNTIME key at all refuses the same way.
    const unset = cms(db, { ASSETS: staleAssets });
    delete unset.CONTENT_RUNTIME;
    assert.equal((await serve("/writing", unset)).status, 503);
    assert.equal(db.reads, 0);
    assert.equal(db.versionReads, 0);
  } finally {
    db.close();
  }
});

test("one coherent read per request drives pages and discovery immediately", async () => {
  const db = database();
  try {
    const text = edit(
      original,
      {
        title: "CMS runtime title",
        summary: "CMS subtitle updated without deployment",
        opening:
          "An opening from real experience. <script>not executable</script>",
      },
      "CMS body marker.\n\n<script>alert('unsafe')</script>\n\n**still bold**",
    );
    const receipt = db.publish({ text });
    for (const path of paths) {
      const before = db.reads;
      const response = await serve(path, cms(db, { ASSETS: staleAssets }));
      assert.equal(response.status, 200, path);
      version(response, 1, { cacheable: !uncached.has(path) });
      assert.equal(
        db.reads - before,
        uncached.has(path) ? 0 : 1,
        `${path} loads only its required inventory`,
      );
      const result = await response.text();
      if (
        [
          "/writing",
          "/writing/awareness-is-alpha",
          "/feed.xml",
          "/search-index.json",
        ].includes(path)
      ) {
        assert.match(result, /CMS runtime title/, path);
        assert.match(result, /CMS subtitle updated without deployment/, path);
      }
      if (path === "/writing/awareness-is-alpha") {
        assert.match(result, /data-article-opening/);
        assert.match(result, /An opening from real experience/);
        assert.doesNotMatch(result, /<script>not executable/);
        assert.ok(
          result.indexOf("data-article-opening") <
            result.indexOf("CMS body marker"),
        );
        assert.match(result, /CMS body marker/);
        assert.match(result, /<strong>still bold<\/strong>/);
        assert.doesNotMatch(result, /<script>alert/);
        // The share image is the record's own.
        assert.match(
          result,
          /\/social\/writing\/awareness-is-alpha\.png\?v=[a-z0-9]+"/,
        );
        assert.doesNotMatch(result, /"dateModified"/);
        assert.equal(response.headers.get("x-content-sha256"), receipt.digest);
      }
    }
    const proof = await serve(
      "/api/content-version?kind=writing&id=awareness-is-alpha",
      cms(db),
    );
    assert.deepEqual(await proof.json(), {
      runtime: 2,
      contentSchemaVersion: 1,
      inventoryVersion: 1,
      visible: true,
      publicationId: receipt.operation,
      sourceSha256: receipt.digest,
    });
  } finally {
    db.close();
  }
});

test("unpublication suppresses Git detail, listings, homepage, discovery and private proof", async () => {
  const db = database();
  try {
    db.publish({ text: edit(original, { status: "draft" }) });
    const response = await serve(
      "/writing/awareness-is-alpha",
      cms(db, { ASSETS: staleAssets }),
    );
    assert.equal(response.status, 404);
    version(response, 1);
    for (const path of [
      "/",
      "/writing",
      "/feed.xml",
      "/search-index.json",
      "/sitemap.xml",
    ]) {
      const response = await serve(path, cms(db, { ASSETS: staleAssets }));
      assert.equal(response.status, 200, path);
      assert.doesNotMatch(
        await response.text(),
        /\/writing\/awareness-is-alpha|"slug":"awareness-is-alpha"/,
        path,
      );
    }
    for (const id of ["awareness-is-alpha", "not-a-publication"]) {
      const proof = await serve(
        `/api/content-version?kind=writing&id=${id}`,
        cms(db),
      );
      assert.deepEqual(await proof.json(), {
        runtime: 2,
        contentSchemaVersion: 1,
        inventoryVersion: 1,
        visible: false,
      });
    }
  } finally {
    db.close();
  }
});

test("homepage essay attribution follows its published slug and withdrawal", async () => {
  const db = database();
  const id = "saturdays-are-for-claude-code";
  const essay = source("writing", id);
  const renamedSlug = "coding-agent-usage-limits";
  const coverage = (html) => {
    const paragraph = html.match(
      /<aside class="press-mention[^>]*>(.*?)<\/aside>/s,
    );
    assert.ok(paragraph, "homepage reporting attribution is rendered");
    return paragraph[1];
  };
  try {
    db.publish({ id, text: essay });
    let attribution = coverage(await (await serve("/", cms(db))).text());
    assert.match(
      attribution,
      /href="\/writing\/saturdays-are-for-claude-code"/,
    );

    db.publish({ id, text: edit(essay, { slug: renamedSlug }) });
    attribution = coverage(await (await serve("/", cms(db))).text());
    assert.match(attribution, /href="\/writing\/coding-agent-usage-limits"/);
    assert.doesNotMatch(attribution, /saturdays-are-for-claude-code/);
    assert.equal((await serve(`/writing/${renamedSlug}`, cms(db))).status, 200);
    assert.equal((await serve(`/writing/${id}`, cms(db))).status, 404);

    // An address it had before forwards, and lists that name it still show it.
    const moved = { slug: renamedSlug, former_slugs: [id] };
    db.publish({ id, text: edit(essay, moved) });
    const old = await serve(`/writing/${id}?from=feed`, cms(db));
    assert.equal(old.status, 301);
    assert.equal(
      old.headers.get("location"),
      `/writing/${renamedSlug}?from=feed`,
    );

    db.publish({ id, text: edit(essay, { ...moved, status: "draft" }) });
    assert.equal((await serve(`/writing/${id}`, cms(db))).status, 404);
    attribution = coverage(await (await serve("/", cms(db))).text());
    assert.doesNotMatch(attribution, /<a\b|read the story|\/writing\//);
    assert.equal((await serve(`/writing/${renamedSlug}`, cms(db))).status, 404);
  } finally {
    db.close();
  }
});

test("the homepage draws its featured card from the published record", async () => {
  const db = database();
  const home = source("pages", "home");
  const publish = (featured) =>
    db.publish({ kind: "page", id: "home", text: edit(home, { featured }) });
  const card = async () => {
    const html = await (await serve("/", cms(db))).text();
    return html.match(/<aside class="press-mention.*?<\/aside>/s)?.[0];
  };
  try {
    assert.match(await card(), /business-insider-wordmark\.svg/);

    const logo = `/images/editorial/${"a".repeat(64)}.png`;
    publish({
      logo_src: logo,
      logo_alt: "the paper",
      logo_tone: "default",
      title: "a new title",
      copy: "a new line",
      link_label: "open it",
      link_href: "/work/chainedchat",
    });
    let html = await card();
    for (const text of [logo, "the paper", "a new title", "a new line"])
      assert.ok(html.includes(text), text);
    assert.match(html, /href="\/work\/chainedchat"[^>]*>.*open it/s);
    assert.doesNotMatch(html, /business insider|claude code/);

    publish({ link_href: "https://example.com/story" });
    assert.match(await card(), /href="https:\/\/example\.com\/story"/);

    // Each part can go without leaving a gap or a dead link behind.
    publish({ logo_src: "", copy: "", link_href: "" });
    html = await card();
    assert.doesNotMatch(html, /<img|<a\b|press-mention__copy/);
    publish({ link_href: "/work/not-a-project" });
    assert.doesNotMatch(await card(), /<a\b/);

    publish({ visible: false });
    assert.equal(await card(), undefined);
  } finally {
    db.close();
  }
});

test("visible and hidden project records overlay before public-state filtering", async () => {
  const db = database();
  try {
    const project = source("projects", "chainedchat");
    db.publish({
      kind: "work",
      id: "chainedchat",
      text: edit(project, { card_copy: "CMS project subtitle" }),
    });
    let response = await serve("/work/chainedchat", cms(db));
    assert.equal(response.status, 200);
    assert.match(await response.text(), /CMS project subtitle/);
    db.publish({
      kind: "work",
      id: "chainedchat",
      text: edit(project, { public_state: "hidden" }),
    });
    response = await serve(
      "/work/chainedchat",
      cms(db, { ASSETS: staleAssets }),
    );
    assert.equal(response.status, 404);
    assert.doesNotMatch(
      await (await serve("/work", cms(db))).text(),
      /href="\/work\/chainedchat"/,
    );
  } finally {
    db.close();
  }
});

test("a work page renamed long ago follows its project and never loops", async () => {
  const db = database();
  try {
    const project = source("projects", "agents");
    const old = "/work/claude-code-tips";
    db.publish({ kind: "work", id: "agents", text: project });
    let response = await serve(`${old}?from=feed`, cms(db));
    assert.equal(response.status, 301);
    assert.equal(response.headers.get("location"), "/work/agents?from=feed");
    // Kept by a browser, it would loop once the address moves back.
    assert.equal(response.headers.get("cache-control"), "no-cache");

    // Its old name is free to be its address again.
    db.publish({
      kind: "work",
      id: "agents",
      text: edit(project, {
        slug: "claude-code-tips",
        former_slugs: ["agents"],
        detail_path: old,
      }),
    });
    assert.equal((await serve(old, cms(db))).status, 200);
    response = await serve("/work/agents", cms(db));
    assert.equal(response.status, 301);
    assert.equal(response.headers.get("location"), old);
  } finally {
    db.close();
  }
});

test("page overrides and a new CMS article render without bundled content or code changes", async () => {
  const db = database();
  try {
    const home = source("pages", "home").replace(
      "hi, i'm ani potts!",
      "CMS home heading",
    );
    db.publish({ kind: "page", id: "home", text: home });
    db.publish({
      id: "synthetic-new-article",
      text: edit(
        original,
        { slug: "synthetic-new-article", title: "New CMS article" },
        "A new article body.",
      ),
    });
    const page = await serve("/", cms(db));
    assert.match(await page.text(), /CMS home heading/);
    const article = await serve("/writing/synthetic-new-article", cms(db));
    assert.equal(article.status, 200);
    assert.match(await article.text(), /A new article body/);
    version(article, 2, { cacheable: true });
  } finally {
    db.close();
  }
});

const cacheablePaths = paths.filter((path) => !uncached.has(path));

test("published routes revalidate to a 304 from the version counter alone", async () => {
  const db = database();
  try {
    db.publish();
    for (const path of cacheablePaths) {
      const env = cms(db, { ASSETS: staleAssets });
      const first = await serve(path, env);
      assert.equal(first.status, 200, path);
      version(first, 1, { cacheable: true });
      const etag = first.headers.get("etag");
      const again = await serve(path, env);
      assert.equal(again.headers.get("etag"), etag, `${path} stable`);
      await again.body?.cancel();
      await first.body?.cancel();

      // HEAD carries the tag GET does, with no body.
      const head = await serve(path, env, { method: "HEAD" });
      assert.equal(head.status, 200, `HEAD ${path}`);
      assert.equal(head.headers.get("etag"), etag, `HEAD ${path}`);
      assert.equal(head.body, null, `HEAD ${path}`);

      for (const [method, validator] of [
        ["GET", etag],
        ["HEAD", etag],
        ["GET", `W/${etag}`],
        ["GET", `"stale", ${etag}`],
      ]) {
        const [full, counter] = [db.reads, db.versionReads];
        const response = await serve(path, env, {
          method,
          headers: { "if-none-match": validator },
        });
        const label = `${method} ${path} (${validator})`;
        assert.equal(response.status, 304, label);
        assert.equal(response.body, null, label);
        assert.equal(response.headers.get("etag"), etag, label);
        version(response, 1, { cacheable: true });
        assert.equal(db.reads, full, `${label} loads no publications`);
        assert.equal(
          db.versionReads,
          counter + 1,
          `${label} reads the counter`,
        );
      }
      // `*` is answered after rendering, and only for a 200.
      const any = await serve(path, env, { headers: { "if-none-match": "*" } });
      assert.equal(any.status, 304, `* ${path}`);
    }
    for (const path of ["/writing/not-a-publication", "/work/not-a-project"]) {
      const missing = await serve(path, cms(db, { ASSETS: staleAssets }), {
        headers: { "if-none-match": "*" },
      });
      assert.equal(missing.status, 404, path);
      version(missing, 1);
      assert.equal(missing.headers.get("x-robots-tag"), "noindex", path);
      assert.match(await missing.text(), /nothing here\./, path);
    }
    // Verification stays uncached whatever the client sends.
    const proof = await serve("/api/content-version", cms(db), {
      headers: { "if-none-match": "*" },
    });
    assert.equal(proof.status, 200);
    version(proof, 1);
  } finally {
    db.close();
  }
});

test("a publish changes every validator and the next request renders it", async () => {
  const db = database();
  try {
    db.publish();
    const before = new Map();
    for (const path of cacheablePaths) {
      const response = await serve(path, cms(db));
      before.set(path, response.headers.get("etag"));
      await response.body?.cancel();
    }
    db.publish({
      text: edit(original, { title: "Republished title" }),
    });
    for (const path of cacheablePaths) {
      const response = await serve(path, cms(db), {
        headers: { "if-none-match": before.get(path) },
      });
      assert.equal(response.status, 200, path);
      version(response, 2, { cacheable: true });
      assert.notEqual(response.headers.get("etag"), before.get(path), path);
      const body = await response.text();
      if (
        [
          "/writing",
          "/writing/awareness-is-alpha",
          "/feed.xml",
          "/search-index.json",
        ].includes(path)
      )
        assert.match(body, /Republished title/, path);
    }
    // Every route and version gets its own tag.
    assert.equal(new Set(before.values()).size, cacheablePaths.length);
  } finally {
    db.close();
  }
});

test("failures stay no-store even for a client holding a validator", async () => {
  const db = database();
  try {
    db.publish();
    const good = await serve("/writing/awareness-is-alpha", cms(db));
    const etag = good.headers.get("etag");
    await good.body?.cancel();
    // The counter moves to an activation that cannot render.
    db.publish({ text: "invalid source" });
    for (const validator of [etag, "*"]) {
      const response = await serve(
        "/writing/awareness-is-alpha",
        cms(db, { ASSETS: staleAssets }),
        { headers: { "if-none-match": validator } },
      );
      assert.equal(response.status, 503, validator);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.get("etag"), null);
    }
  } finally {
    db.close();
  }
  for (const env of [
    cms(undefined, { ASSETS: staleAssets }),
    cms({
      prepare() {
        throw Error("private provider failure");
      },
    }),
  ]) {
    const response = await serve("/", env, {
      headers: { "if-none-match": '"cms1-v1-000000000000000000000000"' },
    });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("etag"), null);
  }
});

test("the colo copy is keyed by version, so a publish is never answered from it", async () => {
  const store = new Map();
  const pending = [];
  const previous = globalThis.caches.default;
  globalThis.caches.default = {
    async match(key) {
      const entry = store.get(key);
      return entry
        ? new Response(entry.body, { headers: entry.headers })
        : undefined;
    },
    async put(key, response) {
      assert.equal(
        response.headers.get("cache-control"),
        "public, max-age=86400",
      );
      assert.equal(response.headers.get("cdn-cache-control"), null);
      store.set(key, {
        body: await response.arrayBuffer(),
        headers: [...response.headers],
      });
    },
  };
  const ctx = {
    waitUntil(promise) {
      pending.push(promise);
    },
    passThroughOnException() {},
  };
  const fetchWith = (path, env, init) =>
    worker.fetch(new Request(`https://anipotts.com${path}`, init), env, ctx);
  const db = database();
  try {
    db.publish();
    const path = "/writing/awareness-is-alpha";
    const miss = await fetchWith(path, cms(db));
    assert.equal(miss.headers.get("x-content-cache"), "miss");
    const rendered = await miss.text();
    await Promise.all(pending.splice(0));
    assert.equal(store.size, 1);
    assert.match(
      [...store.keys()][0],
      /^https:\/\/anipotts\.com\/writing\/awareness-is-alpha\?cms-etag=cms1-v1-/u,
    );

    const hit = await fetchWith(path, cms(db));
    assert.equal(hit.status, 200);
    assert.equal(hit.headers.get("x-content-cache"), "hit");
    version(hit, 1, { cacheable: true });
    assert.equal(hit.headers.get("etag"), miss.headers.get("etag"));
    assert.equal(
      hit.headers.get("x-content-sha256"),
      miss.headers.get("x-content-sha256"),
    );
    assert.equal(await hit.text(), rendered);

    db.publish({ text: edit(original, { title: "After the colo copy" }) });
    const fresh = await fetchWith(path, cms(db));
    assert.equal(fresh.headers.get("x-content-cache"), "miss");
    version(fresh, 2, { cacheable: true });
    assert.match(await fresh.text(), /After the colo copy/);
    await Promise.all(pending.splice(0));
    assert.equal(store.size, 2);

    // Only 200s are stored.
    const absent = await fetchWith("/writing/not-a-publication", cms(db));
    assert.equal(absent.status, 404);
    await absent.body?.cancel();
    await Promise.all(pending.splice(0));
    assert.equal(store.size, 2);
  } finally {
    db.close();
    if (previous === undefined) delete globalThis.caches.default;
    else globalThis.caches.default = previous;
  }
});

test("invalid schema, source, hash and storage errors never resurrect Git content", async () => {
  for (const invalid of [
    { schema: 2 },
    { digest: "0".repeat(64) },
    { text: "invalid source" },
  ]) {
    const db = database();
    try {
      db.publish(invalid);
      for (const path of ["/writing/awareness-is-alpha", "/feed.xml"]) {
        const response = await serve(path, cms(db, { ASSETS: staleAssets }));
        assert.equal(response.status, 503);
        assert.equal(await response.text(), "Content unavailable");
      }
    } finally {
      db.close();
    }
  }
  const response = await serve(
    "/",
    cms(
      {
        prepare() {
          throw Error("private provider failure");
        },
      },
      { ASSETS: staleAssets },
    ),
  );
  assert.equal(response.status, 503);
  assert.equal(await response.text(), "Content unavailable");
});

test("route collisions reject rendering instead of choosing an arbitrary record", async () => {
  const db = database();
  try {
    db.publish({ id: "synthetic-collision", text: original });
    const response = await serve("/writing/awareness-is-alpha", cms(db));
    assert.equal(response.status, 503);
  } finally {
    db.close();
  }
});

test("media requires an active visible reference before either asset or bucket access", async () => {
  const db = database();
  const id = `${"a".repeat(64)}.png`;
  const path = `/images/editorial/${id}`;
  let gets = 0,
    assetReads = 0;
  const env = cms(db, {
    ASSETS: {
      async fetch() {
        assetReads++;
        return new Response(null, { status: 404 });
      },
    },
    CONTENT_MEDIA: {
      async get(key) {
        gets++;
        assert.equal(key, id);
        return { body: new Uint8Array([1, 2, 3]), size: 3 };
      },
    },
  });
  try {
    assert.equal((await serve(path, env)).status, 404);
    assert.equal(gets + assetReads, 0, "unknown asset never reaches storage");
    db.publish({ text: edit(original, {}, `![Fixture image](${path})`) });
    let response = await serve(path, env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    version(response, 1, { media: true });
    assert.deepEqual(
      [...new Uint8Array(await response.arrayBuffer())],
      [1, 2, 3],
    );
    assert.equal(
      (await serve(path, { ...env, CONTENT_MEDIA: undefined })).status,
      503,
    );
    db.publish({
      text: edit(original, { status: "draft" }, `![Fixture image](${path})`),
    });
    const before = gets + assetReads;
    response = await serve(path, env);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(
      gets + assetReads,
      before,
      "hidden and historical references never reach storage",
    );
  } finally {
    db.close();
  }
});

test("the adapter image endpoint cannot serve editorial media", async () => {
  let reads = 0;
  const assets = {
    async fetch() {
      reads++;
      return new Response("bytes", {
        headers: { "content-type": "image/png" },
      });
    },
  };
  for (const path of [
    `/_image?href=%2Fimages%2Feditorial%2F${"d".repeat(64)}.png`,
    `/_image?href=/images/editorial/${"d".repeat(64)}.png&w=1200`,
    `/_image?href=/images/editorial/${"d".repeat(64)}.png`,
    "/_image/",
  ]) {
    const response = await serve(path, { ASSETS: assets });
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("cache-control"), "no-store", path);
  }
  assert.equal(reads, 0);
});

test("the adapter manifest cannot expose an old bundled editorial image", async () => {
  const db = database();
  const path = `/images/editorial/${"c".repeat(64)}.png`;
  const fixtureWorker = await workerWithManifestAssets([path]);
  let reads = 0;
  try {
    const response = await fixtureWorker.fetch(
      new Request(`https://anipotts.com${path}`),
      cms(db, {
        ASSETS: {
          async fetch() {
            reads++;
            return new Response("previously public bytes");
          },
        },
      }),
      executionContext,
    );
    assert.equal(response.status, 404);
    assert.equal(reads, 0);
  } finally {
    db.close();
  }
});

test("Markdown text mentioning a private image is not a public media reference", async () => {
  const db = database();
  const path = `/images/editorial/${"b".repeat(64)}.png`;
  try {
    db.publish({
      text: edit(
        original,
        {},
        `\`![private](${path})\`\n\n<!-- ![private](${path}) -->`,
      ),
    });
    assert.equal((await serve(path, cms(db))).status, 404);
  } finally {
    db.close();
  }
});

test("healthy empty CMS and partial CMS never resurrect bundled publications", async () => {
  const db = emptyDatabase();
  try {
    for (const path of ["/", "/work", "/writing", "/systems"]) {
      const response = await serve(path, cms(db, { ASSETS: staleAssets }));
      assert.equal(response.status, 503, path);
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
    for (const path of ["/writing/awareness-is-alpha", "/work/chainedchat"])
      assert.equal((await serve(path, cms(db))).status, 404, path);
    const proof = await serve(
      "/api/content-version?kind=writing&id=awareness-is-alpha",
      cms(db),
    );
    assert.deepEqual(await proof.json(), {
      runtime: 2,
      contentSchemaVersion: 1,
      inventoryVersion: 0,
      visible: false,
    });
    // Publish only required pages. Unactivated seed writing/projects stay absent.
    for (const row of seedFixture.records.filter(
      (row) => row.record.kind === "page",
    ))
      db.publish({
        kind: row.record.kind,
        id: row.record.id,
        text: row.source,
      });
    for (const path of [
      "/",
      "/work",
      "/writing",
      "/systems",
      "/feed.xml",
      "/search-index.json",
      "/sitemap.xml",
    ]) {
      const response = await serve(path, cms(db));
      assert.equal(response.status, 200, path);
      assert.doesNotMatch(
        await response.text(),
        /href="\/writing\/awareness-is-alpha|href="\/work\/chainedchat/,
      );
    }
    for (const path of ["/writing/awareness-is-alpha", "/work/chainedchat"])
      assert.equal((await serve(path, cms(db))).status, 404, path);
  } finally {
    db.close();
  }
});

test("record verification pins one identity despite unrelated inventory corruption", async () => {
  const db = database();
  try {
    db.publish({
      id: "unrelated-corrupt",
      text: original,
      digest: "0".repeat(64),
    });
    const response = await serve(
      "/api/content-version?kind=writing&id=awareness-is-alpha",
      cms(db),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      runtime: 2,
      contentSchemaVersion: 1,
      inventoryVersion: 1,
      visible: true,
      publicationId: "git-seed.writing.awareness-is-alpha",
      sourceSha256: hash(original),
    });
    assert.equal(
      (
        await serve(
          "/api/content-version?kind=writing&id=unrelated-corrupt",
          cms(db),
        )
      ).status,
      503,
    );
    assert.equal((await serve("/writing", cms(db))).status, 503);
  } finally {
    db.close();
  }
});

test("old .html content URLs redirect to their reader routes", async () => {
  const db = database();
  try {
    for (const [path, target] of [
      ["/index.html", "/"],
      ["/writing.html", "/writing"],
      ["/work.html", "/work"],
      ["/systems.html", "/systems"],
      ["/writing/awareness-is-alpha.html", "/writing/awareness-is-alpha"],
      ["/work/chainedchat.html", "/work/chainedchat"],
    ]) {
      const response = await serve(path, cms(db, { ASSETS: staleAssets }));
      assert.equal(response.status, 308, path);
      assert.equal(
        response.headers.get("location"),
        `https://anipotts.com${target}`,
        path,
      );
    }
    assert.equal(db.reads + db.versionReads, 0);
  } finally {
    db.close();
  }
});

test("encoded CMS paths cannot bypass publication guards through ASSETS", async () => {
  let reads = 0;
  const env = {
    CONTENT_RUNTIME: "cms",
    ASSETS: {
      async fetch() {
        reads++;
        return new Response("obsolete bundled bytes");
      },
    },
  };
  const id = `${"a".repeat(64)}.png`;
  for (const [path, canonical] of [
    [`/images/%65ditorial/${id}`, `/images/editorial/${id}`],
    ["/%77riting/awareness-is-alpha", "/writing/awareness-is-alpha"],
    ["/%69ndex.html", "/index.html"],
  ]) {
    const response = await serve(path, env);
    assert.equal(response.status, 308);
    assert.equal(new URL(response.headers.get("location")).pathname, canonical);
    // Follow the canonical route, including the existing HTML alias redirect.
    let target = await serve(canonical, env);
    if (target.status === 308)
      target = await serve(
        new URL(target.headers.get("location")).pathname,
        env,
      );
    assert.equal(target.status, 503);
  }
  for (const path of [
    `/images%2Feditorial%2F${id}`,
    `/images/%2565ditorial/${id}`,
    "/writing/%ZZ",
    "/images/%5ceditorial/test.png",
    "/writing/%00",
  ])
    assert.equal((await serve(path, env)).status, 400);
  assert.equal(reads, 0);
});
