import {
  createPrivateReaderSession,
  type PrivateReaderSession,
} from "./private-reader-client";
import {
  PRIVATE_READER_BOUNDS,
  PRIVATE_READER_ROUTES,
  exactScope,
  readerFetch,
  type BearerSource,
} from "./private-reader-fetch";
import {
  PRIVATE_READER_PANEL_PATH,
  PRIVATE_READER_PANEL_SCOPES,
} from "./generated/private-reader";
import { readEditorialCsrf } from "./editorial-client";
import { trackPrivateSession } from "./private-session-store";
import { strictReaders } from "./strict-json";
import { coverPanel } from "./cover-panel";

/**
 * Browser reads of one service's panel, `GET /v1/panels/<service>` under the
 * `panel:read` scope. System relays the service's own `panel_v1` document
 * (System contracts/panel.schema.json), which names its metrics, units, groups
 * and labels. This site draws whatever arrives and lists none of them, so a
 * service can add a metric without a change here.
 *
 * The parser is strict on shape and open on content: a missing field, a
 * repeated key or an impossible date rejects the whole reply. A field this
 * version does not know is dropped and only its name is logged
 * (lib/strict-json.ts). Readings live in
 * memory only, like every private read (lib/private-reader-fetch.ts), and go
 * with the session. Nothing runs unless PRIVATE_READER_ENABLED and
 * PRIVATE_READER_PANELS_ENABLED are both exactly "true" on the server.
 */
export const PANEL_CREDENTIAL_ENDPOINT = PRIVATE_READER_PANEL_PATH;
export const PANEL_SCOPE = PRIVATE_READER_PANEL_SCOPES[0];

export type Reading = { date: string; value: number };

export type PanelMetric = {
  key: string;
  label: string;
  group: string;
  /** Follows the figure: "mi". Empty where the label says it. */
  unit: string;
  digits: number;
  /** A day's total is a bar from zero. A level is a line on its own range. */
  kind: "total" | "level";
  /** A hint: a name the page does not know draws its default glyph. */
  icon: string;
  /** Shown only inside one day. */
  detail: boolean;
  /** It arrived before and has been quiet for longer than it should be. */
  stale: boolean;
  /** The newest reading ever, in the window or not. */
  latest: Reading | null;
  /** Each day's reading. A day without one has no entry, never a zero. */
  values: ReadonlyMap<string, number>;
};

export type Panel = {
  service: string;
  /** The service's own current day, still filling up. */
  today: string;
  /** Days, ending today, that readings can cover. */
  days: number;
  /** When data last reached the service, and whether that is too long ago. */
  updated: { at: string | null; stale: boolean };
  /** In the service's order. */
  metrics: PanelMetric[];
};

/** A reply that breaks the contract. It never carries the reply's text. */
export class PanelError extends Error {
  constructor() {
    super("Panel reply outside the contract");
    this.name = "PanelError";
  }
}

const fail = (): never => {
  throw new PanelError();
};
const { fields, matching, time } = strictReaders("panel", fail);

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KEY = /^[a-z][a-z0-9_]{0,63}$/;
const ICON = /^[a-z][a-z-]{0,31}$/;
const MAX_METRICS = 64;

function calendarDate(value: unknown): string {
  const date = matching(value, DATE);
  const at = new Date(`${date}T00:00:00Z`);
  // Date rolls "02-30" over to March, so it must read back the same.
  return Number.isFinite(at.getTime()) && at.toISOString().startsWith(date)
    ? date
    : fail();
}
const text = (value: unknown, min: number, max: number): string =>
  typeof value === "string" && value.length >= min && value.length <= max
    ? value
    : fail();
const flag = (value: unknown): boolean =>
  typeof value === "boolean" ? value : fail();
const whole = (value: unknown, min: number, max: number): number =>
  Number.isInteger(value) &&
  (value as number) >= min &&
  (value as number) <= max
    ? (value as number)
    : fail();

function parseMetric(value: unknown, today: string, days: number): PanelMetric {
  const item = fields(value, [
    "key",
    "label",
    "group",
    "unit",
    "digits",
    "kind",
    "icon",
    "detail",
    "stale",
    "latest",
    "points",
  ]);
  const kind =
    item.kind === "total" || item.kind === "level" ? item.kind : fail();
  const number = (reading: unknown): number =>
    typeof reading === "number" &&
    Number.isFinite(reading) &&
    // A total is drawn from zero, so it cannot be below it.
    (kind === "level" || reading >= 0)
      ? reading
      : fail();
  let latest: Reading | null = null;
  if (item.latest !== null) {
    const newest = fields(item.latest, ["date", "value"]);
    latest = { date: calendarDate(newest.date), value: number(newest.value) };
  }
  if (!Array.isArray(item.points) || item.points.length > days) return fail();
  const values = new Map<string, number>();
  let last = "";
  for (const point of item.points as unknown[]) {
    if (!Array.isArray(point) || point.length !== 2) return fail();
    const date = calendarDate(point[0]);
    if (date <= last || date > today) return fail();
    values.set(date, number(point[1]));
    last = date;
  }
  if (last && last !== latest?.date) return fail();
  return {
    key: matching(item.key, KEY),
    label: text(item.label, 1, 60),
    group: text(item.group, 1, 40),
    unit: text(item.unit, 0, 12),
    digits: whole(item.digits, 0, 3),
    kind,
    icon: matching(item.icon, ICON),
    detail: flag(item.detail),
    stale: flag(item.stale),
    latest,
    values,
  };
}

/** One service's reply, strictly. */
export function parsePanel(value: unknown, service: string): Panel {
  const reply = fields(value, [
    "version",
    "service",
    "observed_at",
    "today",
    "days",
    "updated",
    "metrics",
  ]);
  if (reply.version !== "panel_v1" || reply.service !== service) return fail();
  time(reply.observed_at);
  const today = calendarDate(reply.today);
  const days = whole(reply.days, 1, 366);
  const updated = fields(reply.updated, ["at", "stale"]);
  if (!Array.isArray(reply.metrics) || reply.metrics.length > MAX_METRICS)
    return fail();
  const metrics = reply.metrics.map((each) => parseMetric(each, today, days));
  if (new Set(metrics.map(({ key }) => key)).size !== metrics.length)
    return fail();
  return {
    service,
    today,
    days,
    updated: {
      at: updated.at === null ? null : time(updated.at),
      stale: flag(updated.stale),
    },
    metrics,
  };
}

/** The one path a panel is read from. Covered, it names its metrics and
 * carries no reading. */
export function panelPath(service: string, covered = false): string {
  if (!PRIVATE_READER_BOUNDS.panelName.test(service))
    throw new Error("Invalid panel");
  return `${PRIVATE_READER_ROUTES.panel}${service}${covered ? "?covered=1" : ""}`;
}

/**
 * One panel through the shared reader fetch (one bearer, CORS, no-store, no
 * referrer, a 401 renews once). Before every send, the renewed one included, a
 * credential that is not exactly `panel:read` is refused and cleared.
 */
export async function readPanel(
  session: BearerSource,
  service: string,
  options: {
    fetch?: typeof fetch;
    signal?: AbortSignal;
    covered?: boolean;
  } = {},
): Promise<Panel> {
  const { covered, ...send } = options;
  const body = await readerFetch(session, panelPath(service, covered), {
    ...send,
    beforeSend: exactScope(session, PANEL_SCOPE),
  });
  const panel = parsePanel(body, service);
  return covered ? coverPanel(panel) : panel;
}

let shared: PrivateReaderSession | null = null;

/** The document's panel session, one for every panel: its own credential,
 * under the same return rule, page-hide logout and memory-only custody as the
 * Data session. */
export function sharedPanelSession(): PrivateReaderSession {
  if (!shared) {
    shared = createPrivateReaderSession({
      fetch: (...args) => globalThis.fetch(...args),
      csrf: readEditorialCsrf,
      endpoint: PANEL_CREDENTIAL_ENDPOINT,
    });
    trackPrivateSession(shared);
  }
  return shared;
}
