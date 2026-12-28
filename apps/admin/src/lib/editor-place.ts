import type { EditorialRecord } from "@anipotts/content/editorial/record";

/** Where writing stopped in each long piece, in this browser. Only a distance
 * down the page is kept, never what is written there. */
const key = "editor-place:v1";
const KEPT_MS = 7 * 24 * 60 * 60 * 1000;
type Places = Record<string, { top: number; at: number }>;

const name = (record: EditorialRecord) => `${record.kind}:${record.id}`;

function read(storage: Storage, now: number): Places {
  const places = JSON.parse(storage.getItem(key) ?? "{}") as Places;
  return Object.fromEntries(
    Object.entries(places).filter(
      ([, place]) =>
        Number.isFinite(place?.top) &&
        Number.isFinite(place.at) &&
        now - place.at < KEPT_MS,
    ),
  );
}

export function rememberPlace(
  record: EditorialRecord,
  top: number,
  now = Date.now(),
) {
  try {
    const storage = window.localStorage;
    let places: Places = {};
    try {
      places = read(storage, now);
    } catch {
      /* Unreadable places start over. */
    }
    if (top > 0) places[name(record)] = { top: Math.round(top), at: now };
    else delete places[name(record)];
    storage.setItem(key, JSON.stringify(places));
  } catch {
    /* A browser that refuses storage opens at the top. */
  }
}

export function rememberedPlace(record: EditorialRecord, now = Date.now()) {
  try {
    return read(window.localStorage, now)[name(record)]?.top ?? 0;
  } catch {
    return 0;
  }
}
