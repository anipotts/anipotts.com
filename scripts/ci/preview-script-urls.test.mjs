import assert from "node:assert/strict";
import test from "node:test";
import { adminPreviewIdentity } from "../dev/admin-preview-identity.mjs";

function request(url, viteRoot = "/checkout/apps/www") {
  let middleware;
  const plugin = adminPreviewIdentity("/checkout/");
  assert.equal(plugin.apply, "serve");
  plugin.configureServer({
    config: { root: viteRoot },
    middlewares: {
      use: (fn) => {
        middleware = fn;
      },
    },
  });
  const headers = {};
  const result = {
    statusCode: 200,
    setHeader: (name, value) => {
      headers[name] = value;
    },
    end: () => {
      result.ended = true;
    },
  };
  let passed = false;
  middleware({ url, method: "GET" }, result, () => {
    passed = true;
  });
  return { result, headers, passed };
}

test("filesystem component scripts redirect to the application's Vite URL", () => {
  for (const query of [
    "astro&type=script&index=0&lang.ts",
    "type=script&astro=&index=0&lang.ts",
  ]) {
    const { result, headers, passed } = request(
      `/checkout/apps/www/src/components/admin-entry/AdminEntry.astro?${query}`,
    );
    assert.equal(result.statusCode, 302);
    assert.equal(result.ended, true);
    assert.equal(
      headers.Location,
      `/src/components/admin-entry/AdminEntry.astro?${query}`,
    );
    assert.equal(headers["Cache-Control"], "no-store");
    assert.equal(passed, false);
  }
});

test("shared page scripts use the filesystem URL in both apps", () => {
  const path = "/checkout/packages/site/src/layouts/Shell.astro";
  const query = "astro&type=script&index=0&lang.ts";
  for (const app of ["/checkout/apps/www", "/checkout/apps/admin"]) {
    const { result, headers, passed } = request(`${path}?${query}`, app);
    assert.equal(result.statusCode, 302);
    assert.equal(headers.Location, `/@fs${path}?${query}`);
    assert.equal(passed, false);
    assert.equal(request(headers.Location, app).passed, true);
  }
});

test("installed Astro router uses Vite's filesystem allow-list", () => {
  const path =
    "/checkout/node_modules/.pnpm/astro@7/node_modules/astro/components/ClientRouter.astro";
  assert.equal(
    request(`${path}?astro&type=script`).headers.Location,
    `/@fs${path}?astro&type=script`,
  );
});

test("ordinary URLs and unrelated disk paths are not rewritten", () => {
  for (const url of [
    "/src/layouts/Shell.astro?astro&type=script",
    "/checkout/packages/site/src/layouts/Shell.astro?astro&type=style",
    "/elsewhere/Private.astro?astro&type=script",
    "/checkout/apps/admin/src/pages/auth.astro?astro&type=script",
    "/checkout/node_modules/.pnpm/other/Private.astro?astro&type=script",
  ]) {
    const { result, headers, passed } = request(url);
    assert.equal(passed, true, url);
    assert.equal(result.ended, undefined, url);
    assert.equal(headers.Location, undefined, url);
  }
});
