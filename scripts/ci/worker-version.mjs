import { healthRequestInit } from "./release-smoke.mjs";

// Values land in $GITHUB_OUTPUT, so anything outside a plain token (a newline
// could forge another output) reads as unknown.
const reported = (value) =>
  typeof value === "string" && /^[\w.-]{1,64}$/.test(value) ? value : "unknown";

/** The live release's identity before a deploy. A rollback smoke expects the
 *  restored release to report this exact sha and schema version again. */
export async function previousRelease(baseUrl, target, options = {}) {
  if (!["www", "admin"].includes(target))
    throw new Error("unsupported health target");
  const response = await (options.fetchImpl ?? fetch)(
    `${baseUrl}/api/health`,
    healthRequestInit(target, options.env),
  );
  if (response.status !== 200)
    throw new Error(`previous release health returned HTTP ${response.status}`);
  const health = await response.json();
  return {
    sha: reported(health.release_sha),
    schema: reported(health.schema_version),
  };
}

export function activeVersion(status) {
  const active = status?.versions?.find(
    (version) => version.percentage === 100,
  );
  if (!active?.version_id) {
    throw new Error("a single active Worker version could not be identified");
  }
  return active.version_id;
}
