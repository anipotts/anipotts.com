import type { APIRoute } from "astro";
import { isStaticAssetPath } from "../lib/static-assets";
import { runtimeEnv } from "@anipotts/site/lib/runtime-env";

export const prerender = false;

/** Legacy redirects and real assets have already been handled by middleware. */
export const GET: APIRoute = async ({ url, locals }) => {
  // Keep dev asset and API misses empty instead of rendering a whole page.
  if (
    import.meta.env.DEV &&
    (url.pathname === "/api" ||
      url.pathname.startsWith("/api/") ||
      isStaticAssetPath(url.pathname))
  )
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });

  // Vite serves the explicit 404.astro route. Only the build emits 404.html.
  const page = import.meta.env.DEV ? "/404" : "/404.html";
  const notFound = await runtimeEnv(locals).ASSETS.fetch(new URL(page, url));
  return new Response(notFound.body, {
    status: 404,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
};
