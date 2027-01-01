import { useMemo } from "react";
import {
  DATA_READ_DEFAULTS,
  readPersonalContext,
  type DataRead,
  type DataTransport,
} from "../data/personal-context";
import {
  PersonalContextHttpError,
  readPersonalContextResponse,
} from "../data/personal-context-http";
import { dataSource, ENTITY_ID } from "./data-routes";
import { discardBody } from "./response-body";
import { fetchReader } from "./reader-reach";
import { coveredReader, NO_TEXT } from "./covered-reader";
import { useHidePrivate } from "./hide-private";
import { readOnce } from "./slow-reads";
import { PRIVATE_READER_AUDIENCE } from "./generated/private-reader";
import { OPS_EVENTS_PATH } from "./generated/ops";
import type { DataReader } from "./data-read-session";
import {
  usePrivateReaderState,
  type PrivateReaderSession,
  type PrivateReaderState,
} from "./private-reader-client";

/**
 * Browser reads from the private reader on ap-mini (System PR #128 verifier).
 *
 * Each request carries exactly one `Authorization: Bearer <jws>` header. The
 * browser supplies `Origin: https://admin.anipotts.com`; this module never sets
 * device, principal or scope headers. Responses are held in memory only:
 * `cache: "no-store"` on every request, and nothing is written to Web Storage,
 * IndexedDB, Cache Storage or a service worker. The origin is the
 * credential's audience in the pinned System contract
 * (lib/generated/private-reader.ts).
 */
export const PRIVATE_READER_ORIGIN = PRIVATE_READER_AUDIENCE;

/**
 * Proposed relative GET routes from the System consolidation handoff
 * (2026-09-20, "proposed relative browser HTTP mapping"). They are not live
 * listeners until System activates the reader.
 */
export const PRIVATE_READER_ROUTES = {
  status: "/v1/data/status",
  sources: "/v1/data/sources",
  search: "/v1/data/search",
  record: "/v1/data/records/",
  conversations: "/v1/data/conversations",
  activity: "/v1/observability/activity",
  /** Another service's panel, by name, under the panel:read credential
   * (lib/private-reader-panel.ts). */
  panel: "/v1/panels/",
  /** The life wiki's entities (lib/private-reader-knowledge.ts): System's
   * target contract, not served yet. */
  entities: "/v1/data/entities",
  entity: "/v1/data/entities/",
  /** The encyclopedia's index, articles and search
   * (lib/private-reader-wiki.ts). */
  wiki: "/v1/data/wiki",
  wikiPage: "/v1/data/wiki/pages/",
  wikiSearch: "/v1/data/wiki/search",
  /** System's ops_v1 snapshot and events feed (lib/ops-reader.ts), under
   * their own ops:read credential. Raw mode only: their bodies have their
   * own caps, and the snapshot answers 304. */
  career: "/v1/career",
  opsProjects: "/v1/ops/projects",
  opsSnapshot: "/v1/ops/snapshot",
  opsEvents: OPS_EVENTS_PATH,
} as const;

/** The messages around one message, under its record's own path. */
const CONVERSATION = "/conversation";
const CONVERSATION_ROUTE = `${PRIVATE_READER_ROUTES.record}*${CONVERSATION}`;

/** Verifier outcomes, by HTTP status. `expired` is local: no live bearer. */
export type PrivateReaderFailure =
  | "malformed"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "method_not_allowed"
  | "unavailable"
  | "expired";

const failureByStatus: Record<number, PrivateReaderFailure> = {
  400: "malformed",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  405: "method_not_allowed",
  503: "unavailable",
};

/**
 * Extends the existing transport error so `readPersonalContext` keeps its
 * mapping: 400 invalid, 401/403 denied, 404 not_found on get, else unavailable.
 */
export class PrivateReaderError extends PersonalContextHttpError {
  readonly failure: PrivateReaderFailure;
  constructor(status: number, failure?: PrivateReaderFailure) {
    super(status);
    this.name = "PrivateReaderError";
    this.failure = failure ?? failureByStatus[status] ?? "unavailable";
  }
}

/** Contract bounds confirmed by System for the v1 reader. */
export const PRIVATE_READER_BOUNDS = {
  queryMax: 2048,
  kind: /^[A-Za-z0-9_.-]{1,80}$/,
  recordId: /^rec-[0-9a-f]{32}$/,
  entityId: ENTITY_ID,
  wikiSlug: /^(?!ent-)(?=.{1,100}$)[a-z0-9]+(?:-[a-z0-9]+)*$/,
  wikiQueryMax: 200,
  dataLimit: { min: 1, max: 200 },
  conversationLimit: { min: 1, max: 100 },
  panelName: /^[a-z][a-z0-9-]{0,31}$/,
  activityLimit: { min: 1, max: 500 },
  offsetMax: 10_000_000,
  bodyOffsetMax: 16 * 1024 * 1024,
  bodyLimit: { min: 1, max: 64_000 },
} as const;
const DATA_LIMIT = DATA_READ_DEFAULTS.limit;
/** Sources groups by connector, so it reads the whole catalog: the
 * reader's largest page. */
const SOURCES_LIMIT = PRIVATE_READER_BOUNDS.dataLimit.max;
const ACTIVITY_LIMIT = 100;
const BODY_LIMIT = 32_000;

/**
 * How a read takes its answer. `json`: the reply is parsed here, within
 * 1 MiB of application/json, and a 304 is a failure. `raw`: the 200 or 304
 * Response goes back to the caller, which applies its own caps and checks
 * (the ops_v1 reads, lib/ops-reader.ts).
 */
export type ReaderMode = "json" | "raw";

/** Unknown query params are a 400 upstream, so each route sends only these.
 * Each route belongs to one mode, so a Data, panel or knowledge read can
 * never reach an ops route, and an ops read never reaches a Data one. */
const ALLOWED_PARAMS: Record<ReaderMode, Record<string, readonly string[]>> = {
  json: {
    [PRIVATE_READER_ROUTES.status]: [],
    [PRIVATE_READER_ROUTES.sources]: ["limit", "offset"],
    [PRIVATE_READER_ROUTES.search]: [
      "q",
      "limit",
      "offset",
      "kind",
      "source",
      "covered",
    ],
    [PRIVATE_READER_ROUTES.record]: ["body_offset", "body_limit", "covered"],
    [CONVERSATION_ROUTE]: [],
    [PRIVATE_READER_ROUTES.conversations]: ["limit", "offset", "covered"],
    [PRIVATE_READER_ROUTES.activity]: ["after", "limit"],
    [PRIVATE_READER_ROUTES.panel]: ["covered"],
    [PRIVATE_READER_ROUTES.entities]: ["q", "kind", "limit", "offset"],
    [PRIVATE_READER_ROUTES.entity]: [],
    [PRIVATE_READER_ROUTES.wiki]: [],
    [PRIVATE_READER_ROUTES.wikiPage]: [],
    [PRIVATE_READER_ROUTES.wikiSearch]: ["q"],
  },
  raw: {
    [PRIVATE_READER_ROUTES.career]: [],
    [PRIVATE_READER_ROUTES.opsProjects]: [],
    [PRIVATE_READER_ROUTES.opsSnapshot]: [],
    [PRIVATE_READER_ROUTES.opsEvents]: ["after", "limit", "wait"],
  },
};
const REQUIRED_PARAMS: Record<string, readonly string[]> = {
  [PRIVATE_READER_ROUTES.sources]: ["limit", "offset"],
  [PRIVATE_READER_ROUTES.search]: ["q", "limit", "offset"],
  [PRIVATE_READER_ROUTES.record]: ["body_offset", "body_limit"],
  [PRIVATE_READER_ROUTES.conversations]: ["limit", "offset"],
  [PRIVATE_READER_ROUTES.activity]: ["after", "limit"],
  [PRIVATE_READER_ROUTES.entities]: ["limit", "offset"],
  [PRIVATE_READER_ROUTES.wikiSearch]: ["q"],
  [PRIVATE_READER_ROUTES.opsEvents]: ["after", "limit"],
};

function bounded(value: number | undefined, max: number, min = 0): string {
  const result = value ?? min;
  if (!Number.isSafeInteger(result) || result < min || result > max)
    throw new Error("Out of bounds");
  return String(result);
}

/**
 * Maps a read to its v1 route, validating every argument before anything is
 * sent. Search always carries `q`, which may be empty (recent records).
 * Timeline and preview are not served by this reader. A covered read asks for
 * a record's shape without its words.
 */
export function privateReaderPath(request: DataRead, covered = false): string {
  const b = PRIVATE_READER_BOUNDS;
  const params = new URLSearchParams();
  let path: string;
  switch (request.method) {
    case "status":
      path = PRIVATE_READER_ROUTES.status;
      break;
    case "sources":
      path = PRIVATE_READER_ROUTES.sources;
      params.set(
        "limit",
        bounded(SOURCES_LIMIT, b.dataLimit.max, b.dataLimit.min),
      );
      params.set("offset", bounded(request.offset, b.offsetMax));
      break;
    case "search":
      if (typeof request.q !== "string" || request.q.length > b.queryMax)
        throw new Error("Invalid query");
      if (request.kind !== undefined && !b.kind.test(request.kind))
        throw new Error("Invalid kind");
      if (request.source !== undefined && !dataSource(request.source))
        throw new Error("Invalid source");
      path = PRIVATE_READER_ROUTES.search;
      params.set("q", request.q);
      params.set(
        "limit",
        bounded(request.limit ?? DATA_LIMIT, b.dataLimit.max, b.dataLimit.min),
      );
      params.set("offset", bounded(request.offset, b.offsetMax));
      if (request.kind !== undefined) params.set("kind", request.kind);
      if (request.source !== undefined) params.set("source", request.source);
      break;
    case "get":
      if (typeof request.id !== "string" || !b.recordId.test(request.id))
        throw new Error("Invalid record ID");
      path = `${PRIVATE_READER_ROUTES.record}${request.id}`;
      params.set("body_offset", bounded(request.body_offset, b.bodyOffsetMax));
      params.set(
        "body_limit",
        bounded(BODY_LIMIT, b.bodyLimit.max, b.bodyLimit.min),
      );
      break;
    case "conversation":
      if (typeof request.id !== "string" || !b.recordId.test(request.id))
        throw new Error("Invalid record ID");
      path = `${PRIVATE_READER_ROUTES.record}${request.id}${CONVERSATION}`;
      break;
    case "conversations":
      path = PRIVATE_READER_ROUTES.conversations;
      params.set(
        "limit",
        bounded(
          request.limit ?? DATA_LIMIT,
          b.conversationLimit.max,
          b.conversationLimit.min,
        ),
      );
      params.set("offset", bounded(request.offset, b.offsetMax));
      break;
    case "activity":
      path = PRIVATE_READER_ROUTES.activity;
      params.set("after", bounded(request.after, b.offsetMax));
      params.set(
        "limit",
        bounded(ACTIVITY_LIMIT, b.activityLimit.max, b.activityLimit.min),
      );
      break;
    default:
      throw new Error("The private reader does not serve this read");
  }
  if (covered && ["search", "get", "conversations"].includes(request.method))
    params.set("covered", "1");
  return params.size ? `${path}?${params}` : path;
}

/** Second gate at the fetch boundary: route, record ID and exact param set,
 * for a route of the read's own mode. */
function readerUrl(path: string, mode: ReaderMode): string {
  if (
    typeof path !== "string" ||
    !path.startsWith("/") ||
    path.startsWith("//")
  )
    throw new PrivateReaderError(400, "malformed");
  const url = new URL(path, PRIVATE_READER_ORIGIN);
  if (url.origin !== PRIVATE_READER_ORIGIN || url.hash)
    throw new PrivateReaderError(400, "malformed");
  const { record, entity, wikiPage, panel } = PRIVATE_READER_ROUTES;
  let route = url.pathname;
  if (route.startsWith(record)) {
    const around = route.endsWith(CONVERSATION);
    const id = route.slice(
      record.length,
      around ? -CONVERSATION.length : undefined,
    );
    if (!PRIVATE_READER_BOUNDS.recordId.test(id))
      throw new PrivateReaderError(400, "malformed");
    route = around ? CONVERSATION_ROUTE : record;
  } else if (route.startsWith(entity)) {
    if (!PRIVATE_READER_BOUNDS.entityId.test(route.slice(entity.length)))
      throw new PrivateReaderError(400, "malformed");
    route = entity;
  } else if (route.startsWith(wikiPage)) {
    if (!PRIVATE_READER_BOUNDS.wikiSlug.test(route.slice(wikiPage.length)))
      throw new PrivateReaderError(400, "malformed");
    route = wikiPage;
  } else if (route.startsWith(PRIVATE_READER_ROUTES.opsProjects + "/")) {
    if (
      !/^\/v1\/ops\/projects\/[a-z0-9][a-z0-9.-]{0,79}\/decision$/.test(route)
    )
      throw new PrivateReaderError(400, "malformed");
    route = PRIVATE_READER_ROUTES.opsProjects;
  } else if (route.startsWith(panel)) {
    if (!PRIVATE_READER_BOUNDS.panelName.test(route.slice(panel.length)))
      throw new PrivateReaderError(400, "malformed");
    route = panel;
  }
  const allowed = ALLOWED_PARAMS[mode][route];
  if (!allowed) throw new PrivateReaderError(400, "malformed");
  const keys = [...url.searchParams.keys()];
  if (
    keys.some((key) => !allowed.includes(key)) ||
    new Set(keys).size !== keys.length ||
    (url.searchParams.has("source") &&
      !dataSource(url.searchParams.get("source"))) ||
    (url.searchParams.get("covered") ?? "1") !== "1" ||
    (REQUIRED_PARAMS[route] ?? []).some((key) => !url.searchParams.has(key))
  )
    throw new PrivateReaderError(400, "malformed");
  return url.href;
}

/** Exactly the request the verifier accepts. Exported for header-shape tests. */
export function privateReaderInit(
  bearer: string,
  signal?: AbortSignal,
): RequestInit {
  return {
    method: "GET",
    mode: "cors",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: { Authorization: `Bearer ${bearer}` },
    ...(signal ? { signal } : {}),
  };
}

export type ReaderFetchOptions = {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Runs before every send, the renewed one included, and throws to stop
   * it: a mode's exact-scope check (exactScope, for panels and ops). */
  beforeSend?: () => void;
  /** Runs a 401's renewal, so the caller can hold its reader deadline while
   * admin issues the new credential (A-26). */
  renewing?: DeadlineHold;
};

export type ReaderGetOptions = ReaderFetchOptions & {
  /** Sent after Authorization, such as an ops snapshot's If-None-Match. */
  headers?: Record<string, string>;
};

/** Runs admin's own work (a credential renewal) outside a read's reader
 * deadline, under a deadline of its own. */
export type DeadlineHold = <T>(work: () => Promise<T>) => Promise<T>;

/** What a read needs of a private reader session. */
export type BearerSource = Pick<
  PrivateReaderSession,
  "bearer" | "renew" | "deny" | "getState"
> &
  Partial<Pick<PrivateReaderSession, "subscribe">>;

/**
 * A beforeSend for a mode with its own credential (health, ops): a ready
 * credential whose scope is not exactly `[scope]` is cleared as denied and
 * refused, so no other scope ever leaves.
 */
export function exactScope(session: BearerSource, scope: string): () => void {
  return () => {
    const state = session.getState();
    if (
      state.status === "ready" &&
      !(
        state.credential.scope.length === 1 &&
        state.credential.scope[0] === scope
      )
    ) {
      session.deny();
      throw new PrivateReaderError(403, "forbidden");
    }
  };
}

/**
 * One private GET, for every reader mode. A 401 renews the credential once
 * and retries; a second 401 (or a failed renewal) clears the session. A
 * logout while the request is in flight discards the reply. A request that
 * gets no reply throws ReaderNoReplyError (lib/reader-reach.ts), naming the
 * hop. `json` returns the parsed body; `raw` returns the 200 or 304 Response
 * for the caller to bound and re-check (see ReaderMode).
 */
export function readerGet(
  session: BearerSource,
  path: string,
  mode: "json",
  options?: ReaderGetOptions,
): Promise<unknown>;
export function readerGet(
  session: BearerSource,
  path: string,
  mode: "raw",
  options?: ReaderGetOptions,
): Promise<Response>;
export async function readerGet(
  session: BearerSource,
  path: string,
  mode: ReaderMode,
  options: ReaderGetOptions = {},
): Promise<unknown> {
  const url = readerUrl(path, mode);
  const fetcher = options.fetch ?? ((...args) => globalThis.fetch(...args));
  let renewed = false;
  for (;;) {
    options.beforeSend?.();
    const bearer = session.bearer();
    if (!bearer) throw new PrivateReaderError(401, "expired");
    const init = privateReaderInit(bearer, options.signal);
    if (options.headers)
      init.headers = {
        ...(init.headers as Record<string, string>),
        ...options.headers,
      };
    const response = await fetchReader(fetcher, url, init);
    if (session.getState().status !== "ready") {
      discardBody(response);
      throw new PrivateReaderError(401, "expired");
    }
    if (response.status === 401) {
      discardBody(response);
      if (renewed) {
        session.deny();
        throw new PrivateReaderError(401);
      }
      renewed = true;
      const renew = () => session.renew();
      const next = await (options.renewing ? options.renewing(renew) : renew());
      if (next.status !== "ready") throw new PrivateReaderError(401);
      continue;
    }
    if (mode === "raw" && (response.status === 304 || response.ok))
      return response;
    if (!response.ok) {
      discardBody(response);
      throw new PrivateReaderError(response.status);
    }
    const body = await readPersonalContextResponse(response);
    if (session.getState().status !== "ready")
      throw new PrivateReaderError(401, "expired");
    return body;
  }
}

/** One private GET in json mode (readerGet), with no header but the bearer. */
export function readerFetch(
  session: BearerSource,
  path: string,
  options: ReaderFetchOptions = {},
): Promise<unknown> {
  const { fetch, signal, beforeSend, renewing } = options;
  return readerGet(session, path, "json", {
    fetch,
    signal,
    beforeSend,
    renewing,
  });
}

/** The Data workspace reader: owner Data reads plus metadata-only activity.
 * With `covered`, private content stays on ap-mini (lib/covered-reader.ts). */
export function createPrivateDataReader(
  session: BearerSource,
  options: { fetch?: typeof fetch; covered?: boolean } = {},
): DataReader {
  const covered = options.covered ?? false;
  const read = async (
    path: string,
    signal: AbortSignal,
    hold?: DeadlineHold,
  ) => {
    const reply = await readOnce(
      session,
      path,
      { signal, hold },
      (request, renewing) =>
        readerFetch(session, path, {
          fetch: options.fetch,
          signal: request,
          renewing,
        }),
    );
    if (!covered || !path.startsWith(PRIVATE_READER_ROUTES.record))
      return reply;
    const { data, ...envelope } = reply as { data: object | null };
    return { ...envelope, data: data && { ...data, ...NO_TEXT } };
  };
  const data: DataTransport = {
    protocol: "personal_context_data_v1",
    scope: "owner",
    path: (request) => privateReaderPath(request, covered),
    read,
  };
  const activity: DataTransport = {
    protocol: "personal_context_observability_v1",
    scope: "agent",
    path: privateReaderPath,
    read,
  };
  const reader: DataReader = (request, signal) =>
    readPersonalContext(
      request,
      request.method === "activity" ? activity : data,
      signal,
    );
  return covered ? coveredReader(reader) : reader;
}

/**
 * Binds the session to a Data reader. The reader exists only while the session
 * is ready, and a new one is created for each new session, so every consumer
 * keyed on it drops its private state on logout, denial or expiry, and when
 * "Hide private" is switched.
 */
export function usePrivateReader(
  session: PrivateReaderSession,
  options: { fetch?: typeof fetch } = {},
): { state: PrivateReaderState; reader: DataReader | null } {
  const state = usePrivateReaderState(session);
  const ready = state.status === "ready";
  const fetcher = options.fetch;
  const covered = useHidePrivate();
  const reader = useMemo(
    () =>
      ready
        ? createPrivateDataReader(session, { fetch: fetcher, covered })
        : null,
    [session, ready, fetcher, covered],
  );
  return { state, reader };
}
