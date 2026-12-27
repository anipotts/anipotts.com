import { SignJWT, importJWK, type JWK, type JWTVerifyGetKey } from "jose";
import { verifyEditorialOwner, type AccessOwner } from "./access-identity";
import {
  checkEditorialMutation,
  privateJson,
  readEditorialJson,
} from "./editorial-security";
import {
  PRIVATE_READER_PATH,
  PRIVATE_READER_OPS_PATH,
  PRIVATE_READER_PANEL_PATH,
  PRIVATE_READER_CAREER_PATH,
  PRIVATE_READER_CAREER_WRITE_PATH,
  PRIVATE_READER_ISSUER,
  PRIVATE_READER_AUDIENCE,
  PRIVATE_READER_SCOPES,
  PRIVATE_READER_OPS_SCOPES,
  PRIVATE_READER_PANEL_SCOPES,
  PRIVATE_READER_CAREER_SCOPES,
  PRIVATE_READER_CAREER_WRITE_SCOPES,
  PRIVATE_READER_MAX_LIFETIME_SECONDS,
  PRIVATE_READER_MAX_BODY_BYTES as MAX_BODY_BYTES,
  PRIVATE_READER_ALGORITHM,
  PRIVATE_READER_TOKEN_TYPE,
} from "./generated/private-reader";

export {
  PRIVATE_READER_PATH,
  PRIVATE_READER_OPS_PATH,
  PRIVATE_READER_PANEL_PATH,
  PRIVATE_READER_ISSUER,
  PRIVATE_READER_AUDIENCE,
  PRIVATE_READER_SCOPES,
  PRIVATE_READER_OPS_SCOPES,
  PRIVATE_READER_PANEL_SCOPES,
  PRIVATE_READER_MAX_LIFETIME_SECONDS,
} from "./generated/private-reader";

/**
 * Short private reader delegation for the tailnet reader on ap-mini.
 *
 * Disabled unless PRIVATE_READER_ENABLED is exactly "true" and a dedicated
 * ES256 private JWK is bound. Device admission is enforced by the tailnet
 * grant, never by request headers, so this reads no device, principal or scope
 * header. It reuses the owner middleware verified, verifying only without one.
 */

/**
 * Each mode has its own path, fixed scope set and switch, so an
 * Observability credential can never read Data, a Data credential never
 * carries ops or panels, and a panel credential reads only the panels other
 * services on mini registered with System. A mode with a `flag` also needs that flag exactly "true", on top
 * of PRIVATE_READER_ENABLED.
 */
export const PRIVATE_READER_MODES = {
  data: { path: PRIVATE_READER_PATH, scope: PRIVATE_READER_SCOPES },
  ops: {
    path: PRIVATE_READER_OPS_PATH,
    scope: PRIVATE_READER_OPS_SCOPES,
    flag: "PRIVATE_READER_OPS_ENABLED",
  },
  career: {
    path: PRIVATE_READER_CAREER_PATH,
    scope: PRIVATE_READER_CAREER_SCOPES,
    flag: "PRIVATE_READER_CAREER_ENABLED",
  },
  /** The only mode that can change anything: one tracker step at a time. */
  careerWrite: {
    path: PRIVATE_READER_CAREER_WRITE_PATH,
    scope: PRIVATE_READER_CAREER_WRITE_SCOPES,
    flag: "PRIVATE_READER_CAREER_WRITE_ENABLED",
  },
  panel: {
    path: PRIVATE_READER_PANEL_PATH,
    scope: PRIVATE_READER_PANEL_SCOPES,
    flag: "PRIVATE_READER_PANELS_ENABLED",
  },
} as const;
export type PrivateReaderMode = keyof typeof PRIVATE_READER_MODES;

export type PrivateReaderConfig = {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_POLICY_AUD?: string;
  PRIVATE_READER_ENABLED?: string;
  PRIVATE_READER_CAREER_ENABLED?: string;
  /** Marking a tracker step done also needs this, exactly "true". Unset in
   * production. */
  PRIVATE_READER_CAREER_WRITE_ENABLED?: string;
  /** Ops issuance also needs this, exactly "true". */
  PRIVATE_READER_OPS_ENABLED?: string;
  /** Panel issuance also needs this, exactly "true". Unset in production. */
  PRIVATE_READER_PANELS_ENABLED?: string;
  PRIVATE_READER_SIGNING_KEY?: string;
};

/** A mode is on only when PRIVATE_READER_ENABLED and the mode's own flag, if
 * it has one, are both exactly "true". */
export function privateReaderModeEnabled(
  config: PrivateReaderConfig,
  mode: PrivateReaderMode,
): boolean {
  const selected = PRIVATE_READER_MODES[mode];
  const flag = "flag" in selected ? selected.flag : undefined;
  return (
    config.PRIVATE_READER_ENABLED === "true" &&
    (flag === undefined || config[flag] === "true")
  );
}

/** Ops mode is on only when both flags are exactly "true". */
export function privateReaderOpsEnabled(config: PrivateReaderConfig): boolean {
  return privateReaderModeEnabled(config, "ops");
}

/** Panel mode is on only when both flags are exactly "true". */
export function privateReaderPanelsEnabled(
  config: PrivateReaderConfig,
): boolean {
  return privateReaderModeEnabled(config, "panel");
}

/**
 * The reader switches a page hands the shared app
 * (components/shell/AdminApp.tsx). The app draws every page but Content in
 * place, Health and Knowledge included, so every page that mounts it passes
 * the same set: a view reached by a client navigation reads what a reload
 * would. Knowledge needs PRIVATE_READER_ENABLED and
 * PRIVATE_READER_KNOWLEDGE_ENABLED both exactly "true".
 */
export function privateShellFlags(
  config: PrivateReaderConfig & { PRIVATE_READER_KNOWLEDGE_ENABLED?: string },
): {
  dataEnabled: boolean;
  panelsEnabled: boolean;
  knowledgeEnabled: boolean;
  careerEnabled: boolean;
  /** The next step can be marked done from here. */
  careerWriteEnabled: boolean;
  /** Ops reads (the overview's alerts, Sources' jobs). */
  enabled: boolean;
} {
  const dataEnabled = config.PRIVATE_READER_ENABLED === "true";
  return {
    dataEnabled,
    panelsEnabled: privateReaderPanelsEnabled(config),
    knowledgeEnabled:
      dataEnabled && config.PRIVATE_READER_KNOWLEDGE_ENABLED === "true",
    careerEnabled: privateReaderModeEnabled(config, "career"),
    careerWriteEnabled:
      privateReaderModeEnabled(config, "career") &&
      privateReaderModeEnabled(config, "careerWrite"),
    enabled: privateReaderOpsEnabled(config),
  };
}

export type PrivateReaderOptions = {
  /** The owner middleware already verified for this request. */
  owner?: AccessOwner;
  /** Test seam for the Access certificate set; production fetches the team certs. */
  resolveAccessKey?: JWTVerifyGetKey;
  now?: () => number;
  origin?: string;
};

export type PrivateReaderCredentialBody = {
  credential: string;
  tokenType: "Bearer";
  audience: string;
  scope: string[];
  issuedAt: number;
  expiresAt: number;
};

function deny(error: string, status: number, headers?: HeadersInit): Response {
  return privateJson({ error }, status, headers);
}

/** The dedicated ES256 private JWK, or null when absent or malformed. */
export async function privateReaderSigningKey(value: string | undefined) {
  if (!value || value.length > 4096) return null;
  try {
    const jwk = JSON.parse(value) as JWK;
    if (
      jwk.kty !== "EC" ||
      jwk.crv !== "P-256" ||
      typeof jwk.d !== "string" ||
      (jwk.alg !== undefined && jwk.alg !== PRIVATE_READER_ALGORITHM)
    )
      return null;
    return await importJWK(jwk, PRIVATE_READER_ALGORITHM);
  } catch {
    // Never echo key parser details.
    return null;
  }
}

export async function privateReaderCredentialApi(
  request: Request,
  config: PrivateReaderConfig,
  options: PrivateReaderOptions = {},
  mode: PrivateReaderMode = "data",
): Promise<Response> {
  const selected = PRIVATE_READER_MODES[mode];
  const url = new URL(request.url);
  if (url.pathname !== selected.path) return deny("not_found", 404);
  if (request.method !== "POST")
    return deny("method_not_allowed", 405, { Allow: "POST" });
  if (url.search) return deny("invalid_request", 400);
  if (!privateReaderModeEnabled(config, mode))
    return deny("reader_unavailable", 503);
  const key = await privateReaderSigningKey(config.PRIVATE_READER_SIGNING_KEY);
  if (!key) return deny("reader_unavailable", 503);

  const owner =
    options.owner ??
    (await verifyEditorialOwner(request, config, options.resolveAccessKey));
  if (!owner) return deny("owner_required", 401);

  const rejection = checkEditorialMutation(
    request,
    options.origin ?? PRIVATE_READER_ISSUER,
  );
  if (rejection === "json_required") return deny("invalid_request", 400);
  if (rejection) return deny(rejection, 403);

  try {
    const body = await readEditorialJson(request, MAX_BODY_BYTES);
    if (body === null || typeof body !== "object" || Array.isArray(body))
      return deny("invalid_request", 400);
  } catch {
    return deny("invalid_request", 400);
  }

  const now = Math.floor((options.now?.() ?? Date.now()) / 1000);
  const expiresAt = Math.min(
    now + PRIVATE_READER_MAX_LIFETIME_SECONDS,
    Math.floor(owner.expiresAt),
  );
  // The delegation never outlives its parent Access session. No grace.
  if (expiresAt <= now) return deny("owner_required", 401);

  const scope: string[] = [...selected.scope];
  const credential = await new SignJWT({
    email: owner.email,
    scope: scope.join(" "),
  })
    .setProtectedHeader({
      alg: PRIVATE_READER_ALGORITHM,
      typ: PRIVATE_READER_TOKEN_TYPE,
    })
    .setIssuer(PRIVATE_READER_ISSUER)
    .setAudience(PRIVATE_READER_AUDIENCE)
    .setSubject(owner.subject)
    .setIssuedAt(now)
    .setNotBefore(now)
    .setExpirationTime(expiresAt)
    .sign(key);

  const payload: PrivateReaderCredentialBody = {
    credential,
    tokenType: "Bearer",
    audience: PRIVATE_READER_AUDIENCE,
    scope,
    issuedAt: now,
    expiresAt,
  };
  return privateJson(payload);
}
