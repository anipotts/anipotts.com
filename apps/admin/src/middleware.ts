import type { APIContext, MiddlewareNext } from "astro";
import { defineMiddleware } from "astro:middleware";
import {
  retainedAccessPrincipal,
  verifyEditorialOwner,
} from "./lib/access-identity";
import { privateJson } from "./lib/editorial-security";
import { editorialReturnPath } from "./lib/editorial-return-path";
import {
  PREVIEW_PATHS,
  STANDALONE_PREVIEW_PATH,
  isEmbeddedPreviewRequest,
  renderPreviewResponse,
  standalonePreviewUrl,
} from "./lib/preview-html";
import {
  isApprovedDevPreviewOrigin,
  isDevLoopbackPreviewRequest,
  isLocalOwnerRequest,
  isPublicAdminPath,
} from "./lib/admin-access-policy";
import { denyAdminFraming } from "./lib/admin-framing";
import { localOwnerPrincipal } from "./lib/admin-local-owner";
import { adminJson } from "./lib/admin-auth";
import { PRIVATE_READER_CANARY_PATH } from "./lib/private-reader-canary";
import { applyServerTiming, createServerTiming } from "./lib/server-timing";
import { runtimeEnv } from "./lib/runtime-env";
import { createAdminScriptNonce, withAdminScriptNonce } from "./lib/admin-csp";

/** Content, the overview, the editorial APIs, the private reader and the
 * draft previews accept only the signed owner. */
function isEditorialPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/projects" ||
    pathname === "/projects/" ||
    pathname === "/career" ||
    pathname === "/career/" ||
    pathname === "/content" ||
    pathname.startsWith("/content/") ||
    pathname === "/newsletter" ||
    pathname.startsWith("/newsletter/") ||
    pathname.startsWith("/api/editorial/") ||
    pathname.startsWith("/api/private-reader/") ||
    PREVIEW_PATHS.has(pathname) ||
    pathname === STANDALONE_PREVIEW_PATH
  );
}

/** Owner responses are never cached or indexed. */
function withPrivateHeaders(response: Response) {
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("CDN-Cache-Control", "no-store");
  response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return response;
}

async function handleRequest(
  context: APIContext,
  next: MiddlewareNext,
): Promise<Response> {
  const { pathname } = context.url;
  // Sign out verifies the Access assertion itself.
  if (pathname === "/api/admin/logout" || pathname === "/auth/logout")
    return withPrivateHeaders(await next());
  // The reader canary admits exactly one Access service token, which its
  // route verifies against its own Access application. No owner is involved.
  if (pathname === PRIVATE_READER_CANARY_PATH)
    return withPrivateHeaders(await next());
  const env = runtimeEnv();
  // A build-time constant, never a runtime value. Deployable builds compile
  // it to false, which removes this whole path from the bundle.
  const localOwner =
    __LOCAL_OWNER_BUILD__ &&
    !isPublicAdminPath(pathname) &&
    isLocalOwnerRequest({
      enabled: true,
      method: context.request.method,
      url: context.url,
      headers: context.request.headers,
    });
  if (localOwner) context.locals.adminPrincipal = localOwnerPrincipal();
  if (isEditorialPath(pathname)) {
    const local =
      localOwner ||
      (import.meta.env.DEV &&
        import.meta.env.EDITORIAL_LOCAL_PREVIEW === true &&
        isApprovedDevPreviewOrigin(context.url));
    // This namespace never accepts legacy passwords, sessions, or identity
    // headers. Routes read the verified owner from locals, never again.
    if (!local) {
      const owner = await verifyEditorialOwner(context.request, env);
      if (!owner) {
        // Human entry needs an inert account-change escape even when Access
        // still holds a valid assertion for a different identity.
        if (
          !pathname.startsWith("/api/") &&
          (context.request.method === "GET" ||
            context.request.method === "HEAD")
        ) {
          const destination = editorialReturnPath(
            `${pathname}${context.url.search}`,
          );
          return withPrivateHeaders(
            context.redirect(
              `/auth?next=${encodeURIComponent(destination)}`,
              302,
            ),
          );
        }
        return privateJson({ error: "owner_required" }, 401);
      }
      context.locals.accessOwner = owner;
    }
    // Top-level preview navigation gets the normal same-origin document fence.
    // Only an explicitly embedded browser frame renders the opaque draft.
    if (
      PREVIEW_PATHS.has(pathname) &&
      !isEmbeddedPreviewRequest(context.request, context.url)
    ) {
      return withPrivateHeaders(
        await context.rewrite(standalonePreviewUrl(context.url)),
      );
    }
    const response = PREVIEW_PATHS.has(pathname)
      ? await renderPreviewResponse(
          next,
          context.url,
          {
            fetch: (request) => {
              if (!env.ASSETS) throw new Error("Preview assets unavailable");
              return env.ASSETS.fetch(request);
            },
          },
          () =>
            context.locals.previewOwnedMedia
              ? {
                  ...context.locals.previewOwnedMedia,
                  signal: context.request.signal,
                }
              : undefined,
        )
      : await next();
    return withPrivateHeaders(response);
  }
  if (localOwner) return withPrivateHeaders(await next());
  if (
    isDevLoopbackPreviewRequest({
      isDev: import.meta.env.DEV,
      method: context.request.method,
      url: context.url,
    })
  ) {
    return withPrivateHeaders(await next());
  }

  if (isPublicAdminPath(pathname)) return next();

  // Cloudflare Access is the only sign-in. The verified owner reads these
  // pages; writes live in the editorial namespace above.
  const principal = await retainedAccessPrincipal(context.request, env);
  if (principal) {
    context.locals.adminPrincipal = principal;
    return withPrivateHeaders(await next());
  }

  if (pathname.startsWith("/api/"))
    return adminJson({ error: "admin_session_required" }, { status: 401 });

  const nextPath = encodeURIComponent(`${pathname}${context.url.search}`);
  return withPrivateHeaders(context.redirect(`/auth?next=${nextPath}`, 302));
}

// Loaders record durations and counts on the request. The header is written
// when the response object exists, before the body streams, so it covers work
// done in page frontmatter and in head-propagating layouts.
export const onRequest = defineMiddleware(async (context, next) => {
  const started = performance.now();
  const timing = createServerTiming();
  context.locals.serverTiming = timing;
  const nonce = createAdminScriptNonce();
  context.locals.cspNonce = nonce;
  const response = await handleRequest(context, next);
  // Preserve the draft preview's same-origin frame policy while denying
  // framing for every other admin response, including public sign-in pages.
  denyAdminFraming(response.headers);
  return applyServerTiming(
    withAdminScriptNonce(response, nonce),
    timing,
    performance.now() - started,
  );
});
