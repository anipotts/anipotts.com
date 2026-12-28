import { RESUME_TEXT_LIMIT } from "./text.ts";

/** Where the live copy is kept in the published media bucket. The words are
 * never in the repository or the published database: a revision there can not
 * be erased, and this object can. */
export const RESUME_LIVE_KEY = "resume/live.json";

export type LiveResume = {
  version: 1;
  /** The last part of the address. Whoever has it can read the resume. */
  code: string;
  text: string;
  updatedAt: string;
};

// No letters or digits that read alike, since a link gets read aloud.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const CODE = /^[a-hjkmnp-z2-9]{12}$/u;

export const isResumeCode = (value: unknown): value is string =>
  typeof value === "string" && CODE.test(value);

/** Twelve characters, about 59 random bits: short to send, no use guessing. */
export function newResumeCode(): string {
  let code = "";
  while (code.length < 12)
    for (const byte of crypto.getRandomValues(new Uint8Array(16)))
      // Past the last whole run of the alphabet a byte would favour early
      // letters, so it is thrown away.
      if (byte < 248 && code.length < 12) code += ALPHABET[byte % 31];
  return code;
}

export const resumePath = (code: string) => `/resume/${code}`;

export function readLiveResume(value: unknown): LiveResume | null {
  if (!value || typeof value !== "object") return null;
  const live = value as Partial<LiveResume>;
  return live.version === 1 &&
    isResumeCode(live.code) &&
    typeof live.text === "string" &&
    live.text.length <= RESUME_TEXT_LIMIT &&
    typeof live.updatedAt === "string"
    ? (live as LiveResume)
    : null;
}
