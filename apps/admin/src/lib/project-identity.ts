import { safeLocalAssetUrl } from "@anipotts/content/public/urls";

/** Safe, minimal identity metadata shared by editor, inventory and search. */
export type ProjectRecordIdentity = {
  logo_src?: string;
  logo_tone?: "default" | "light" | "adaptive";
  icon?: string;
};
const TONES = ["default", "light", "adaptive"] as const;

/** What projectSchema's identity accepts, without loading zod in lists. An
 * identity with any invalid part shows no mark, as the schema decides. */
export function projectRecordIdentity(
  data: Record<string, unknown>,
): ProjectRecordIdentity {
  const value = data.identity ?? {};
  if (typeof value !== "object" || Array.isArray(value)) return {};
  const {
    logo_src,
    logo_alt,
    logo_tone = "default",
    icon,
  } = value as Record<string, unknown>;
  const tone = TONES.find((item) => item === logo_tone);
  if (!tone || !optional(logo_src, safeLocalAssetUrl)) return {};
  if (!optional(logo_alt, (text) => text.length > 0)) return {};
  if (!optional(icon, (text) => /^[a-z-]+$/.test(text))) return {};
  return {
    ...(logo_src ? { logo_src } : {}),
    logo_tone: tone,
    ...(icon ? { icon } : {}),
  };
}

function optional(
  value: unknown,
  valid: (text: string) => boolean,
): value is string | undefined {
  return value === undefined || (typeof value === "string" && valid(value));
}
