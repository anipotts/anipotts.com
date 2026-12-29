import { adminGround, leaveMark, still } from "@anipotts/brand/tide";
import { publicSiteUrl } from "./public-site-url";

/** Runs in the head, before the first paint. A visitor carried here from the
 * public site's lock left its water up in admin's plain colour, so the page
 * starts on that colour and its content comes in (styles/motion.css). */
export const siteArrivalScript = `(function(d){try{
if(!/(?:^|;\\s*)ap-tide=admin(?:;|$)/.test(d.cookie))return;
d.cookie="ap-tide=; Path=/; Max-Age=0"+(/(^|\\.)anipotts\\.com$/.test(location.hostname)?"; Domain=anipotts.com":"");
d.documentElement.setAttribute("data-from-site","");
setTimeout(function(){d.documentElement.removeAttribute("data-from-site")},2000);
}catch(e){}})(document);`;

const FADE = 140;

/** Leaves for the public site under admin's plain colour, from which the tide
 * falls away over there. False when `href` is not the site, so the caller
 * loads it as usual. */
export function leaveForSite(href: string): boolean {
  if (new URL(href, location.href).origin !== new URL(publicSiteUrl).origin)
    return false;
  if (still()) return false;
  const dark =
    getComputedStyle(document.documentElement).colorScheme === "dark" ||
    (document.documentElement.dataset.theme === undefined &&
      matchMedia("(prefers-color-scheme: dark)").matches);
  const cover = document.createElement("div");
  cover.className = "site-tide-cover";
  cover.style.background = adminGround(dark);
  document.documentElement.append(cover);
  cover.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE });
  setTimeout(() => {
    leaveMark("site");
    location.assign(href);
  }, FADE);
  // An unsaved-changes prompt or a stopped load keeps the owner in admin.
  const uncover = () => {
    clearTimeout(timer);
    removeEventListener("pageshow", uncover);
    cover.remove();
  };
  const timer = setTimeout(uncover, 6000);
  // The browser's Back can bring this exact page back, cover included, with
  // its timers paused while it was away.
  addEventListener("pageshow", uncover);
  return true;
}
