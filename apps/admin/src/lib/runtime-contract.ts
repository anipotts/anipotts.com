/// <reference types="astro/client" />
import {
  evaluateRuntimeContract as evaluate,
  read,
  satisfied,
} from "@anipotts/runtime-contract";
import { GIT_SHA } from "./patterns";

/** Closed admin runtime configuration contract.
 *
 * Evaluation reports names and bounded states only. Binding objects and
 * variable values never leave this module. Reporting never blocks a request:
 * Cloudflare Access answers every unauthenticated probe at the edge, so no
 * release smoke reaches the Worker and a startup rejection would ship green
 * and lock the owner out. Each surface keeps its own fail-closed checks.
 *
 * The shared evaluator in @anipotts/runtime-contract runs the checks. Admin
 * keeps its flag, getPut and build identity checks and the disabled state.
 */

type Source =
  "assets" | "vars" | "d1" | "r2" | "durable_objects" | "secret" | "build";
type Check =
  "fetch" | "prepare" | "getByName" | "getPut" | "text" | "flag" | "sha";

/** Names match deployment configuration when their feature is enabled.
 * This checks binding shape and build identity, not schema or reader readiness.
 */
export const RUNTIME_CONTRACT = {
  ASSETS: { source: "assets", check: "fetch" },
  ACCESS_TEAM_DOMAIN: { source: "vars", check: "text" },
  ACCESS_POLICY_AUD: { source: "vars", check: "text" },
  CONTENT_DB: { source: "d1", check: "prepare" },
  CONTENT_MEDIA: { source: "r2", check: "getPut" },
  /** Private drafts and images. Only this Worker binds them. */
  DRAFTS_DB: { source: "d1", check: "prepare" },
  DRAFTS_MEDIA: { source: "r2", check: "getPut" },
  EDITORIAL: { source: "durable_objects", check: "getByName" },
  EDITORIAL_ENABLED: { source: "vars", check: "flag" },
  EDITORIAL_PUBLISH_ENABLED: { source: "vars", check: "flag" },
  PRIVATE_READER_ENABLED: { source: "vars", check: "flag" },
  PRIVATE_READER_CAREER_ENABLED: { source: "vars", check: "flag" },
  /** Marking a tracker step done. Unset in production until System serves it. */
  PRIVATE_READER_CAREER_WRITE_ENABLED: { source: "vars", check: "flag" },
  PRIVATE_READER_OPS_ENABLED: { source: "vars", check: "flag" },
  /** Service panels' panel:read issuance and reads. */
  PRIVATE_READER_PANELS_ENABLED: { source: "vars", check: "flag" },
  /** Data Knowledge's entity reads. Unset in production until System serves
   * the entity routes. */
  PRIVATE_READER_KNOWLEDGE_ENABLED: { source: "vars", check: "flag" },
  PRIVATE_READER_SIGNING_KEY: { source: "secret", check: "text" },
  PRIVATE_READER_CANARY_ENABLED: { source: "vars", check: "flag" },
  PRIVATE_READER_CANARY_ACCESS_AUD: { source: "vars", check: "text" },
  PRIVATE_READER_CANARY_CLIENT_ID: { source: "vars", check: "text" },
  PUBLIC_RELEASE_SHA: { source: "build", check: "sha" },
} as const satisfies Record<string, { source: Source; check: Check }>;

export type RuntimeName = keyof typeof RUNTIME_CONTRACT;

export const RUNTIME_REQUIRED = [
  "ASSETS",
  "ACCESS_TEAM_DOMAIN",
  "ACCESS_POLICY_AUD",
] as const satisfies readonly RuntimeName[];

/** Mirrors productionEditor. Flags switch a feature off; needs make an
 * enabled feature unavailable when absent. EDITORIAL_PUBLISH_ENABLED is the
 * publishing kill switch. The private reader's issuance routes sign with
 * PRIVATE_READER_SIGNING_KEY, so a reader flag that is on without the key
 * reports its feature unavailable instead of ok (A-34). Every reader mode
 * but the Data credential also `requires` PRIVATE_READER_ENABLED
 * (privateReaderModeEnabled): its own flag on while that one is off is a
 * flag backed by nothing, so it reads unavailable, naming the missing flag,
 * never disabled. The canary also needs its Access audience and client id,
 * without which it answers 503.
 */
export const RUNTIME_FEATURES = {
  editorial: {
    flags: ["EDITORIAL_ENABLED"],
    needs: ["EDITORIAL", "CONTENT_DB", "DRAFTS_DB"],
  },
  editorial_publishing: {
    flags: ["EDITORIAL_ENABLED", "EDITORIAL_PUBLISH_ENABLED"],
    needs: [
      "EDITORIAL",
      "CONTENT_DB",
      "CONTENT_MEDIA",
      "DRAFTS_DB",
      "DRAFTS_MEDIA",
      "PUBLIC_RELEASE_SHA",
    ],
  },
  private_reader: {
    flags: ["PRIVATE_READER_ENABLED"],
    needs: ["PRIVATE_READER_SIGNING_KEY"],
  },
  private_reader_ops: {
    flags: ["PRIVATE_READER_OPS_ENABLED"],
    requires: ["PRIVATE_READER_ENABLED"],
    needs: ["PRIVATE_READER_SIGNING_KEY"],
  },
  private_reader_career: {
    flags: ["PRIVATE_READER_CAREER_ENABLED"],
    requires: ["PRIVATE_READER_ENABLED"],
    needs: ["PRIVATE_READER_SIGNING_KEY"],
  },
  private_reader_career_write: {
    flags: ["PRIVATE_READER_CAREER_WRITE_ENABLED"],
    requires: ["PRIVATE_READER_ENABLED", "PRIVATE_READER_CAREER_ENABLED"],
    needs: ["PRIVATE_READER_SIGNING_KEY"],
  },
  private_reader_panels: {
    flags: ["PRIVATE_READER_PANELS_ENABLED"],
    requires: ["PRIVATE_READER_ENABLED"],
    needs: ["PRIVATE_READER_SIGNING_KEY"],
  },
  private_reader_knowledge: {
    flags: ["PRIVATE_READER_KNOWLEDGE_ENABLED"],
    requires: ["PRIVATE_READER_ENABLED"],
    needs: ["PRIVATE_READER_SIGNING_KEY"],
  },
  private_reader_canary: {
    flags: ["PRIVATE_READER_CANARY_ENABLED"],
    requires: ["PRIVATE_READER_ENABLED"],
    needs: [
      "PRIVATE_READER_SIGNING_KEY",
      "PRIVATE_READER_CANARY_ACCESS_AUD",
      "PRIVATE_READER_CANARY_CLIENT_ID",
    ],
  },
} as const satisfies Record<
  string,
  {
    flags: readonly RuntimeName[];
    /** Flags that must be on too; off, the feature is unavailable. */
    requires?: readonly RuntimeName[];
    needs: readonly RuntimeName[];
  }
>;

type RuntimeFeature = keyof typeof RUNTIME_FEATURES;
type RuntimeFeatureSpec = {
  flags: readonly RuntimeName[];
  requires?: readonly RuntimeName[];
  needs: readonly RuntimeName[];
};
type RuntimeFeatureState = "available" | "disabled" | "unavailable";
type RuntimeContractReport = {
  ok: boolean;
  missing: RuntimeName[];
  features: Record<
    RuntimeFeature,
    { state: RuntimeFeatureState; missing: RuntimeName[] }
  >;
};
type RuntimeEntry = "fetch" | "durable_object";
type RuntimeLogSink = Pick<Console, "info" | "warn">;

function adminSatisfied(env: unknown, name: RuntimeName, release: string) {
  const { check } = RUNTIME_CONTRACT[name];
  if (check === "sha") return GIT_SHA.test(release);
  if (check === "getPut") {
    const value = read(env, name);
    return (
      typeof read(value, "get") === "function" &&
      typeof read(value, "put") === "function"
    );
  }
  if (check === "flag") return read(env, name) === "true";
  return satisfied(RUNTIME_CONTRACT, env, name);
}

/** Pure: reads each contract name at most once and never throws. Each
 * feature's flags are read when the evaluator reaches that feature, so a
 * switched-off feature never reads its storage and reports disabled.
 */
export function evaluateRuntimeContract(
  env: unknown,
  release: string,
): RuntimeContractReport {
  const results = new Map<RuntimeName, boolean>();
  const has = (name: RuntimeName) => {
    let result = results.get(name);
    if (result === undefined) {
      result = adminSatisfied(env, name, release);
      results.set(name, result);
    }
    return result;
  };
  const disabled: RuntimeFeature[] = [];
  const features = {} as Record<RuntimeFeature, readonly RuntimeName[]>;
  for (const [feature, spec] of Object.entries(RUNTIME_FEATURES) as [
    RuntimeFeature,
    RuntimeFeatureSpec,
  ][])
    Object.defineProperty(features, feature, {
      enumerable: true,
      get() {
        if (spec.flags.every(has))
          return [...(spec.requires ?? []), ...spec.needs];
        disabled.push(feature);
        return [];
      },
    });
  const report: RuntimeContractReport = evaluate<RuntimeName, RuntimeFeature>(
    env,
    {
      contract: RUNTIME_CONTRACT,
      required: RUNTIME_REQUIRED,
      features,
      satisfied: (_env, name) => has(name),
    },
  );
  for (const feature of disabled) report.features[feature].state = "disabled";
  return report;
}

let reported = false;

/** Log one structured line per isolate from whichever entry runs first. */
export function reportRuntimeContract(
  env: unknown,
  entry: RuntimeEntry,
  release: string = import.meta.env.PUBLIC_RELEASE_SHA || "dev",
  sink: RuntimeLogSink = console,
): void {
  if (reported) return;
  reported = true;
  try {
    const report = evaluateRuntimeContract(env, release);
    const degraded =
      !report.ok ||
      Object.values(report.features).some(
        (feature) => feature.state === "unavailable",
      );
    const line = JSON.stringify({
      event: "runtime_contract",
      app: "admin",
      entry,
      release: GIT_SHA.test(release) ? release : "dev",
      ...report,
    });
    if (degraded) sink.warn(line);
    else sink.info(line);
  } catch {
    // Reporting is diagnostic only and must never affect request handling.
  }
}
