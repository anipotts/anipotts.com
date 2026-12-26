import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

// Compile the actual Astro endpoint module and substitute only its reader.
const ts = createRequire(resolve("apps/www/package.json"))("typescript");
function endpoint(file, imports) {
  const compiled = ts.transpileModule(
    readFileSync(file, "utf8")
      .replaceAll(
        "import.meta.env.PUBLIC_RELEASE_SHA",
        JSON.stringify("test-release"),
      )
      .replaceAll(
        "import.meta.env.PUBLIC_RELEASE_SCHEMA_VERSION",
        JSON.stringify("0043"),
      ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const context = {
    exports: {},
    Response,
    console: { error() {} },
    require(name) {
      if (!(name in imports))
        throw new Error(`unexpected endpoint dependency: ${name}`);
      return imports[name];
    },
  };
  runInNewContext(compiled, context);
  return context.exports;
}
const version = { read: async () => 1 };
const healthRoute = endpoint("apps/www/src/pages/api/health.ts", {
  "@anipotts/site/lib/published-runtime": {
    publicContentContext: () => ({
      get version() {
        return version.read();
      },
    }),
  },
});
for (const [read, expected] of [
  [async () => 0, 200],
  [async () => 7, 200],
  [async () => undefined, 503],
  [
    async () => {
      throw new Error("private database failure");
    },
    503,
  ],
]) {
  version.read = read;
  const result = await healthRoute.GET({ locals: {} });
  assert.equal(result.status, expected);
  const body = await result.json();
  assert.equal(body.ok, expected === 200);
  assert.equal(body.tables_ok, expected === 200);
  assert.equal(body.d1, expected === 200 ? "connected" : "error");
  assert.equal(body.release_sha, "test-release");
  assert.equal(
    JSON.stringify(body).includes("private database failure"),
    false,
  );
}
console.log("public API: health reports the published content store");
