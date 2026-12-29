// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { leaveForSite, siteArrivalScript } from "./site-tide";
import { publicSiteUrl } from "./public-site-url";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.cookie = "ap-tide=; Path=/; Max-Age=0";
  document.documentElement.removeAttribute("data-from-site");
});
const arrive = () => new Function(siteArrivalScript)();
const covered = () => document.documentElement.hasAttribute("data-from-site");

it("starts on the water's colour once, only after the site's lock", () => {
  arrive();
  expect(covered()).toBe(false);
  document.cookie = "ap-tide=admin; Path=/";
  arrive();
  expect(covered()).toBe(true);
  expect(document.cookie).not.toContain("ap-tide");
  // The page always shows, whatever else fails to load.
  vi.advanceTimersByTime(2000);
  expect(covered()).toBe(false);
  arrive();
  expect(covered()).toBe(false);
});

it("uncovers admin at once when the browser brings the page back", () => {
  Element.prototype.animate = vi.fn() as never;
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const cover = () => document.querySelector(".site-tide-cover");
  expect(leaveForSite(new URL("/", publicSiteUrl).href)).toBe(true);
  expect(cover()).not.toBeNull();
  window.dispatchEvent(new Event("pageshow"));
  expect(cover()).toBeNull();
  Reflect.deleteProperty(Element.prototype, "animate");
  vi.unstubAllGlobals();
});

it("leaves every link but the public site's to the browser", () => {
  expect(leaveForSite("/data/records")).toBe(false);
  expect(leaveForSite("https://example.com/")).toBe(false);
  // No animation support here, so even the site opens as a plain link.
  expect(leaveForSite(new URL("/", publicSiteUrl).href)).toBe(false);
});
