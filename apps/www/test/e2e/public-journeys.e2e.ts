import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("homepage omits visible pronouns while retaining identity metadata", async ({
  app,
  browser,
}) => {
  await app.open("/");
  expect(await browser.evaluate(() => document.body.innerText)).not.toContain(
    "he/him",
  );
  expect(
    await browser.evaluate(() => document.querySelector(".hero-pronouns")),
  ).toBeNull();
});

// Run against the built public Worker with a seeded local D1. The runner's
// public config supplies the loopback base URL and desktop/mobile projects.
test("primary navigation reaches the public catalogs", async ({
  app,
  screen,
  browser,
}) => {
  await app.open("/");

  const primary = screen.getByRole("navigation", { name: "primary" });
  for (const catalog of ["work", "writing"]) {
    await expect(
      screen.getByRole("link", { name: `view all ${catalog}`, exact: true }),
    ).toHaveAttribute("href", `/${catalog}`);
  }
  const narrow = (await browser.evaluate(() => window.innerWidth)) <= 720;
  if (narrow)
    await screen.getByRole("button", { name: "toggle navigation" }).click();
  await primary.getByRole("link", { name: "work" }).click();
  await expect(browser).toHaveURL("/work");
  await expect(
    screen.getByRole("heading", { name: "work", level: 1 }),
  ).toBeVisible();
  if (narrow)
    await screen.getByRole("button", { name: "toggle navigation" }).click();
  await expect(primary.getByRole("link", { name: "work" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await primary.getByRole("link", { name: "writing" }).click();
  await expect(browser).toHaveURL("/writing");
  await expect(
    screen.getByRole("heading", { name: "writing", level: 1 }),
  ).toBeVisible();
  if (narrow)
    await screen.getByRole("button", { name: "toggle navigation" }).click();
  await expect(primary.getByRole("link", { name: "writing" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("a published article is discoverable from writing", async ({
  app,
  screen,
  browser,
}) => {
  await app.open("/writing");
  await screen
    .getByRole("link", { name: /awareness is really alpha/i })
    .click();

  await expect(browser).toHaveURL("/writing/awareness-is-alpha");
  await expect(
    screen.getByRole("heading", {
      name: "awareness is really alpha",
      level: 1,
    }),
  ).toBeVisible();
  await expect(screen.getByRole("link", { name: "all writing" })).toBeVisible();
});

test("the writing list keeps its waves after an article closes", async ({
  app,
  screen,
  browser,
}) => {
  const waves = () =>
    browser.evaluate(
      () =>
        document.querySelector<HTMLElement>(".writing-sheet > .ambient-flow")
          ?.dataset.currentReady ?? "missing",
    );
  await app.open("/writing");
  await expect.poll(waves).toBe("true");
  await screen
    .getByRole("link", { name: /awareness is really alpha/i })
    .click();
  await expect(browser).toHaveURL("/writing/awareness-is-alpha");
  await screen.getByRole("link", { name: "all writing" }).click();
  await expect(browser).toHaveURL("/writing");
  await expect.poll(waves).toBe("true");
});

test("a published project is discoverable from work", async ({
  app,
  screen,
  browser,
}) => {
  await app.open("/work");
  await screen.getByRole("link", { name: /quantercise/i }).click();

  await expect(browser).toHaveURL("/work/quantercise");
  await expect(
    screen.getByRole("heading", { name: "quantercise", level: 1 }),
  ).toBeVisible();
});

test("current portfolio content distinguishes experience from retired projects", async ({
  app,
  screen,
  browser,
}) => {
  await app.open("/work");
  await screen.getByRole("link", { name: /claudemon/i }).click();
  await expect(browser).toHaveURL("/work/claudemon");
  await expect(
    screen.getByRole("heading", { name: "claudemon", level: 1 }),
  ).toBeVisible();
  expect(await browser.evaluate(() => document.body.textContent)).toContain(
    "public JSON API",
  );

  await screen
    .getByRole("main")
    .getByRole("link", { name: "work", exact: true })
    .click();
  await screen.getByRole("link", { name: /structured ai/i }).click();
  await expect(browser).toHaveURL("/work/structured-ai");
  await expect(
    screen.getByRole("heading", { name: "structured ai", level: 1 }),
  ).toBeVisible();
  expect(
    await browser.evaluate(
      () => document.querySelector(".project-head .role")?.textContent,
    ),
  ).toBe("Full Stack Product Engineer");
  expect(
    await browser.evaluate(
      () => document.querySelector(".project-head .status")?.textContent,
    ),
  ).toContain("past experience");
  expect(
    await browser.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  expect(
    await browser.evaluate(async () => {
      const response = await fetch(
        "/writing/i-built-a-monitor-for-my-claude-code-sessions",
      );
      return response.status;
    }),
  ).toBe(404);
});

test("navigation draws the water and page reveal in one frame", async ({
  app,
  browser,
  screen,
}) => {
  for (const path of ["/", "/writing"]) {
    await app.open(path);
    if (await browser.evaluate(() => innerWidth <= 720)) return;
    await browser.evaluate(() => {
      // Layout stays still even when Chrome drops tiles of an independently
      // animated clip. Check the actual masks at the top of the page.
      document.addEventListener(
        "astro:after-swap",
        () => {
          const root = document.documentElement;
          const seen = new Set<string>();
          function sample() {
            if (!root.dataset.tide) {
              root.dataset.maskResult = [...seen].join(",") || "no wave";
              return;
            }
            const bands = document.querySelectorAll(".tide-water > i");
            const reveal = "::view-transition-new(root)";
            for (const animation of document.getAnimations()) {
              const effect = animation.effect;
              if (
                effect instanceof KeyframeEffect &&
                (effect.pseudoElement === reveal ||
                  effect.target?.matches(".tide-water > i")) &&
                effect.getKeyframes().some((frame) => "clipPath" in frame)
              )
                seen.add("independent clip");
            }
            if (
              bands.length === 5 &&
              getComputedStyle(root, reveal).clipPath.startsWith("path(") &&
              [...bands].every((band) =>
                getComputedStyle(band).clipPath.startsWith("path("),
              )
            )
              seen.add("masked");
            requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
        },
        { once: true },
      );
    });
    await screen
      .getByRole("navigation", { name: "primary" })
      .getByRole("link", { name: "work" })
      .click();
    await expect(browser).toHaveURL("/work");
    await expect
      .poll(() =>
        browser.evaluate(() => document.documentElement.dataset.maskResult),
      )
      .toBe("masked");
  }
});

test("the page stays put on both sides of the navigation wave", async ({
  app,
  browser,
  screen,
}) => {
  for (const path of ["/", "/writing"]) {
    await app.open(path);
    const narrow = await browser.evaluate(() => innerWidth <= 720);
    if (narrow) {
      await screen.getByRole("button", { name: "toggle navigation" }).click();
      await browser.evaluate(async () => {
        const nav = document.querySelector("#primary-nav")!;
        await Promise.all(
          nav.getAnimations({ subtree: true }).map((a) => a.finished),
        );
      });
    }
    await browser.evaluate(() => {
      // Give the background time to move even on a fast cache hit.
      document.addEventListener(
        "astro:before-preparation",
        (raw) => {
          const event = raw as Event & { loader: () => Promise<void> };
          const load = event.loader;
          event.loader = async () => {
            await new Promise((resolve) => setTimeout(resolve, 250));
            // The leading edge runs on the old page during a cache miss.
            // Assert the ordering instead of timing a loaded CI runner.
            if (
              !document.querySelector(".tide-water i")?.getAnimations().length
            )
              shifts.add("late wave");
            await load();
          };
        },
        { once: true },
      );
      const root = document.documentElement;
      const top = () =>
        document.querySelector("h1")!.getBoundingClientRect().top;
      const source = document.body;
      const shifts = new Set<string>();
      // A moving SVG can drag a slightly scrolled viewport in WebKit.
      scrollTo(0, 32);
      const first = top();
      let second: number | undefined;
      function frame() {
        if (source === document.body) {
          if (Math.abs(top() - first) > 1) shifts.add("outgoing");
        } else if (root.dataset.tide) {
          second ??= top();
          if (Math.abs(top() - second) > 1) shifts.add("incoming");
        } else {
          if (second === undefined || Math.abs(top() - second) > 1)
            shifts.add("handoff");
          root.dataset.waveResult = [...shifts].join(",") || "stable";
          return;
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
    await screen
      .getByRole("navigation", { name: "primary" })
      .getByRole("link", { name: "work" })
      .click();
    await expect(browser).toHaveURL("/work");
    await expect
      .poll(() =>
        browser.evaluate(() => document.documentElement.dataset.waveResult),
      )
      .toBe("stable");
  }
});

test("moving ribbons cannot scroll the work list", async ({ app, browser }) => {
  await app.open("/work");
  const drift = await browser.evaluate(async () => {
    await document.fonts.ready;
    const cover = document.querySelector("img[data-loop]")!;
    cover.scrollIntoView({ block: "center", behavior: "instant" });
    await new Promise(requestAnimationFrame);
    const start = scrollY;
    let distance = 0;
    const until = performance.now() + 500;
    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      distance = Math.max(distance, Math.abs(scrollY - start));
    }
    return distance;
  });
  expect(drift).toBeLessThanOrEqual(1);
});

test("the narrow-screen menu opens, navigates, and closes", async ({
  app,
  screen,
  browser,
}) => {
  await app.open("/");
  test.skip(
    (await browser.evaluate(() => window.innerWidth)) > 720,
    "narrow layout only",
  );

  const toggle = screen.getByRole("button", { name: "toggle navigation" });
  const primary = screen.getByRole("navigation", { name: "primary" });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(primary.getByRole("link", { name: "systems" })).toBeVisible();

  await primary.getByRole("link", { name: "systems" }).click();
  await expect(browser).toHaveURL("/systems");
  await expect(
    screen.getByRole("heading", { name: "systems", level: 1 }),
  ).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("skip navigation moves keyboard focus into content before and after a client transition", async ({
  app,
  screen,
  browser,
}) => {
  await app.open("/");
  const skip = screen.getByRole("link", {
    name: "skip to content",
    exact: true,
  });
  const main = screen.getByRole("main");
  // macOS WebKit's default Tab preference skips links. Option-Tab follows the
  // complete native link sequence, without changing focus or browser settings.
  // https://support.apple.com/guide/safari/cpsh003/mac
  const macWebKit = await browser.evaluate(() => {
    const agent = navigator.userAgent;
    return (
      agent.includes("Macintosh") &&
      agent.includes("Safari/") &&
      !/Chrome\/|Chromium\/|Edg\//.test(agent)
    );
  });
  const forwardTab = macWebKit ? "Alt+Tab" : "Tab";
  const backwardTab = macWebKit ? "Alt+Shift+Tab" : "Shift+Tab";
  await browser.keyboard.press(forwardTab);
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  expect(
    await browser.evaluate(() => {
      const link = document.querySelector<HTMLAnchorElement>(".skip-link")!;
      const box = link.getBoundingClientRect();
      return (
        getComputedStyle(link).clipPath === "none" &&
        box.top >= 0 &&
        box.left >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= innerHeight &&
        document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        ) === link
      );
    }),
  ).toBe(true);
  await browser.keyboard.press("Enter");
  await expect(main).toBeFocused();
  await browser.keyboard.press(forwardTab);
  expect(
    await browser.evaluate(() =>
      document.querySelector("main")!.contains(document.activeElement),
    ),
  ).toBe(true);

  const timeOrigin = await browser.evaluate(() => performance.timeOrigin);
  const work = screen
    .getByRole("navigation", { name: "primary" })
    .getByRole("link", { name: "work", exact: true });
  if (await browser.evaluate(() => innerWidth <= 720)) {
    const toggle = screen.getByRole("button", { name: "toggle navigation" });
    await toggle.press("Enter");
    await browser.keyboard.press(forwardTab);
    await expect(work).toBeFocused();
    await browser.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.press("Enter");
  }
  await work.click();
  await expect(browser).toHaveURL("/work");
  await expect(
    screen.getByRole("heading", { name: "work", level: 1 }),
  ).toBeVisible();
  expect(await browser.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
  // The persisted home link is the first navigation control. Moving back one
  // tab stop must reach the new page's skip link after the document swap.
  await screen
    .getByRole("banner")
    .getByRole("link", { name: "home", exact: true })
    .press(backwardTab);
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await browser.keyboard.press("Enter");
  await expect(main).toBeFocused();
  await browser.keyboard.press(forwardTab);
  expect(
    await browser.evaluate(() =>
      document.querySelector("main")!.contains(document.activeElement),
    ),
  ).toBe(true);
});

test("pages and long code blocks retain native scroll indicators and scrolling", async ({
  app,
  browser,
}) => {
  await app.open("/writing/awareness-is-alpha");
  expect(
    await browser.evaluate(() => {
      const body = document.querySelector<HTMLElement>(".article-body")!;
      // Exercise the real article code-block styles with deterministic overflow;
      // the fixture lives only in this browser document, never in CMS content.
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = "long_code_fixture_".repeat(120);
      pre.append(code);
      body.append(pre);
      const scrollable = (element: Element) => {
        const style = getComputedStyle(element);
        const scrollbar = getComputedStyle(element, "::-webkit-scrollbar");
        return (
          style.scrollbarWidth !== "none" &&
          scrollbar.display !== "none" &&
          scrollbar.width !== "0px" &&
          scrollbar.height !== "0px"
        );
      };
      pre.scrollLeft = 80;
      window.scrollTo(0, 100);
      const result =
        scrollable(document.documentElement) &&
        scrollable(document.body) &&
        scrollable(pre) &&
        getComputedStyle(pre).overflowX === "auto" &&
        pre.scrollWidth > pre.clientWidth &&
        pre.scrollLeft > 0 &&
        window.scrollY > 0;
      pre.remove();
      return result;
    }),
  ).toBe(true);
});

test("an article's authored source is exposed beside its introduction", async ({
  app,
  screen,
}) => {
  await app.open("/writing/saturdays-are-for-claude-code");
  const source = screen.getByRole("link", {
    name: "source (opens in new tab)",
    exact: true,
  });
  await expect(source).toBeVisible();
  await expect(source).toHaveAttribute(
    "href",
    "https://www.businessinsider.com/ai-usage-limits-causing-some-to-restructure-their-workday-2026-4",
  );
  await expect(source).toHaveAttribute("target", "_blank");
  await expect(source).toHaveAttribute("rel", "noopener noreferrer");
});

test("a page is complete as it opens, with nothing fading or sliding in", async ({
  app,
  browser,
}) => {
  for (const path of ["/", "/work", "/work/structured-ai", "/writing"]) {
    await app.open(path);
    // Finished CSS animations that hold their last frame are still listed.
    expect(
      await browser.evaluate(() =>
        document
          .getAnimations()
          .filter(
            (animation) =>
              animation.timeline === document.timeline &&
              animation.effect instanceof KeyframeEffect &&
              animation.effect.target?.closest("main, header") &&
              animation.effect
                .getKeyframes()
                .some((frame) => "opacity" in frame || "transform" in frame),
          )
          .map((animation) => (animation as CSSAnimation).animationName),
      ),
    ).toEqual([]);
  }
});

test("the footer holds every looping cover still, and remembers", async ({
  app,
  screen,
  browser,
}) => {
  const state = () =>
    browser.evaluate(() => {
      const covers = [
        ...document.querySelectorAll<HTMLImageElement>("img[data-loop]"),
      ];
      if (!covers.length) return "missing";
      const paused = covers.filter(({ src }) =>
        src.startsWith("data:")
          ? src.includes("@media(min-width:0)")
          : src.endsWith(".still.svg"),
      );
      if (!paused.length) return "moving";
      return paused.length === covers.length ? "still" : "mixed";
    });
  await app.open("/work");
  await expect.poll(state).toBe("moving");
  await screen.getByRole("button", { name: "pause covers" }).click();
  await expect.poll(state).toBe("still");
  await app.open("/");
  await expect.poll(state).toBe("still");
  await screen.getByRole("button", { name: "play covers" }).click();
  await expect.poll(state).toBe("moving");
  await app.open("/work");
  await expect.poll(state).toBe("moving");
});
