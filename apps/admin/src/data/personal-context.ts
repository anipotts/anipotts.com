import { PersonalContextHttpError } from "./personal-context-http";
import { applyActivityPage, emptyActivity } from "../lib/data-activity";
import { dataSource, READER_KINDS, type ReaderKind } from "../lib/data-routes";
import {
  IssuanceTimeoutError,
  ReaderNoReplyError,
  type ReaderHop,
} from "../lib/reader-reach";
/** Transport-neutral reads. Wiring a private transport requires separate access approval. */
export const DATA_READ_DEFAULTS = {
  mode: "lookup",
  budget: 3000,
  recent_days: 7,
  limit: 30,
} as const;
export type DataRead =
  | { method: "status" }
  | { method: "sources"; offset?: number }
  | {
      method: "search";
      q: string;
      kind?: ReaderKind;
      source?: string;
      limit?: number;
      offset?: number;
    }
  | { method: "timeline"; entity_id?: string; offset?: number }
  | { method: "get"; id: string; body_offset?: number }
  /** The messages around one message. */
  | { method: "conversation"; id: string }
  /** Every conversation, latest first. */
  | { method: "conversations"; limit?: number; offset?: number }
  | { method: "preview"; q: string }
  | { method: "activity"; after?: number };
export type DataResult =
  | {
      state: "ready";
      scope: "agent" | "owner";
      observedAt: string;
      responseObservedAt?: string;
      data: Record<string, unknown>;
    }
  | {
      state:
        "disconnected" | "unavailable" | "denied" | "invalid" | "not_found";
      message: string;
      /** For `unavailable`: the hop that failed, where it is known
       * (lib/reader-reach.ts). `unissued` is a renewal admin could not
       * issue in time. */
      hop?: ReaderHop;
      /** An older owner reader does not know this parameter or route. */
      unsupported?: "source-filter" | "conversations";
    };
export type DataTransport = {
  protocol?: "personal_context_data_v1" | "personal_context_observability_v1";
  scope: "agent" | "owner";
  /**
   * Maps a validated read to this transport's route. Defaults to the loopback
   * owner browser's `/api/*` shape. Throwing means the read is unsupported.
   */
  path?: (request: DataRead) => string;
  /** Enforce the byte cap while reading, before decoding an untrusted body.
   * `hold` runs a credential renewal outside the read's deadline. */
  read: (
    path: string,
    signal: AbortSignal,
    hold?: <T>(work: () => Promise<T>) => Promise<T>,
  ) => Promise<unknown>;
};

/** The reader's deadline, and admin's issuance deadline beside it. */
const READ_DEADLINE_MS = 5000;
async function readWithDeadline(
  transport: DataTransport,
  path: string,
  parent?: AbortSignal,
) {
  const controller = new AbortController();
  const signal = parent
    ? AbortSignal.any([parent, controller.signal])
    : controller.signal;
  signal.throwIfAborted();
  let timedOut = false;
  let rejectAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    // The deadline passing is a request that went out and got no reply.
    rejectAbort = () =>
      reject(
        timedOut && !parent?.aborted
          ? new ReaderNoReplyError("timeout")
          : new Error("Read cancelled"),
      );
    signal.addEventListener("abort", rejectAbort, { once: true });
  });
  // The deadline runs only while a request to ap-mini is out: a 401's
  // renewal is admin's own hop, under its own deadline, so a slow issuance
  // never reads as a reader timeout (A-26).
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new ReaderNoReplyError("timeout"));
    }, READ_DEADLINE_MS);
  };
  const hold = async <T>(work: () => Promise<T>): Promise<T> => {
    clearTimeout(timer);
    let limit: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        work(),
        new Promise<never>((_, reject) => {
          limit = setTimeout(
            () => reject(new IssuanceTimeoutError()),
            READ_DEADLINE_MS,
          );
        }),
      ]);
    } finally {
      clearTimeout(limit);
      arm();
    }
  };
  arm();
  try {
    return await Promise.race([transport.read(path, signal, hold), aborted]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", rejectAbort);
    controller.abort();
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isCursor = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
export function nextDataOffset(value: unknown, current = 0): number | null {
  if (value === null) return null;
  if (
    !isCursor(value) ||
    Number(value) <= current ||
    Number(value) > 10_000_000
  )
    throw new Error("Invalid continuation cursor");
  return Number(value);
}
function validResponse(
  request: DataRead,
  data: Record<string, unknown>,
  versioned = false,
): boolean {
  switch (request.method) {
    case "status":
      return (
        isObject(data.database) &&
        typeof data.database.exists === "boolean" &&
        (versioned
          ? isObject(data.counts) &&
            ["records", "revisions", "sources", "changes"].every((key) =>
              isCursor((data.counts as Record<string, unknown>)[key]),
            )
          : isObject(data.ingestion) && isObject(data.wiki))
      );
    case "get":
      return (
        data.record_id === request.id &&
        typeof data.revision_id === "string" &&
        typeof data.body === "string" &&
        data.body_offset === (request.body_offset ?? 0) &&
        (data.next_body_offset === null ||
          (isCursor(data.next_body_offset) &&
            Number(data.next_body_offset) <= 10_000_000 &&
            Number(data.next_body_offset) > (request.body_offset ?? 0)))
      );
    case "conversation":
      return (
        Array.isArray(data.items) &&
        data.items.every(isObject) &&
        typeof data.earlier === "boolean" &&
        typeof data.later === "boolean"
      );
    case "preview":
      return (
        typeof data.context_text === "string" &&
        data.mode === "lookup" &&
        data.budget === 3000 &&
        data.recent_days === 7 &&
        isCursor(data.token_count) &&
        Number(data.token_count) <= 3000 &&
        Array.isArray(data.selected) &&
        Array.isArray(data.omitted)
      );
    case "activity":
      return (
        Array.isArray(data.items) &&
        data.items.every(isObject) &&
        isCursor(data.next_cursor) &&
        Number(data.next_cursor) <= 10_000_000 &&
        Number(data.next_cursor) >= (request.after ?? 0)
      );
    default:
      return (
        Array.isArray(data.items) &&
        data.items.every(isObject) &&
        (request.method !== "conversations" ||
          data.items.length <= (request.limit ?? DATA_READ_DEFAULTS.limit)) &&
        (request.method !== "search" ||
          (data.items.length <= (request.limit ?? DATA_READ_DEFAULTS.limit) &&
            (request.source === undefined ||
              (data.source === request.source &&
                data.items.every(
                  (item) => item.source_id === request.source,
                ))))) &&
        isCursor(data.total) &&
        (data.next_offset === null ||
          (isCursor(data.next_offset) &&
            Number(data.next_offset) <= 10_000_000 &&
            Number(data.next_offset) >
              ("offset" in request ? (request.offset ?? 0) : 0)))
      );
  }
}
const integer = (value: number | undefined) => {
  const result = value ?? 0;
  if (!Number.isSafeInteger(result) || result < 0 || result > 10_000_000)
    throw new Error("Invalid cursor");
  return result;
};
const query = (value: string) => {
  if (typeof value !== "string" || value.length > 2048)
    throw new Error("Invalid query");
  return value;
};
export function dataReadPath(request: DataRead): string {
  const params = new URLSearchParams();
  let path: string = request.method;
  switch (request.method) {
    case "search":
      params.set("q", query(request.q));
      if (request.kind) {
        if (!(READER_KINDS as readonly string[]).includes(request.kind))
          throw new Error("Invalid kind");
        params.set("kind", request.kind);
      }
      if (request.source !== undefined) {
        if (!dataSource(request.source)) throw new Error("Invalid source");
        params.set("source", request.source);
      }
      const limit = request.limit ?? DATA_READ_DEFAULTS.limit;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200)
        throw new Error("Invalid limit");
      params.set("limit", String(limit));
      params.set("offset", String(integer(request.offset)));
      break;
    case "timeline":
      if (request.entity_id) params.set("entity_id", query(request.entity_id));
      params.set("limit", String(DATA_READ_DEFAULTS.limit));
      params.set("offset", String(integer(request.offset)));
      break;
    case "get":
      if (!/^[a-zA-Z0-9_-]{1,200}$/.test(request.id))
        throw new Error("Invalid record ID");
      path = `records/${encodeURIComponent(request.id)}`;
      params.set("body_offset", String(integer(request.body_offset)));
      params.set("body_limit", "32000");
      break;
    case "conversation":
      if (!/^[a-zA-Z0-9_-]{1,200}$/.test(request.id))
        throw new Error("Invalid record ID");
      path = `records/${encodeURIComponent(request.id)}/conversation`;
      break;
    case "conversations":
      path = "conversations";
      params.set("limit", String(request.limit ?? DATA_READ_DEFAULTS.limit));
      params.set("offset", String(integer(request.offset)));
      break;
    case "preview":
      params.set("q", query(request.q));
      params.set("mode", DATA_READ_DEFAULTS.mode);
      params.set("budget", String(DATA_READ_DEFAULTS.budget));
      params.set("recent_days", String(DATA_READ_DEFAULTS.recent_days));
      break;
    case "activity":
      params.set("after", String(integer(request.after)));
      params.set("limit", "100");
      break;
    case "sources":
      params.set("limit", String(DATA_READ_DEFAULTS.limit));
      params.set("offset", String(integer(request.offset)));
      break;
    case "status":
      break;
    default:
      throw new Error("Unsupported read");
  }
  return `/api/${path}${params.size ? `?${params}` : ""}`;
}
export async function readPersonalContext(
  request: DataRead,
  transport?: DataTransport,
  signal?: AbortSignal,
): Promise<DataResult> {
  let path: string;
  try {
    path = dataReadPath(request);
  } catch {
    return {
      state: "invalid",
      message: "This request is outside the supported read bounds.",
    };
  }
  if (!transport)
    return {
      state: "disconnected",
      message:
        "Private Data access is not connected. Existing records remain in PersonalContext.",
    };
  if (
    (transport.protocol === "personal_context_data_v1" &&
      (transport.scope !== "owner" ||
        ![
          "status",
          "sources",
          "search",
          "get",
          "conversation",
          "conversations",
        ].includes(request.method))) ||
    (transport.protocol === "personal_context_observability_v1" &&
      (transport.scope !== "agent" || request.method !== "activity"))
  )
    return {
      state: "denied",
      message: "This connection does not support this read.",
    };
  if (transport.path) {
    try {
      path = transport.path(request);
    } catch {
      return {
        state: "invalid",
        message: "This request is outside the supported read bounds.",
      };
    }
  }
  try {
    let data = await readWithDeadline(transport, path, signal);
    let responseObservedAt: string | undefined;
    if (
      !data ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      new TextEncoder().encode(JSON.stringify(data)).byteLength > 1024 * 1024
    ) {
      return {
        state: "invalid",
        message: "The source returned an unsupported response.",
      };
    }
    if (transport.protocol) {
      const envelope = data as Record<string, unknown>;
      if (
        envelope.schema !== transport.protocol ||
        typeof envelope.response_observed_at !== "string" ||
        !Number.isFinite(Date.parse(envelope.response_observed_at)) ||
        (!isObject(envelope.data) &&
          !(request.method === "get" && envelope.data === null))
      )
        return {
          state: "invalid",
          message: "The source returned an unsupported response contract.",
        };
      responseObservedAt = envelope.response_observed_at;
      if (request.method === "get" && envelope.data === null)
        return {
          state: "not_found",
          message: "This record was not found in the authorized source.",
        };
      data = envelope.data;
    }
    if (
      request.method === "status" &&
      isObject((data as Record<string, unknown>).database) &&
      ((data as Record<string, unknown>).database as Record<string, unknown>)
        .exists === false
    )
      return {
        state: "unavailable",
        hop: "reader",
        message:
          "The canonical source is unavailable. This is not an empty record collection.",
      };
    if (!isObject(data))
      return {
        state: "invalid",
        message: "The source returned an unsupported response.",
      };
    if (transport.protocol === "personal_context_observability_v1") {
      try {
        if (
          Object.keys(data).some(
            (key) => !["items", "next_cursor"].includes(key),
          )
        )
          throw new Error("Unexpected activity field");
        applyActivityPage(
          {
            ...emptyActivity(),
            cursor: request.method === "activity" ? (request.after ?? 0) : 0,
          },
          data,
        );
      } catch {
        return {
          state: "invalid",
          message: "The source returned invalid activity metadata.",
        };
      }
    }
    if ("error" in data)
      return {
        state: "unavailable",
        hop: "reader",
        message: "The source could not complete this read.",
      };
    if (
      request.method === "preview" &&
      (!("context_consumer" in data) ||
        data.context_consumer !== transport.scope)
    ) {
      return {
        state: "denied",
        message: "The returned context scope does not match this connection.",
      };
    }
    if (
      !validResponse(
        request,
        data as Record<string, unknown>,
        transport.protocol === "personal_context_data_v1",
      )
    )
      return {
        state: "invalid",
        message:
          "The source returned incomplete or inconsistent read metadata.",
      };
    return {
      state: "ready",
      scope: transport.scope,
      observedAt: new Date().toISOString(),
      ...(responseObservedAt ? { responseObservedAt } : {}),
      data: data as Record<string, unknown>,
    };
  } catch (error) {
    // An older reader refuses the browser's preflight for a route it does not
    // know, and the browser reports that as no answer at all. A reader that is
    // really away fails the message read the caller falls back to.
    if (
      request.method === "conversations" &&
      (error instanceof ReaderNoReplyError
        ? error.hop === "unanswered"
        : error instanceof PersonalContextHttpError &&
          (error.status === 404 || error.status === 400))
    )
      return {
        state: "invalid",
        message: "This reader does not list conversations.",
        unsupported: "conversations",
      };
    if (error instanceof PersonalContextHttpError) {
      if (error.status === 401 || error.status === 403)
        return {
          state: "denied",
          message:
            "Private source access has expired or is not authorized. Reconnect to continue.",
        };
      if (
        error.status === 404 &&
        request.method === "get" &&
        transport.protocol === "personal_context_data_v1"
      )
        return {
          state: "not_found",
          message: "This record was not found in the authorized source.",
        };
      if (error.status === 400)
        return {
          state: "invalid",
          message: "The source rejected this read request.",
          ...(transport.protocol === "personal_context_data_v1" &&
          request.method === "search" &&
          request.source !== undefined
            ? { unsupported: "source-filter" as const }
            : {}),
        };
    }
    if (error instanceof IssuanceTimeoutError)
      return {
        state: "unavailable",
        hop: "unissued",
        message: "Admin could not issue a credential in time.",
      };
    if (error instanceof ReaderNoReplyError)
      return {
        state: "unavailable",
        hop: error.hop,
        message:
          "PersonalContext could not be reached. Try again when the source is available.",
      };
    // Provider errors can contain source paths or private payloads. Never forward them.
    return {
      state: "unavailable",
      ...(error instanceof PersonalContextHttpError
        ? { hop: "reader" as const }
        : {}),
      message:
        "PersonalContext could not be reached. Try again when the source is available.",
    };
  }
}
