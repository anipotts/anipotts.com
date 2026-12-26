import { safeLocalAssetUrl } from "@anipotts/content/public/urls";
import { editorialImagePreview } from "./editorial-media";

/** Resolve only schema-approved local paths. Private uploads use the owner API. */
export function projectMediaPreview(
  src: unknown,
  siteUrl: string,
): string | undefined {
  if (typeof src !== "string" || !safeLocalAssetUrl(src)) return undefined;
  const preview = editorialImagePreview(src);
  return preview !== src ? preview : new URL(src, siteUrl).href;
}
