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
  PRIVATE_READER_HEALTH_PATH,
  PRIVATE_READER_HEALTH_SCOPES,
} from "./generated/private-reader";
import { readEditorialCsrf } from "./editorial-client";
import { trackPrivateSession } from "./private-session-store";
import { strictReaders } from "./strict-json";

/**
 * Browser reads of System's daily health summary, `GET /v1/health/daily`
 * under the `health:read` scope (System memory/personal_context
 * store.health_daily). The credential comes from its own issuance route,
 * which carries only `health:read`; a credential with any other scope is
 * refused before it is sent. Readings live in memory only, like every
 * private read (lib/private-reader-fetch.ts), and go with the session.
 *
 * Nothing here runs unless PRIVATE_READER_ENABLED and
 * PRIVATE_READER_HEALTH_ENABLED are both exactly "true" on the server.
 * Development reads a synthetic fixture.
 *
 * The parser is strict: the envelope, the page and every day have exactly
 * the fields System serves, each value is a number in range or null, and
 * anything else rejects the whole reply. No other health field is ever read.
 */
export const HEALTH_DAILY_PATH = PRIVATE_READER_ROUTES.health;
/** The health issuance route and its one scope come from the pinned System
 * contract (lib/generated/private-reader.ts), which imports nothing, so the
 * client gets them without signing code. */
export const HEALTH_CREDENTIAL_ENDPOINT = PRIVATE_READER_HEALTH_PATH;
export const HEALTH_SCOPE = PRIVATE_READER_HEALTH_SCOPES[0];
/** The ranges the view offers, in days. */
export const HEALTH_RANGES = [7, 30, 90, 365] as const;
export type HealthRange = (typeof HEALTH_RANGES)[number];
export const HEALTH_DEFAULT_RANGE: HealthRange = 30;
/** What the view asks for: everything System serves, once, so another range
 * is drawn from memory and compared with the range before it. */
export const HEALTH_READ_DAYS = PRIVATE_READER_BOUNDS.healthDays.max;

/** Each reading's type and ceiling, by System's own names. The ceilings only
 * bound a contract break (a unit mix-up, a stray value); they judge
 * nothing. */
const READINGS = {
  steps: { max: 1_000_000, integer: true },
  distance_mi: { max: 1000, integer: false },
  flights: { max: 10_000, integer: false },
  active_kcal: { max: 50_000, integer: false },
  walking_speed_mph: { max: 50, integer: false },
  sleep_h: { max: 24, integer: false },
  sleep_deep_h: { max: 24, integer: false },
  sleep_core_h: { max: 24, integer: false },
  sleep_rem_h: { max: 24, integer: false },
  sleep_awake_h: { max: 24, integer: false },
  resting_hr_bpm: { max: 300, integer: false },
  hr_avg_bpm: { max: 300, integer: false },
  hr_min_bpm: { max: 300, integer: false },
  hr_max_bpm: { max: 300, integer: false },
  hrv_avg_ms: { max: 2000, integer: false },
  spo2_avg_pct: { max: 100, integer: false },
  weight_lbs: { max: 1500, integer: false },
  body_fat_pct: { max: 100, integer: false },
} as const;
export type HealthMetricKey = keyof typeof READINGS;
const READING_KEYS = Object.keys(READINGS) as HealthMetricKey[];

/** One day, as System's summary gives it. Null is a reading System does not
 * have for that day. */
export type HealthDay = { date: string } & Record<
  HealthMetricKey,
  number | null
>;

export type HealthDaily = {
  /** When the reader answered. */
  observedAt: string;
  /** The range asked for. */
  days: number;
  /** Newest first, as System orders them; one row per date. */
  items: HealthDay[];
  /** Each reading's newest value over the whole history, so one that stopped
   * arriving still says when it last did. */
  latest: Partial<Record<HealthMetricKey, { date: string; value: number }>>;
};

/** A reply that breaks the contract. It never carries the reply's text. */
export class HealthDailyError extends Error {
  constructor() {
    super("Health reply outside the contract");
    this.name = "HealthDailyError";
  }
}

const ENVELOPE_KEYS = ["data", "response_observed_at", "schema"];
/** store.health_daily's page is exactly these, plus an optional
 * `last_push_at`, which is checked and never read: the last phone sync
 * comes from the ops snapshot (lib/health-metrics.ts). */
const PAGE_KEYS = ["days", "items", "latest"];
const PAGE_OPTIONAL = ["last_push_at"];
const DAY_KEYS = ["date", ...READING_KEYS];

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const {
  plain,
  exactKeys,
  time: timestamp,
} = strictReaders(() => {
  throw new HealthDailyError();
});

function calendarDate(value: unknown): string {
  const match = typeof value === "string" ? DATE.exec(value) : null;
  if (!match) throw new HealthDailyError();
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d)
    throw new HealthDailyError();
  return value as string;
}

function reading(
  value: unknown,
  { max, integer }: { max: number; integer: boolean },
): number | null {
  if (value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > max ||
    (integer && !Number.isSafeInteger(value))
  )
    throw new HealthDailyError();
  return value;
}

export function validHealthDays(days: number): boolean {
  const { min, max } = PRIVATE_READER_BOUNDS.healthDays;
  return Number.isSafeInteger(days) && days >= min && days <= max;
}

/** The one path the view reads. */
export function healthDailyPath(days: number): string {
  if (!validHealthDays(days)) throw new Error("Out of bounds");
  return `${HEALTH_DAILY_PATH}?days=${days}`;
}

/** System's reply for `days`, strictly. */
export function parseHealthDaily(value: unknown, days: number): HealthDaily {
  const envelope = plain(value);
  exactKeys(envelope, ENVELOPE_KEYS);
  if (envelope.schema !== "personal_context_data_v1")
    throw new HealthDailyError();
  const observedAt = timestamp(envelope.response_observed_at);
  const page = plain(envelope.data);
  exactKeys(page, PAGE_KEYS, PAGE_OPTIONAL);
  if (page.last_push_at !== undefined && page.last_push_at !== null)
    timestamp(page.last_push_at);
  if (page.days !== days || !Array.isArray(page.items))
    throw new HealthDailyError();
  if (page.items.length > days) throw new HealthDailyError();
  const seen = new Set<string>();
  const items: HealthDay[] = [];
  for (const entry of page.items) {
    const day = plain(entry);
    exactKeys(day, DAY_KEYS);
    const date = calendarDate(day.date);
    const parsed = { date } as HealthDay;
    for (const key of READING_KEYS)
      parsed[key] = reading(day[key], READINGS[key]);
    // Two sources can summarise one date; the first, in System's order, is
    // the row.
    if (seen.has(date)) continue;
    seen.add(date);
    items.push(parsed);
  }
  const newest = plain(page.latest);
  exactKeys(newest, [], READING_KEYS);
  const latest: HealthDaily["latest"] = {};
  for (const key of READING_KEYS) {
    if (newest[key] === undefined) continue;
    const entry = plain(newest[key]);
    exactKeys(entry, ["date", "value"]);
    const value = reading(entry.value, READINGS[key]);
    if (value === null) throw new HealthDailyError();
    latest[key] = { date: calendarDate(entry.date), value };
  }
  return { observedAt, days, items, latest };
}

/**
 * One `GET /v1/health/daily?days=` through the shared reader fetch (one
 * bearer, CORS, no-store, no referrer, a 401 renews once). Before every
 * send, the renewed one included, a credential that is not exactly
 * `health:read` is refused and cleared, so no other scope ever leaves.
 */
export async function readHealthDaily(
  session: BearerSource,
  days: number,
  options: { fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<HealthDaily> {
  const path = healthDailyPath(days);
  const body = await readerFetch(session, path, {
    ...options,
    beforeSend: exactScope(session, HEALTH_SCOPE),
  });
  return parseHealthDaily(body, days);
}

let shared: PrivateReaderSession | null = null;

/** The document's health session: its own credential, under the same idle
 * rule, page-hide logout and memory-only custody as the Data session. */
export function sharedHealthSession(): PrivateReaderSession {
  if (!shared) {
    shared = createPrivateReaderSession({
      fetch: (...args) => globalThis.fetch(...args),
      csrf: readEditorialCsrf,
      endpoint: HEALTH_CREDENTIAL_ENDPOINT,
    });
    trackPrivateSession(shared);
  }
  return shared;
}
