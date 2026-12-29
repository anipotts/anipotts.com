import { adminGround, leaveMark, still } from "@anipotts/brand/tide";
import { OWNER_MARK, canStep } from "@anipotts/brand/step";
import { stepIn } from "./step-back";
import { publicSiteUrl } from "./public-site-url";

/** Runs in the head, before the first paint. A visitor carried here from the
 * public site's lock left its water up in admin's plain colour, so the page
 * starts on that colour and its content comes in (styles/motion.css). The
 * owner stepping back from a desktop finds the card's blue instead, with the
 * site's words still where they stood until the card takes them
 * (lib/step-back.ts). The cookie can be written by any page of the site, so
 * its words are only ever text and numbers. */
export const siteArrivalScript = `(function(d){try{
var r=d.documentElement,o=/(^|\\.)anipotts\\.com$/.test(location.hostname)?"; Domain=anipotts.com":"";
if(location.pathname.indexOf("/auth")!==0)d.cookie="${OWNER_MARK}=1; Path=/; Max-Age=43200; SameSite=Lax"+o;
var m=/(?:^|;\\s*)ap-tide=(admin|step)(?:\\.([^;]*))?(?:;|$)/.exec(d.cookie);
if(!m)return;
d.cookie="ap-tide=; Path=/; Max-Age=0"+o;
var h=d.createElement("div");h.className="step-words";h.setAttribute("aria-hidden","true");
setTimeout(function(){r.removeAttribute("data-from-site");h.remove()},2000);
r.setAttribute("data-from-site",m[1]==="step"?"step":"");
if(m[1]!=="step")return;
JSON.parse(decodeURIComponent(m[2]||"%5B%5D")).slice(0,2).forEach(function(w){
var s=d.createElement("span"),n=function(i,a,b){return Math.min(b,Math.max(a,Number(w[i])||0))};
s.textContent=String(w[0]).slice(0,80);
s.style.left=n(1,0,9999)+"px";s.style.top=n(2,0,9999)+"px";s.style.fontSize=n(3,8,120)+"px";
s.style.fontWeight=n(4,100,900);s.style.letterSpacing=n(5,-9,9)+"px";
if(w[6])s.className="step-word-display";
h.appendChild(s)});
r.appendChild(h);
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
  const card = canStep() ? document.querySelector(".next-step") : null;
  const step = card && stepIn(card);
  const cover = document.createElement("div");
  cover.className = "site-tide-cover";
  cover.style.background = adminGround(dark);
  if (!step) {
    document.documentElement.append(cover);
    cover.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE });
  }
  setTimeout(
    () => {
      leaveMark(step ? "step" : "site");
      location.assign(href);
    },
    step ? step.duration : FADE,
  );
  // An unsaved-changes prompt or a stopped load keeps the owner in admin.
  const uncover = () => {
    clearTimeout(timer);
    removeEventListener("pageshow", uncover);
    cover.remove();
    step?.undo();
  };
  const timer = setTimeout(uncover, 6000);
  // The browser's Back can bring this exact page back, cover included, with
  // its timers paused while it was away.
  addEventListener("pageshow", uncover);
  return true;
}
