/** The tide between the site and admin. The footer's lock goes straight to
 * admin, where Cloudflare Access is the only sign-in. Both ways the water only
 * covers the wait: without scripts, or with less motion, the link still works.
 * Shell's head script holds the first paint when a visitor arrives from admin. */
import { siteConfig } from "@anipotts/content/public/site-config";
import { savedTheme, themedUrl } from "@anipotts/brand/theme";
import {
  drain,
  flood,
  isFlooded,
  leaveMark,
  still,
} from "@anipotts/brand/tide";

const lock = (event: Event) =>
  event.target instanceof Element
    ? event.target.closest<HTMLAnchorElement>("a[data-admin-enter]")
    : null;
const dark = () => document.documentElement.dataset.theme === "dark";
const adminUrl = () =>
  themedUrl(
    import.meta.env.DEV
      ? (import.meta.env.PUBLIC_DEV_ADMIN_URL ?? "http://localhost:4311/")
      : `${siteConfig.adminUrl}/`,
    savedTheme(),
  );

let leaving = false;
let giveUp: ReturnType<typeof setTimeout> | undefined;
function stay() {
  clearTimeout(giveUp);
  leaving = false;
  if (isFlooded()) drain(dark());
}

// Opens the connection while the pointer is still on its way to the lock.
document.addEventListener(
  "pointerover",
  (event) => {
    if (!lock(event) || document.querySelector("link[data-admin-connect]"))
      return;
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = new URL(adminUrl()).origin;
    link.dataset.adminConnect = "";
    document.head.appendChild(link);
  },
  { passive: true },
);

document.addEventListener(
  "click",
  (event) => {
    const link = lock(event);
    if (!link || event.defaultPrevented) return;
    const destination = adminUrl();
    link.href = destination;
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (leaving) return;
    if (still()) return location.assign(destination);
    leaving = true;
    void flood(dark()).then(() => {
      if (!leaving) return;
      leaveMark("admin");
      try {
        // A later Back that rebuilds this page still finds the water up.
        sessionStorage.setItem("ap-tide", "admin");
      } catch {
        /* Back simply shows the page. */
      }
      location.assign(destination);
      // An offline or stopped load must not leave the page under water.
      giveUp = setTimeout(stay, 10_000);
    });
  },
  true,
);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && leaving) stay();
});

// Back from admin can restore this page exactly as it was left: covered.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) stay();
});

const root = document.documentElement;
if (root.hasAttribute("data-tide-arrival"))
  requestAnimationFrame(() => {
    drain(dark());
    root.removeAttribute("data-tide-arrival");
  });
