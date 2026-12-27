import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  RUNTIME_CONTRACT,
  RUNTIME_FEATURES,
  RUNTIME_REQUIRED,
  evaluateRuntimeContract,
  type RuntimeName,
} from "./runtime-contract";

const release = "a".repeat(40);
function completeEnv(): Record<string, unknown> {
  return {
    ASSETS: { fetch: async () => new Response(null) },
    ACCESS_TEAM_DOMAIN: "https://owner.cloudflareaccess.com",
    // Synthetic and short so the literal-secret scan keeps working here.
    ACCESS_POLICY_AUD: "synthetic-aud-7c1",
    EDITORIAL: { getByName: () => null },
    EDITORIAL_ENABLED: "true",
    EDITORIAL_PUBLISH_ENABLED: "true",
    CONTENT_DB: { prepare: () => null },
    CONTENT_MEDIA: { get: async () => null, put: async () => null },
    DRAFTS_DB: { prepare: () => null },
    DRAFTS_MEDIA: { get: async () => null, put: async () => null },
    PRIVATE_READER_ENABLED: "true",
    PRIVATE_READER_OPS_ENABLED: "true",
    PRIVATE_READER_CAREER_ENABLED: "true",
    // Synthetic and short, like the audience above.
    PRIVATE_READER_SIGNING_KEY: "synthetic-jwk-4d2",
  };
}

function without(...names: string[]) {
  const env = completeEnv();
  for (const name of names) delete env[name];
  return env;
}

const available = { state: "available", missing: [] };

describe("admin runtime contract evaluation", () => {
  it("reports a complete deployment as ready with every feature available", () => {
    expect(evaluateRuntimeContract(completeEnv(), release)).toEqual({
      ok: true,
      missing: [],
      features: {
        editorial: available,
        editorial_publishing: available,
        private_reader: available,
        private_reader_ops: available,
        private_reader_career: available,
        // Unset in production: switched off, not missing anything.
        private_reader_career_write: { state: "disabled", missing: [] },
        private_reader_panels: { state: "disabled", missing: [] },
        private_reader_knowledge: { state: "disabled", missing: [] },
        private_reader_canary: { state: "disabled", missing: [] },
      },
    });
  });

  it.each(RUNTIME_REQUIRED)("names a missing required %s", (name) => {
    const report = evaluateRuntimeContract(without(name), release);
    expect(report.ok).toBe(false);
    expect(report.missing).toEqual([name]);
    // Required configuration never changes feature reporting.
    expect(report.features).toEqual(
      evaluateRuntimeContract(completeEnv(), release).features,
    );
  });

  it("treats empty text and shapeless bindings as missing", () => {
    const report = evaluateRuntimeContract(
      {
        ...completeEnv(),
        ASSETS: {},
        ACCESS_TEAM_DOMAIN: " ",
        ACCESS_POLICY_AUD: 42,
        EDITORIAL: null,
      },
      release,
    );
    expect(report.missing).toEqual(RUNTIME_REQUIRED);
    expect(report.features.editorial).toEqual({
      state: "unavailable",
      missing: ["EDITORIAL"],
    });
  });

  it.each([null, undefined, "env", 7])(
    "reports every requirement for a non-object env %s",
    (env) => {
      expect(evaluateRuntimeContract(env, release)).toEqual({
        ok: false,
        missing: RUNTIME_REQUIRED,
        features: {
          editorial: { state: "disabled", missing: [] },
          editorial_publishing: { state: "disabled", missing: [] },
          private_reader: { state: "disabled", missing: [] },
          private_reader_ops: { state: "disabled", missing: [] },
          private_reader_career: { state: "disabled", missing: [] },
          private_reader_career_write: { state: "disabled", missing: [] },
          private_reader_panels: { state: "disabled", missing: [] },
          private_reader_knowledge: { state: "disabled", missing: [] },
          private_reader_canary: { state: "disabled", missing: [] },
        },
      });
    },
  );

  // A-34: a flag that is on but backed by nothing reads unavailable, never ok.
  it("reports a reader flag that is on without its signing key as unavailable", () => {
    for (const key of [undefined, "", " "]) {
      const report = evaluateRuntimeContract(
        { ...completeEnv(), PRIVATE_READER_SIGNING_KEY: key },
        release,
      );
      const unsigned = {
        state: "unavailable",
        missing: ["PRIVATE_READER_SIGNING_KEY"],
      };
      expect(report.features.private_reader).toEqual(unsigned);
      expect(report.features.private_reader_ops).toEqual(unsigned);
      // The editor never needed the key.
      expect(report.features.editorial).toEqual(available);
    }
  });

  // A-34: a mode's own flag on while PRIVATE_READER_ENABLED is off issues
  // nothing (privateReaderModeEnabled): a flag backed by nothing, so it
  // reads unavailable and names the flag it lacks, never disabled or ok.
  it("A-34: reads a reader mode's lone flag as unavailable, naming PRIVATE_READER_ENABLED", () => {
    const opsOnly = evaluateRuntimeContract(
      {
        ...completeEnv(),
        PRIVATE_READER_ENABLED: "false",
        PRIVATE_READER_SIGNING_KEY: undefined,
      },
      release,
    );
    expect(opsOnly.features.private_reader).toEqual({
      state: "disabled",
      missing: [],
    });
    expect(opsOnly.features.private_reader_ops).toEqual({
      state: "unavailable",
      missing: ["PRIVATE_READER_ENABLED", "PRIVATE_READER_SIGNING_KEY"],
    });
    const dataOnly = evaluateRuntimeContract(
      { ...completeEnv(), PRIVATE_READER_OPS_ENABLED: "TRUE" },
      release,
    );
    expect(dataOnly.features.private_reader).toEqual(available);
    expect(dataOnly.features.private_reader_ops).toEqual({
      state: "disabled",
      missing: [],
    });
  });

  it("A-34: judges the health, knowledge and canary flags as the ops one", () => {
    const on = {
      ...completeEnv(),
      PRIVATE_READER_PANELS_ENABLED: "true",
      PRIVATE_READER_KNOWLEDGE_ENABLED: "true",
      PRIVATE_READER_CANARY_ENABLED: "true",
      PRIVATE_READER_CANARY_ACCESS_AUD: "synthetic-aud-9f3",
      PRIVATE_READER_CANARY_CLIENT_ID: "synthetic-client-2b8",
    };
    const all = evaluateRuntimeContract(on, release);
    expect(all.features.private_reader_panels).toEqual(available);
    expect(all.features.private_reader_knowledge).toEqual(available);
    expect(all.features.private_reader_canary).toEqual(available);
    // Each alone, without PRIVATE_READER_ENABLED: unavailable.
    const lone = evaluateRuntimeContract(
      { ...on, PRIVATE_READER_ENABLED: undefined },
      release,
    );
    for (const feature of [
      "private_reader_panels",
      "private_reader_knowledge",
      "private_reader_canary",
    ] as const)
      expect(lone.features[feature]).toEqual({
        state: "unavailable",
        missing: ["PRIVATE_READER_ENABLED"],
      });
    // Without the signing key, every one of them is unavailable.
    const unsigned = evaluateRuntimeContract(
      { ...on, PRIVATE_READER_SIGNING_KEY: "" },
      release,
    );
    expect(unsigned.features.private_reader_panels.missing).toEqual([
      "PRIVATE_READER_SIGNING_KEY",
    ]);
    expect(unsigned.features.private_reader_knowledge.missing).toEqual([
      "PRIVATE_READER_SIGNING_KEY",
    ]);
    // The canary answers 503 without its Access audience or client id.
    const noAudience = evaluateRuntimeContract(
      {
        ...on,
        PRIVATE_READER_CANARY_ACCESS_AUD: undefined,
        PRIVATE_READER_CANARY_CLIENT_ID: " ",
      },
      release,
    );
    expect(noAudience.features.private_reader_canary).toEqual({
      state: "unavailable",
      missing: [
        "PRIVATE_READER_CANARY_ACCESS_AUD",
        "PRIVATE_READER_CANARY_CLIENT_ID",
      ],
    });
  });

  it("keeps the app ready when editorial bindings are missing", () => {
    const report = evaluateRuntimeContract(
      without("EDITORIAL", "CONTENT_DB"),
      release,
    );
    expect(report.ok).toBe(true);
    expect(report.features.editorial).toEqual({
      state: "unavailable",
      missing: ["EDITORIAL", "CONTENT_DB"],
    });
    expect(report.features.editorial_publishing).toEqual({
      state: "unavailable",
      missing: ["EDITORIAL", "CONTENT_DB"],
    });
  });

  it("reports switched-off editorial flags as disabled, not unavailable", () => {
    const editorialOff = evaluateRuntimeContract(
      { ...without("EDITORIAL"), EDITORIAL_ENABLED: "false" },
      release,
    );
    expect(editorialOff.features.editorial).toEqual({
      state: "disabled",
      missing: [],
    });
    expect(editorialOff.features.editorial_publishing).toEqual({
      state: "disabled",
      missing: [],
    });
    const publishingOff = evaluateRuntimeContract(
      without("CONTENT_MEDIA"),
      release,
    );
    expect(publishingOff.features.editorial_publishing.state).toBe(
      "unavailable",
    );
    expect(
      evaluateRuntimeContract(
        { ...completeEnv(), EDITORIAL_PUBLISH_ENABLED: "TRUE" },
        release,
      ).features,
    ).toMatchObject({
      editorial: available,
      editorial_publishing: { state: "disabled", missing: [] },
    });
  });

  it("requires a baked release identity for publishing only", () => {
    for (const build of ["dev", "", "A".repeat(40), "a".repeat(39)]) {
      const report = evaluateRuntimeContract(completeEnv(), build);
      expect(report.features.editorial).toEqual(available);
      expect(report.features.editorial_publishing).toEqual({
        state: "unavailable",
        missing: ["PUBLIC_RELEASE_SHA"],
      });
    }
  });

  it("reports a throwing binding as missing instead of throwing", () => {
    const env = completeEnv();
    Object.defineProperty(env, "CONTENT_DB", {
      enumerable: true,
      get() {
        throw new Error("binding exploded with provider detail");
      },
    });
    const report = evaluateRuntimeContract(env, release);
    expect(report.features.editorial).toEqual({
      state: "unavailable",
      missing: ["CONTENT_DB"],
    });
    expect(JSON.stringify(report)).not.toContain("provider detail");
  });

  it("ignores the retired publish mode and never reads repository publisher credentials", () => {
    const env = completeEnv();
    const retiredRead = vi.fn(() => {
      throw new Error("retired configuration must not be read");
    });
    for (const name of [
      "EDITORIAL_PUBLISH_MODE",
      "EDITORIAL_GITHUB_APP_ID",
      "EDITORIAL_GITHUB_INSTALLATION_ID",
      "EDITORIAL_GITHUB_PRIVATE_KEY",
      "EDITORIAL_SIGNING_PRIVATE_KEY",
    ])
      Object.defineProperty(env, name, { get: retiredRead });
    expect(evaluateRuntimeContract(env, release)).toEqual(
      evaluateRuntimeContract(completeEnv(), release),
    );
    expect(retiredRead).not.toHaveBeenCalled();
    for (const mode of ["legacy", "maintenance", "future"])
      expect(
        evaluateRuntimeContract(
          { ...completeEnv(), EDITORIAL_PUBLISH_MODE: mode },
          release,
        ),
      ).toEqual(evaluateRuntimeContract(completeEnv(), release));
  });

  it.each(["EDITORIAL", "CONTENT_DB", "DRAFTS_DB"])(
    "requires %s for save/read and publication",
    (name) => {
      const env = completeEnv();
      delete env[name];
      const report = evaluateRuntimeContract(env, release);
      expect(report.features.editorial).toEqual({
        state: "unavailable",
        missing: [name],
      });
      expect(report.features.editorial_publishing).toEqual({
        state: "unavailable",
        missing: [name],
      });
    },
  );

  it.each([
    undefined,
    {},
    { get: (): null => null },
    { put: (): null => null },
    { get: "get", put: (): null => null },
  ])(
    "requires readable and writable media storage for publishing only (%s)",
    (media) => {
      const report = evaluateRuntimeContract(
        { ...completeEnv(), CONTENT_MEDIA: media },
        release,
      );
      expect(report.features.editorial).toEqual(available);
      expect(report.features.editorial_publishing).toEqual({
        state: "unavailable",
        missing: ["CONTENT_MEDIA"],
      });
    },
  );

  it("rejects a CMS database binding of the wrong shape", () => {
    const report = evaluateRuntimeContract(
      { ...completeEnv(), CONTENT_DB: { prepare: false } },
      release,
    );
    expect(report.features.editorial).toEqual({
      state: "unavailable",
      missing: ["CONTENT_DB"],
    });
  });

  it("keeps save/read available while the publishing kill switch is off", () => {
    const report = evaluateRuntimeContract(
      {
        ...completeEnv(),
        EDITORIAL_PUBLISH_ENABLED: "false",
        CONTENT_MEDIA: undefined,
      },
      "dev",
    );
    expect(report.features.editorial).toEqual(available);
    expect(report.features.editorial_publishing).toEqual({
      state: "disabled",
      missing: [],
    });
    expect(
      evaluateRuntimeContract(
        {
          ...completeEnv(),
          EDITORIAL_PUBLISH_ENABLED: "false",
          CONTENT_DB: undefined,
        },
        release,
      ).features.editorial,
    ).toEqual({ state: "unavailable", missing: ["CONTENT_DB"] });
  });

  it("still honors disabled flags without reading disabled storage", () => {
    const env = { ...completeEnv(), EDITORIAL_ENABLED: "false" };
    const storageRead = vi.fn(() => {
      throw new Error("offline storage");
    });
    Object.defineProperty(env, "CONTENT_DB", { get: storageRead });
    const report = evaluateRuntimeContract(env, release);
    expect(report.features.editorial).toEqual({
      state: "disabled",
      missing: [],
    });
    expect(report.features.editorial_publishing).toEqual({
      state: "disabled",
      missing: [],
    });
    expect(storageRead).not.toHaveBeenCalled();
    expect(
      evaluateRuntimeContract(
        {
          ...completeEnv(),
          EDITORIAL_PUBLISH_ENABLED: "false",
          CONTENT_MEDIA: undefined,
        },
        release,
      ).features.editorial_publishing,
    ).toEqual({ state: "disabled", missing: [] });
  });

  it("never copies configuration values into the report", () => {
    const env = completeEnv();
    const partial = { ...env, ASSETS: undefined, EDITORIAL: undefined };
    for (const input of [env, partial]) {
      const text = JSON.stringify(evaluateRuntimeContract(input, release));
      for (const value of Object.values(env))
        if (typeof value === "string" && value !== "true")
          expect(text).not.toContain(value);
      expect(text).not.toContain(release);
    }
  });
});

describe("admin runtime contract logging", () => {
  beforeEach(() => vi.resetModules());

  async function freshModule() {
    return import("./runtime-contract");
  }

  function sink() {
    return { info: vi.fn(), warn: vi.fn() };
  }

  it("logs one bounded line per isolate and never blocks", async () => {
    const { reportRuntimeContract } = await freshModule();
    const log = sink();
    let reads = 0;
    const env = new Proxy(without("ACCESS_POLICY_AUD"), {
      get(target, key) {
        reads += 1;
        return Reflect.get(target, key);
      },
    });
    expect(reportRuntimeContract(env, "fetch", release, log)).toBeUndefined();
    const readsAfterFirst = reads;
    expect(readsAfterFirst).toBeGreaterThan(0);
    reportRuntimeContract(env, "fetch", release, log);
    reportRuntimeContract(completeEnv(), "durable_object", release, log);
    expect(reads).toBe(readsAfterFirst);
    expect(log.info).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(1);
    const [line] = log.warn.mock.calls[0];
    expect(typeof line).toBe("string");
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({
      event: "runtime_contract",
      app: "admin",
      entry: "fetch",
      release,
      ok: false,
      missing: ["ACCESS_POLICY_AUD"],
      features: {
        editorial: available,
        editorial_publishing: available,
        private_reader: available,
        private_reader_ops: available,
        private_reader_career: available,
        private_reader_career_write: { state: "disabled", missing: [] },
        private_reader_panels: { state: "disabled", missing: [] },
        private_reader_knowledge: { state: "disabled", missing: [] },
        private_reader_canary: { state: "disabled", missing: [] },
      },
    });
    for (const value of Object.values(completeEnv()))
      if (typeof value === "string" && value !== "true")
        expect(line).not.toContain(value);
  });

  it("logs a complete deployment at info level", async () => {
    const { reportRuntimeContract } = await freshModule();
    const log = sink();
    reportRuntimeContract(completeEnv(), "durable_object", release, log);
    expect(log.warn).not.toHaveBeenCalled();
    expect(JSON.parse(log.info.mock.calls[0][0])).toMatchObject({
      entry: "durable_object",
      ok: true,
      missing: [],
    });
  });

  it("warns when only a feature is unavailable", async () => {
    const { reportRuntimeContract } = await freshModule();
    const log = sink();
    reportRuntimeContract(without("CONTENT_DB"), "fetch", release, log);
    expect(log.info).not.toHaveBeenCalled();
    expect(JSON.parse(log.warn.mock.calls[0][0]).ok).toBe(true);
  });

  it("A-13: reports exactly the features admin has", async () => {
    const { reportRuntimeContract } = await freshModule();
    const log = sink();
    reportRuntimeContract(completeEnv(), "fetch", release, log);
    expect(log.warn).not.toHaveBeenCalled();
    const line = JSON.parse(log.info.mock.calls[0][0]);
    expect(Object.keys(line.features)).toEqual([
      "editorial",
      "editorial_publishing",
      "private_reader",
      "private_reader_ops",
      "private_reader_career",
      "private_reader_career_write",
      "private_reader_panels",
      "private_reader_knowledge",
      "private_reader_canary",
    ]);
  });

  it("bounds the release label to a commit identity or dev", async () => {
    const { reportRuntimeContract } = await freshModule();
    const log = sink();
    reportRuntimeContract(completeEnv(), "fetch", "<script>v9</script>", log);
    const line = log.warn.mock.calls[0][0];
    expect(JSON.parse(line).release).toBe("dev");
    expect(line).not.toContain("script");
  });

  it("swallows evaluation and sink failures", async () => {
    const { reportRuntimeContract } = await freshModule();
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("hostile env");
        },
        has() {
          throw new Error("hostile env");
        },
      },
    );
    const broken = {
      info: () => {
        throw new Error("sink offline");
      },
      warn: () => {
        throw new Error("sink offline");
      },
    };
    expect(() =>
      reportRuntimeContract(hostile, "fetch", release, broken),
    ).not.toThrow();
  });
});

// wrangler.toml is the deployed source for every non-secret name. A rename or
// removal there must fail here instead of silently degrading production.
type Declared = {
  assets: string[];
  vars: string[];
  d1: string[];
  r2: string[];
  varValues: Record<string, string>;
  durable_objects: string[];
  secret: string[];
  observability: boolean;
  invocationLogs: boolean;
};

function declaredRuntimeNames(text: string): Declared {
  const declared: Declared = {
    assets: [],
    vars: [],
    d1: [],
    r2: [],
    varValues: {},
    durable_objects: [],
    secret: [],
    observability: false,
    invocationLogs: true,
  };
  let section = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const secretComment = /^# Secrets: (.+)\.$/.exec(line);
    if (secretComment) {
      declared.secret.push(...secretComment[1].split(/,\s*|\s+and\s+/));
      continue;
    }
    // A comment naming one secret in prose, as the reader key's does:
    // "# The reader signing key is the PRIVATE_READER_SIGNING_KEY secret."
    const namedSecret = /^# .*\bthe ([A-Z][A-Z0-9_]+) secret\.$/.exec(line);
    if (namedSecret) {
      declared.secret.push(namedSecret[1]!);
      continue;
    }
    if (!line || line.startsWith("#")) continue;
    const header = /^\[{1,2}([^\]]+)\]{1,2}$/.exec(line);
    if (header) {
      section = header[1];
      continue;
    }
    const pair = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
    if (!pair) continue;
    const [, key, value] = pair;
    const text = /^"([^"]*)"$/.exec(value)?.[1];
    if (section === "assets" && key === "binding" && text)
      declared.assets.push(text);
    if (section === "vars") {
      declared.vars.push(key);
      declared.varValues[key] = text ?? value;
    }
    if (section === "d1_databases" && key === "binding" && text)
      declared.d1.push(text);
    if (section === "r2_buckets" && key === "binding" && text)
      declared.r2.push(text);
    if (section === "durable_objects.bindings" && key === "name" && text)
      declared.durable_objects.push(text);
    if (section === "observability" && key === "enabled")
      declared.observability = value === "true";
    if (section === "observability.logs" && key === "invocation_logs")
      declared.invocationLogs = value !== "false";
  }
  return declared;
}

/** Feature flags left unset in production until their access is approved. */
const UNSET_IN_PRODUCTION: readonly RuntimeName[] = [
  "PRIVATE_READER_CAREER_WRITE_ENABLED",
  "PRIVATE_READER_CANARY_ENABLED",
];

function undeclared(declared: Declared) {
  // Evaluate the same feature flags against declaration-only stubs.
  // Secrets are names in comments here; no actual credential is loaded.
  const env: Record<string, unknown> = { ...declared.varValues };
  for (const name of declared.assets) env[name] = { fetch() {} };
  for (const name of declared.d1) env[name] = { prepare() {} };
  for (const name of declared.r2) env[name] = { get() {}, put() {} };
  for (const name of declared.durable_objects) env[name] = { getByName() {} };
  for (const name of declared.secret) env[name] = "declared";
  const report = evaluateRuntimeContract(env, release);
  const missing = new Set<RuntimeName>([
    ...report.missing,
    ...Object.values(report.features).flatMap((feature) => feature.missing),
    ...Object.values(RUNTIME_FEATURES)
      .flatMap((feature) => feature.flags)
      .filter(
        (name) =>
          !declared.vars.includes(name) && !UNSET_IN_PRODUCTION.includes(name),
      ),
  ]);
  return (Object.keys(RUNTIME_CONTRACT) as RuntimeName[]).filter((name) =>
    missing.has(name),
  );
}

describe("admin wrangler.toml runtime contract drift", () => {
  const wrangler = readFileSync(
    new URL("../../wrangler.toml", import.meta.url),
    "utf8",
  );

  it("declares every contract binding, var and secret under its contract name", () => {
    expect(undeclared(declaredRuntimeNames(wrangler))).toEqual([]);
  });

  it("leaves the canary and tracker write flags unset", () => {
    const declared = declaredRuntimeNames(wrangler);
    for (const name of UNSET_IN_PRODUCTION)
      expect(declared.vars).not.toContain(name);
  });

  it("classifies every deployed binding and var in the contract", () => {
    const declared = declaredRuntimeNames(wrangler);
    const deployed = [
      ...declared.assets,
      ...declared.vars,
      ...declared.d1,
      ...declared.r2,
      ...declared.durable_objects,
      ...declared.secret,
    ];
    expect(deployed.filter((name) => !(name in RUNTIME_CONTRACT))).toEqual([]);
  });

  // A-22 (admin half): the state API has no reader in admin any more.
  it("A-22: deploys no PUBLIC_STATE_API var, which nothing reads", () => {
    const declared = declaredRuntimeNames(wrangler);
    expect(declared.vars).not.toContain("PUBLIC_STATE_API");
    expect("PUBLIC_STATE_API" in RUNTIME_CONTRACT).toBe(false);
  });

  it("retains the contract line without request URL invocation logs", () => {
    const declared = declaredRuntimeNames(wrangler);
    expect(declared.observability).toBe(true);
    expect(declared.invocationLogs).toBe(false);
  });

  it("flags a removed or renamed binding", () => {
    const drafts = wrangler.replace('name = "EDITORIAL"', 'name = "DRAFTS"');
    const vars = wrangler.replace(
      /^ACCESS_TEAM_DOMAIN = .*$/m,
      'ACCESS_DOMAIN = "x"',
    );
    const assets = wrangler.replace('binding = "ASSETS"', 'binding = "FILES"');
    const database = wrangler.replace(
      'binding = "CONTENT_DB"',
      'binding = "CONTENT"',
    );
    expect(database).not.toBe(wrangler);
    expect(drafts).not.toBe(wrangler);
    expect(vars).not.toBe(wrangler);
    expect(assets).not.toBe(wrangler);
    expect(undeclared(declaredRuntimeNames(drafts))).toEqual(["EDITORIAL"]);
    expect(undeclared(declaredRuntimeNames(vars))).toEqual([
      "ACCESS_TEAM_DOMAIN",
    ]);
    expect(undeclared(declaredRuntimeNames(assets))).toEqual(["ASSETS"]);
    expect(undeclared(declaredRuntimeNames(database))).toEqual(["CONTENT_DB"]);
  });

  it("deploys direct publishing with its content bindings", () => {
    const declared = declaredRuntimeNames(wrangler);
    // The retired repository publisher's mode and App identity stay out.
    for (const name of [
      "EDITORIAL_PUBLISH_MODE",
      "EDITORIAL_GITHUB_APP_ID",
      "EDITORIAL_GITHUB_INSTALLATION_ID",
    ])
      expect(declared.vars).not.toContain(name);
    // The reader's signing key is the one secret, declared by name.
    expect(declared.secret).toEqual(["PRIVATE_READER_SIGNING_KEY"]);
    expect(declared.varValues.EDITORIAL_PUBLISH_ENABLED).toBe("true");
    expect(declared.varValues.EDITORIAL_ENABLED).toBe("true");
    expect(declared.d1).toContain("CONTENT_DB");
    expect(declared.r2).toContain("CONTENT_MEDIA");
    expect(declared.d1).toContain("DRAFTS_DB");
    expect(declared.r2).toContain("DRAFTS_MEDIA");
    expect(undeclared(declared)).toEqual([]);
    const env: Record<string, unknown> = { ...declared.varValues };
    for (const name of declared.assets) env[name] = { fetch() {} };
    for (const name of declared.d1) env[name] = { prepare() {} };
    for (const name of declared.r2) env[name] = { get() {}, put() {} };
    for (const name of declared.durable_objects) env[name] = { getByName() {} };
    for (const name of declared.secret) env[name] = "declared";
    const { features } = evaluateRuntimeContract(env, release);
    expect(features.editorial).toEqual(available);
    expect(features.editorial_publishing).toEqual(available);
    expect(features.private_reader).toEqual(available);
    expect(features.private_reader_ops).toEqual(available);
    expect(features.private_reader_knowledge).toEqual(available);
    // Without the media binding direct publishing reports what is missing
    // instead of silently activating.
    const { features: withoutMedia } = evaluateRuntimeContract(
      { ...env, CONTENT_MEDIA: undefined },
      release,
    );
    expect(withoutMedia.editorial_publishing).toEqual({
      state: "unavailable",
      missing: ["CONTENT_MEDIA"],
    });
  });

  it("flags the reader flags deployed on without their signing key", () => {
    const unsigned = wrangler.replace(
      /^# The reader signing key is the PRIVATE_READER_SIGNING_KEY secret\.$/m,
      "",
    );
    expect(unsigned).not.toBe(wrangler);
    expect(undeclared(declaredRuntimeNames(unsigned))).toEqual([
      "PRIVATE_READER_SIGNING_KEY",
    ]);
  });

  it("keeps the publishing-off kill switch complete", () => {
    const off = wrangler.replace(
      /^EDITORIAL_PUBLISH_ENABLED = .*$/m,
      'EDITORIAL_PUBLISH_ENABLED = "false"',
    );
    expect(off).not.toBe(wrangler);
    expect(undeclared(declaredRuntimeNames(off))).toEqual([]);
  });

  // The checks below start from a config without the content resources, so
  // each missing binding is reported on its own.
  const bare = wrangler
    .replace(/^\[\[d1_databases\]\]\nbinding = "CONTENT_DB"\n(?:.+\n)*/m, "")
    .replace(/^\[\[r2_buckets\]\]\nbinding = "CONTENT_MEDIA"\n(?:.+\n)*/m, "");

  it("requires content bindings only when their feature is enabled", () => {
    expect(undeclared(declaredRuntimeNames(bare))).toEqual([
      "CONTENT_DB",
      "CONTENT_MEDIA",
    ]);
    const withDatabase = `${bare}\n[[d1_databases]]\nbinding = "CONTENT_DB"\n`;
    expect(undeclared(declaredRuntimeNames(withDatabase))).toEqual([
      "CONTENT_MEDIA",
    ]);
    const withMedia = `${withDatabase}\n[[r2_buckets]]\nbinding = "CONTENT_MEDIA"\n`;
    expect(undeclared(declaredRuntimeNames(withMedia))).toEqual([]);
    const publishDisabled = withDatabase.replace(
      'EDITORIAL_PUBLISH_ENABLED = "true"',
      'EDITORIAL_PUBLISH_ENABLED = "false"',
    );
    expect(undeclared(declaredRuntimeNames(publishDisabled))).toEqual([]);
  });

  it("enables Wiki with the deployed Data and Ops reader flags", () => {
    const declared = declaredRuntimeNames(wrangler);
    expect(declared.varValues.PRIVATE_READER_KNOWLEDGE_ENABLED).toBe("true");
    expect(declared.varValues.PRIVATE_READER_ENABLED).toBe("true");
    expect(declared.varValues.PRIVATE_READER_OPS_ENABLED).toBe("true");
  });

  it("keeps each feature built from contract names only", () => {
    for (const feature of Object.values(RUNTIME_FEATURES))
      for (const name of [...feature.flags, ...feature.needs])
        expect(name in RUNTIME_CONTRACT).toBe(true);
  });
});

// Golden records: the exact line each environment logs today, from either
// entry. Any change to evaluation or reporting keeps every line byte for byte.
// Each report is the line after its event, app, entry and release fields.
function everyReaderFlag(): Record<string, unknown> {
  return {
    ...completeEnv(),
    PRIVATE_READER_PANELS_ENABLED: "true",
    PRIVATE_READER_KNOWLEDGE_ENABLED: "true",
    PRIVATE_READER_CANARY_ENABLED: "true",
    // Synthetic and short, like the audience above.
    PRIVATE_READER_CANARY_ACCESS_AUD: "synthetic-aud-c3",
    PRIVATE_READER_CANARY_CLIENT_ID: "synthetic-client-c3",
  };
}

function throwingContentDb(): Record<string, unknown> {
  const env = completeEnv();
  Object.defineProperty(env, "CONTENT_DB", {
    enumerable: true,
    get() {
      throw new Error("offline storage");
    },
  });
  return env;
}

function hostileEnv() {
  return new Proxy(
    {},
    {
      get() {
        throw new Error("hostile env");
      },
      has() {
        throw new Error("hostile env");
      },
    },
  );
}

const GOLDEN: [
  name: string,
  env: () => unknown,
  release: string,
  level: "info" | "warn",
  label: string,
  report: string,
][] = [
  [
    "a complete deployment",
    () => completeEnv(),
    release,
    "info",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":true,"missing":[],"features":{"editorial":{"state":"available","missing":[]},"editorial_publishing":{"state":"available","missing":[]},"private_reader":{"state":"available","missing":[]},"private_reader_ops":{"state":"available","missing":[]},"private_reader_career":{"state":"available","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
  [
    "ACCESS_POLICY_AUD missing",
    () => without("ACCESS_POLICY_AUD"),
    release,
    "warn",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":false,"missing":["ACCESS_POLICY_AUD"],"features":{"editorial":{"state":"available","missing":[]},"editorial_publishing":{"state":"available","missing":[]},"private_reader":{"state":"available","missing":[]},"private_reader_ops":{"state":"available","missing":[]},"private_reader_career":{"state":"available","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
  [
    "A-34 as today: reader flags on with a blank signing key",
    () => ({ ...completeEnv(), PRIVATE_READER_SIGNING_KEY: "" }),
    release,
    "warn",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":true,"missing":[],"features":{"editorial":{"state":"available","missing":[]},"editorial_publishing":{"state":"available","missing":[]},"private_reader":{"state":"unavailable","missing":["PRIVATE_READER_SIGNING_KEY"]},"private_reader_ops":{"state":"unavailable","missing":["PRIVATE_READER_SIGNING_KEY"]},"private_reader_career":{"state":"unavailable","missing":["PRIVATE_READER_SIGNING_KEY"]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
  [
    "the ops flag on while PRIVATE_READER_ENABLED is off",
    () => ({ ...completeEnv(), PRIVATE_READER_ENABLED: "false" }),
    release,
    "warn",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":true,"missing":[],"features":{"editorial":{"state":"available","missing":[]},"editorial_publishing":{"state":"available","missing":[]},"private_reader":{"state":"disabled","missing":[]},"private_reader_ops":{"state":"unavailable","missing":["PRIVATE_READER_ENABLED"]},"private_reader_career":{"state":"unavailable","missing":["PRIVATE_READER_ENABLED"]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
  [
    "every reader flag on with the canary configured",
    () => everyReaderFlag(),
    release,
    "info",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":true,"missing":[],"features":{"editorial":{"state":"available","missing":[]},"editorial_publishing":{"state":"available","missing":[]},"private_reader":{"state":"available","missing":[]},"private_reader_ops":{"state":"available","missing":[]},"private_reader_career":{"state":"available","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"available","missing":[]},"private_reader_knowledge":{"state":"available","missing":[]},"private_reader_canary":{"state":"available","missing":[]}}}',
  ],
  [
    "the canary on without its audience and client id",
    () => ({ ...completeEnv(), PRIVATE_READER_CANARY_ENABLED: "true" }),
    release,
    "warn",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":true,"missing":[],"features":{"editorial":{"state":"available","missing":[]},"editorial_publishing":{"state":"available","missing":[]},"private_reader":{"state":"available","missing":[]},"private_reader_ops":{"state":"available","missing":[]},"private_reader_career":{"state":"available","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"unavailable","missing":["PRIVATE_READER_CANARY_ACCESS_AUD","PRIVATE_READER_CANARY_CLIENT_ID"]}}}',
  ],
  [
    "editorial switched off",
    () => ({ ...completeEnv(), EDITORIAL_ENABLED: "false" }),
    release,
    "info",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":true,"missing":[],"features":{"editorial":{"state":"disabled","missing":[]},"editorial_publishing":{"state":"disabled","missing":[]},"private_reader":{"state":"available","missing":[]},"private_reader_ops":{"state":"available","missing":[]},"private_reader_career":{"state":"available","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
  [
    "the publishing kill switch off",
    () => ({ ...completeEnv(), EDITORIAL_PUBLISH_ENABLED: "false" }),
    release,
    "info",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":true,"missing":[],"features":{"editorial":{"state":"available","missing":[]},"editorial_publishing":{"state":"disabled","missing":[]},"private_reader":{"state":"available","missing":[]},"private_reader_ops":{"state":"available","missing":[]},"private_reader_career":{"state":"available","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
  [
    "a dev release",
    () => completeEnv(),
    "dev",
    "warn",
    "dev",
    '{"ok":true,"missing":[],"features":{"editorial":{"state":"available","missing":[]},"editorial_publishing":{"state":"unavailable","missing":["PUBLIC_RELEASE_SHA"]},"private_reader":{"state":"available","missing":[]},"private_reader_ops":{"state":"available","missing":[]},"private_reader_career":{"state":"available","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
  [
    "a release that is not a commit",
    () => completeEnv(),
    "<script>v9</script>",
    "warn",
    "dev",
    '{"ok":true,"missing":[],"features":{"editorial":{"state":"available","missing":[]},"editorial_publishing":{"state":"unavailable","missing":["PUBLIC_RELEASE_SHA"]},"private_reader":{"state":"available","missing":[]},"private_reader_ops":{"state":"available","missing":[]},"private_reader_career":{"state":"available","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
  [
    "a throwing CONTENT_DB getter",
    () => throwingContentDb(),
    release,
    "warn",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":true,"missing":[],"features":{"editorial":{"state":"unavailable","missing":["CONTENT_DB"]},"editorial_publishing":{"state":"unavailable","missing":["CONTENT_DB"]},"private_reader":{"state":"available","missing":[]},"private_reader_ops":{"state":"available","missing":[]},"private_reader_career":{"state":"available","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
  [
    "a null environment",
    () => null,
    release,
    "warn",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":false,"missing":["ASSETS","ACCESS_TEAM_DOMAIN","ACCESS_POLICY_AUD"],"features":{"editorial":{"state":"disabled","missing":[]},"editorial_publishing":{"state":"disabled","missing":[]},"private_reader":{"state":"disabled","missing":[]},"private_reader_ops":{"state":"disabled","missing":[]},"private_reader_career":{"state":"disabled","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
  [
    "a hostile environment proxy",
    () => hostileEnv(),
    release,
    "warn",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    '{"ok":false,"missing":["ASSETS","ACCESS_TEAM_DOMAIN","ACCESS_POLICY_AUD"],"features":{"editorial":{"state":"disabled","missing":[]},"editorial_publishing":{"state":"disabled","missing":[]},"private_reader":{"state":"disabled","missing":[]},"private_reader_ops":{"state":"disabled","missing":[]},"private_reader_career":{"state":"disabled","missing":[]},"private_reader_career_write":{"state":"disabled","missing":[]},"private_reader_panels":{"state":"disabled","missing":[]},"private_reader_knowledge":{"state":"disabled","missing":[]},"private_reader_canary":{"state":"disabled","missing":[]}}}',
  ],
];

describe("admin runtime contract golden records", () => {
  beforeEach(() => vi.resetModules());

  for (const [name, env, release, level, label, report] of GOLDEN)
    for (const entry of ["fetch", "durable_object"] as const)
      it(`${name} from ${entry}`, async () => {
        const { evaluateRuntimeContract, reportRuntimeContract } =
          await import("./runtime-contract");
        const log = { info: vi.fn(), warn: vi.fn() };
        reportRuntimeContract(env(), entry, release, log);
        reportRuntimeContract(env(), entry, release, log);
        expect(log[level === "info" ? "warn" : "info"]).not.toHaveBeenCalled();
        expect(log[level]).toHaveBeenCalledTimes(1);
        expect(log[level].mock.calls[0][0]).toBe(
          `{"event":"runtime_contract","app":"admin","entry":"${entry}","release":"${label}",${report.slice(1)}`,
        );
        expect(JSON.stringify(evaluateRuntimeContract(env(), release))).toBe(
          report,
        );
      });

  function reads(values: Record<string, unknown>) {
    const names: string[] = [];
    evaluateRuntimeContract(
      new Proxy(values, {
        get(target, key) {
          names.push(String(key));
          return Reflect.get(target, key);
        },
      }),
      release,
    );
    return names;
  }

  it("reads each name once, in feature order, with every flag on", () => {
    expect(reads(everyReaderFlag())).toEqual([
      "ASSETS",
      "ACCESS_TEAM_DOMAIN",
      "ACCESS_POLICY_AUD",
      "EDITORIAL_ENABLED",
      "EDITORIAL",
      "CONTENT_DB",
      "DRAFTS_DB",
      "EDITORIAL_PUBLISH_ENABLED",
      "CONTENT_MEDIA",
      "DRAFTS_MEDIA",
      "PRIVATE_READER_ENABLED",
      "PRIVATE_READER_SIGNING_KEY",
      "PRIVATE_READER_OPS_ENABLED",
      "PRIVATE_READER_CAREER_ENABLED",
      "PRIVATE_READER_CAREER_WRITE_ENABLED",
      "PRIVATE_READER_PANELS_ENABLED",
      "PRIVATE_READER_KNOWLEDGE_ENABLED",
      "PRIVATE_READER_CANARY_ENABLED",
      "PRIVATE_READER_CANARY_ACCESS_AUD",
      "PRIVATE_READER_CANARY_CLIENT_ID",
    ]);
  });

  it("never reads a switched-off feature's storage or later flags", () => {
    expect(reads({ ...completeEnv(), EDITORIAL_ENABLED: "false" })).toEqual([
      "ASSETS",
      "ACCESS_TEAM_DOMAIN",
      "ACCESS_POLICY_AUD",
      "EDITORIAL_ENABLED",
      "PRIVATE_READER_ENABLED",
      "PRIVATE_READER_SIGNING_KEY",
      "PRIVATE_READER_OPS_ENABLED",
      "PRIVATE_READER_CAREER_ENABLED",
      "PRIVATE_READER_CAREER_WRITE_ENABLED",
      "PRIVATE_READER_PANELS_ENABLED",
      "PRIVATE_READER_KNOWLEDGE_ENABLED",
      "PRIVATE_READER_CANARY_ENABLED",
    ]);
  });
});
