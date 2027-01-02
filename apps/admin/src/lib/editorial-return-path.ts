const origin = "https://admin.invalid";

/** A same-deployment path as a URL, or null for anything that could leave
 * it: absolute or scheme-relative URLs, backslashes, a changed origin, or a
 * path whose dot segments normalize to a scheme-relative one
 * (`/.//evil.com` parses to the pathname `//evil.com`, which a Location
 * header would send off-site). */
export function safeReturnPath(value: string | null | undefined): URL | null {
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\"))
    return null;
  try {
    const url = new URL(value, origin);
    return url.origin === origin && !url.pathname.startsWith("//") ? url : null;
  } catch {
    return null;
  }
}

/** Navigation stays on the current deployment; auth and API URLs are not destinations. */
export function editorialReturnPath(value: string | null): string {
  const url = /[\u0000-\u0020]/u.test(value ?? "")
    ? null
    : safeReturnPath(value);
  if (!url) return "/content/pages";
  return (
    topLevelPath(url) ??
    (/^\/content(?:\/|$)/.test(url.pathname)
      ? `${url.pathname}${url.search}${url.hash}`
      : "/content/pages")
  );
}

/** The only choices a top-level page carries across sign-in or session expiry.
 * Keep existing pickup links working without forwarding arbitrary queries. */
export function topLevelPath(url: Pick<URL, "pathname" | "search">) {
  const path = url.pathname.replace(/\/$/, "") || "/";
  const params = new URLSearchParams(url.search);
  if (path === "/") return params.get("pickup") === "1" ? "/projects" : "/";
  if (path === "/projects") return "/projects";
  if (path === "/career")
    return params.get("step") === "next" ? "/career?step=next" : "/career";
  return null;
}
