import { siteConfig } from "@anipotts/content/public/site-config";

function previewOrigin(override?: string) {
  const url = URL.parse(override ?? "");
  return url && ["http:", "https:"].includes(url.protocol)
    ? url.origin
    : "http://localhost:4311";
}

// The enhanced lock and plain /admin links must open the same preview.
// A development override never changes the deployed destination.
export const adminOrigin = import.meta.env.DEV
  ? previewOrigin(import.meta.env.PUBLIC_DEV_ADMIN_URL)
  : siteConfig.adminUrl;
