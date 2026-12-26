import {
  canonicalContentPath,
  isRuntimeContentPath,
} from "./lib/content-paths";
import { handle } from "@astrojs/cloudflare/handler";
import { manifest } from "virtual:astro:manifest";
import { withSecurityHeaders } from "./lib/security-headers";
import {
  isStaticAssetPath,
  withConditionalStatus,
  withStaticCacheControl,
} from "./lib/static-assets";
import { isViteDevRequest } from "@anipotts/site/lib/vite-dev-request";

/** Cloudflare Worker entry, named by `main` in wrangler.toml. The adapter answers
 * prerendered pages and manifest assets from env.ASSETS before middleware
 * runs, so the security headers are applied here to every response it returns.
 * Routing and redirects stay exactly as the adapter produces them.
 *
 * That early ASSETS fetch runs outside Astro's error handling. If it throws,
 * the platform error page would carry none of the headers, so a plain 500
 * that does is returned instead. Only the error message is logged, and the
 * response body never includes it.
 *
 * GET and HEAD for static files skip the adapter and pass the original
 * request to env.ASSETS, so If-None-Match reaches the assets service and a
 * matching validator gets a 304. The assets service only matches one exact
 * tag, so a 200 left over for a list or `*` goes through the same check as
 * pages below. Their Cache-Control follows the class policy
 * in lib/static-assets. A 404 falls through to the adapter, which keeps the
 * site 404 page for missing files.
 *
 * Everything else still goes through the adapter, and a 200 whose ETag
 * matches If-None-Match is answered with a 304 here, so prerendered pages
 * revalidate too. Routing, status and body are otherwise unchanged.
 */
// The adapter checks manifest assets before middleware. Keep CMS-controlled
// paths in the route dispatcher even if an old bundled image has this name.
// The handler's app holds this same manifest object, so the filter applies
// before the first request.
for (const path of [...manifest.assets])
  if (isRuntimeContentPath(path)) manifest.assets.delete(path);

type Handler = typeof handle;
const fetch: Handler = async (request, env, context) => {
  try {
    const url = new URL(request.url);
    const { pathname } = url;
    if (import.meta.env.DEV && isViteDevRequest(request))
      return await env.ASSETS.fetch(
        request as unknown as Parameters<typeof env.ASSETS.fetch>[0],
      );
    const canonical = canonicalContentPath(pathname);
    if (canonical === null)
      return withSecurityHeaders(
        new Response("Invalid path", {
          status: 400,
          headers: { "Cache-Control": "no-store" },
        }),
      );
    if (canonical !== pathname) {
      url.pathname = canonical;
      return withSecurityHeaders(Response.redirect(url, 308));
    }
    // Content pages once shipped as .html files. Those URLs keep resolving
    // to the reader's route instead of any asset under the old name.
    if (
      /^(?:\/index|\/(?:work|writing|systems)(?:\/[^/]+)?)\.html$/u.test(
        pathname,
      )
    ) {
      url.pathname = pathname === "/index.html" ? "/" : pathname.slice(0, -5);
      return withSecurityHeaders(Response.redirect(url, 308));
    }
    // Adapter 14 injects a passthrough /_image endpoint that answers any
    // same-origin href straight from ASSETS, around the media gate
    // below. The site never emits /_image URLs, so it does not exist here.
    if (pathname === "/_image" || pathname.startsWith("/_image/"))
      return withSecurityHeaders(
        new Response(null, {
          status: 404,
          headers: { "Cache-Control": "no-store" },
        }),
      );
    if (
      (request.method === "GET" || request.method === "HEAD") &&
      !isRuntimeContentPath(pathname) &&
      isStaticAssetPath(pathname)
    ) {
      // The same request object. The adapter's handler type and the ASSETS
      // Fetcher type come from different workers type sets.
      const asset = await env.ASSETS.fetch(
        request as unknown as Parameters<typeof env.ASSETS.fetch>[0],
      );
      if (asset.ok || asset.status === 304) {
        return withSecurityHeaders(
          withStaticCacheControl(
            pathname,
            withConditionalStatus(request, pathname, asset),
          ),
        );
      }
    }
    // HEAD renders as GET and drops the body here, so every route answers
    // HEAD with the status and headers GET gets.
    const head = request.method === "HEAD" && !pathname.startsWith("/api/");
    const rendered = head
      ? (new Request(request as unknown as Request, {
          method: "GET",
        }) as unknown as typeof request)
      : request;
    const response = await handle(rendered, env, context);
    if (
      response.status === 500 &&
      !pathname.startsWith("/api/") &&
      response.headers.get("cache-control") !== "no-store"
    )
      throw new Error("upstream_unavailable");
    const result = withConditionalStatus(request, pathname, response);
    if (head && result.body) {
      void result.body.cancel();
      return withSecurityHeaders(
        new Response(null, {
          status: result.status,
          statusText: result.statusText,
          headers: result.headers,
        }),
      );
    }
    return withSecurityHeaders(result);
  } catch {
    console.error("www worker fetch failed");
    return withSecurityHeaders(
      new Response("internal error", {
        status: 500,
        headers: {
          "cache-control": "no-store",
          "content-type": "text/plain; charset=utf-8",
        },
      }),
    );
  }
};

export default { fetch };
