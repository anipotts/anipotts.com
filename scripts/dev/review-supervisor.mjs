// Local review process owner. Never writes to production.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { ownsProcess, readJson } from "./review-state.mjs";
const root = resolve(import.meta.dirname, "../..");
const watcher = join(root, "scripts/dev/sync-published-preview.mjs");
const recordPath = join(root, ".local/review/watcher.json");
let stopping = false;
function live(record) {
  return ownsProcess(record, root, watcher);
}

function ensure() {
  if (stopping || live(readJson(recordPath))) return;
  const child = spawn(process.execPath, [watcher, "--watch"], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  writeFileSync(
    recordPath,
    JSON.stringify({
      pid: child.pid,
      checkout: root,
      command: watcher,
      startedAt: new Date().toISOString(),
    }),
    { mode: 0o600 },
  );
  child.on("error", () => console.error("publication watcher startup failed"));
}
const timer = setInterval(ensure, 5000);
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    stopping = true;
    clearInterval(timer);
    const record = readJson(recordPath);
    if (live(record)) process.kill(record.pid, "SIGTERM");
    process.exit(0);
  });
ensure();
