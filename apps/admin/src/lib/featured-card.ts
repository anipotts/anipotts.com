import { featuredCardDefaults } from "@anipotts/content/public/featured-card";
import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";
import { editorialMediaId, editorialMediaPrefix } from "./editorial-media";

/** One field of the card as the draft holds it, or what the site shows. A
 * saved draft can hold any YAML here. */
export function featuredCardText(
  data: unknown,
  field: Exclude<keyof typeof featuredCardDefaults, "visible">,
): string {
  const value = (
    data as { featured?: Record<string, unknown> | null } | undefined
  )?.featured?.[field];
  return typeof value === "string" ? value : featuredCardDefaults[field];
}

export const featuredCardIsShown = (data: unknown) =>
  (data as { featured?: { visible?: unknown } | null } | undefined)?.featured
    ?.visible !== false;

const set = (
  source: string,
  field: keyof typeof featuredCardDefaults,
  value: string | boolean,
) => setEditorialField(source, ["featured", field], value);

export const showFeaturedCard = (source: string, visible: boolean) =>
  set(source, "visible", visible);

export const removeFeaturedLogo = (source: string) =>
  set(source, "logo_src", "");

/** Replacing an uploaded logo, or cropping it, keeps its description and
 * colors. Those of the built-in logo do not describe anything else. */
export function setFeaturedLogo(source: string, src: string): string {
  if (
    !src.startsWith(editorialMediaPrefix) ||
    !editorialMediaId.test(src.slice(editorialMediaPrefix.length))
  )
    throw new Error("invalid_uploaded_image");
  const { data } = parseEditorialSource(source);
  const isUploaded = featuredCardText(data, "logo_src").startsWith(
    editorialMediaPrefix,
  );
  const next = set(source, "logo_src", src);
  return isUploaded
    ? next
    : set(
        // A start the author can better, so a logo alone never blocks
        // publishing.
        set(next, "logo_alt", featuredCardText(data, "title") || "logo"),
        "logo_tone",
        "default",
      );
}
