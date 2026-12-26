import { defineConfig } from "vitest/config";
import { directIcons } from "../../scripts/admin/icon-imports.mjs";

export default defineConfig({
  // Vite 8 transforms with Oxc; component tests use the automatic JSX runtime.
  oxc: { jsx: { runtime: "automatic" } },
  // Tests opt in per case with vi.stubGlobal, matching a local owner build.
  define: { __LOCAL_OWNER_BUILD__: "false" },
  plugins: [directIcons()],
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./test/support/browser-environment.ts"],
    // Hundreds of DOM suites share a host with the durable review previews.
    // Bound memory/CPU contention while preserving the default timeout limits.
    // A CI runner is not shared, so it uses every core.
    maxWorkers: process.env.CI ? "100%" : 2,
  },
});
