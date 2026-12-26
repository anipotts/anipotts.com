/**
 * Strict readers for private replies (panels, Knowledge, the wiki). A missing
 * required field, a wrong type or a bad value refuses the whole reply. Each
 * contract passes its own failure, so a refusal never carries the reply's text.
 *
 * Admin and the private reader deploy separately, so a reply can hold a field
 * this version does not know. That field is left out of what the parser sees
 * and only its name is logged. How to change a contract safely is in
 * docs/platform-architecture.md, "Changing a private reader contract".
 */

/** An ISO 8601 instant with its offset: "2026-09-22T19:00:00Z". */
export const ISO_INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

/** A plain field name. Anything else is logged as "other", since a key that is
 * not a field name could be private text. */
const FIELD_NAME = /^[a-z][a-z0-9_]{0,47}$/;
const MAX_UNKNOWN_NAMES = 20;

/** Names each unknown field once per page load, and never its value. */
function unknownFieldLog(contract: string) {
  const seen = new Set<string>();
  return (key: string) => {
    if (seen.size >= MAX_UNKNOWN_NAMES) return;
    const name = FIELD_NAME.test(key) ? key : "other";
    if (seen.has(name)) return;
    seen.add(name);
    console.warn(`Ignored unknown field in ${contract} reply: ${name}`);
  };
}

export function strictReaders(contract: string, fail: () => never) {
  const logUnknown = unknownFieldLog(contract);

  /** A plain object, never an array, null or a class instance. */
  function plain(value: unknown): Record<string, unknown> {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      Object.getPrototypeOf(value) !== Object.prototype
    )
      return fail();
    return value as Record<string, unknown>;
  }

  /** The fields a contract names, and no others. Every required one must be
   * there. */
  function fields(
    value: unknown,
    required: readonly string[],
    optional: readonly string[] = [],
  ): Record<string, unknown> {
    const item = plain(value);
    if (required.some((key) => !Object.hasOwn(item, key))) fail();
    const known: Record<string, unknown> = {};
    for (const key of Object.keys(item)) {
      if (required.includes(key) || optional.includes(key))
        known[key] = item[key];
      else logUnknown(key);
    }
    return known;
  }

  /** A string the pattern matches whole. */
  function matching(value: unknown, test: RegExp): string {
    return typeof value === "string" && test.test(value) ? value : fail();
  }

  /** A time the pattern allows and Date can read. */
  function time(value: unknown, test: RegExp = ISO_INSTANT): string {
    const at = matching(value, test);
    return Number.isFinite(Date.parse(at)) ? at : fail();
  }

  return { fields, matching, time };
}
