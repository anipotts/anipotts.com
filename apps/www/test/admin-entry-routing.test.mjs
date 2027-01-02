import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const ts = createRequire(import.meta.url)("typescript");

function compile(file, imports, dev = false, devAdmin = "") {
  const source = readFileSync(new URL(file, import.meta.url), "utf8")
    .replaceAll("import.meta.env.DEV", JSON.stringify(dev))
    .replaceAll(
      "import.meta.env.PUBLIC_DEV_ADMIN_URL",
      JSON.stringify(devAdmin),
    )
    .replaceAll("import.meta.env.PUBLIC_RELEASE_SHA", '"test"');
  const context = {
    exports: {},
    URL,
    Response,
    require(name) {
      assert.ok(name in imports, `unexpected dependency: ${name}`);
      return imports[name];
    },
  };
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    context,
  );
  return context.exports;
}

function middleware(dev, devAdmin) {
  const siteConfig = {
    newsletterUrl: "https://news.anipotts.com",
    adminUrl: "https://admin.anipotts.com",
  };
  return compile(
    "../src/middleware.ts",
    {
      "astro:middleware": { defineMiddleware: (handler) => handler },
      "@anipotts/content/public": { siteConfig },
      "@anipotts/site/lib/admin-origin": compile(
        import.meta.resolve("@anipotts/site/lib/admin-origin"),
        { "@anipotts/content/public/site-config": { siteConfig } },
        dev,
        devAdmin,
      ),
      "./lib/content-paths": compile("../src/lib/content-paths.ts", {}),
      "./lib/runtime-contract": { reportRuntimeContract() {} },
      "@anipotts/site/lib/runtime-env": {
        runtimeEnv: (locals) => locals.env,
        executionContext: () => undefined,
      },
      "./lib/security-headers": compile("../src/lib/security-headers.ts", {}),
      "./lib/static-assets": {},
      "@anipotts/site/lib/published-runtime": {
        publicContentContext() {
          assert.fail("the public entry must not read CMS or private data");
        },
      },
    },
    dev,
  ).onRequest;
}

function context(path, { prerendered = false, assetStatus = 404 } = {}) {
  const url = new URL(path, "https://anipotts.com");
  return {
    url,
    request: new Request(url),
    isPrerendered: prerendered,
    locals: {
      env: {
        ASSETS: {
          fetch: async (request) => {
            assert.equal(new URL(request.url).origin, url.origin);
            return new Response("public entry", { status: assetStatus });
          },
        },
      },
    },
    redirect: (location, status) =>
      new Response(null, { status, headers: { location } }),
  };
}

test("the lock's address opens admin itself, with the theme it carries", async () => {
  for (const dev of [false, true]) {
    const origin = dev ? "http://localhost:4311" : "https://admin.anipotts.com";
    for (const [path, target] of [
      ["/admin", "/"],
      ["/admin/", "/"],
      ["/admin?theme=dark", "/?theme=dark"],
      ["/admin/?theme=light", "/?theme=light"],
    ]) {
      const response = await middleware(dev)(context(path), () =>
        assert.fail("the public site has no sign-in page of its own"),
      );
      // Temporary, so a browser never remembers it past a change here.
      assert.equal(response.status, 302, path);
      assert.equal(response.headers.get("location"), `${origin}${target}`);
    }
  }
});

test("legacy deep links retain their protected destination and query", async () => {
  for (const dev of [false, true]) {
    const origin = dev ? "http://localhost:4311" : "https://admin.anipotts.com";
    for (const path of [
      "/content",
      "/auth/logout?theme=light",
      "/observability/status",
    ]) {
      const response = await middleware(dev)(context(`/admin${path}`), () =>
        assert.fail("deep admin links must not render on the public app"),
      );
      assert.equal(response.status, 308);
      assert.equal(response.headers.get("location"), `${origin}${path}`);
    }
  }
});

test("ambiguous entry paths retain the canonical path guard", async () => {
  for (const path of ["/admin%2f", "/admin%252f", "/admin%5c"]) {
    const response = await middleware(true)(context(path), () =>
      assert.fail("ambiguous paths must not render"),
    );
    assert.equal(response.status, 400, path);
  }
});

test("only development uses the configured admin origin for plain and deep links", async () => {
  const preview = "http://localhost:4788";
  for (const dev of [true, false]) {
    const route = middleware(dev, preview + "/");
    const origin = dev ? preview : "https://admin.anipotts.com";
    for (const path of ["/", "/content/pages?theme=dark"]) {
      const response = await route(context(`/admin${path}`), assert.fail);
      assert.equal(response.headers.get("location"), origin + path);
    }
  }
});

test("an invalid preview override leaves the local fallback usable", async () => {
  for (const value of ["not a URL", "file:///test"]) {
    const response = await middleware(true, value)(
      context("/admin"),
      assert.fail,
    );
    assert.equal(response.headers.get("location"), "http://localhost:4311/");
  }
});
