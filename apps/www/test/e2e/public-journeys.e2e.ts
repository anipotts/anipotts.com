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
  const narrow = (await browser.evaluate(() => window.innerWidth)) < 600;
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

test("the narrow-screen menu opens, navigates, and closes", async ({
  app,
  screen,
  browser,
}) => {
  await app.open("/");
  test.skip(
    (await browser.evaluate(() => window.innerWidth)) > 600,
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
  if ((await browser.evaluate(() => innerWidth)) < 600)
    await screen.getByRole("button", { name: "toggle navigation" }).click();
  await screen
    .getByRole("navigation", { name: "primary" })
    .getByRole("link", { name: "work", exact: true })
    .click();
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
  const moving = () =>
    browser.evaluate(
      () =>
        [
          ...document.querySelectorAll<HTMLImageElement>("img[data-loop]"),
        ].filter((image) => image.src.includes("prefers-reduced-motion"))
          .length,
    );
  await app.open("/work");
  expect(await moving()).toBeGreaterThan(0);
  await screen.getByRole("button", { name: "pause covers" }).click();
  await expect.poll(moving).toBe(0);
  await app.open("/");
  await expect.poll(moving).toBe(0);
  await screen.getByRole("button", { name: "play covers" }).click();
  await expect.poll(moving).toBeGreaterThan(0);
});

test("a project card opens into its page and folds back into the card", async ({
  app,
  screen,
  browser,
}) => {
  const state = () =>
    browser.evaluate(() => {
      const root = document.documentElement;
      return {
        moves: root.dataset.testMoves,
        moving: "cover" in root.dataset,
        water: document.querySelectorAll(".tide-water").length,
        named: document.querySelectorAll('[style*="view-transition-name"]')
          .length,
      };
    });
  const settled = (moves: string) =>
    expect.poll(state).toEqual({ moves, moving: false, water: 0, named: 0 });

  await app.open("/work");
  await browser.evaluate(() => {
    const root = document.documentElement;
    const moves: string[] = [];
    new MutationObserver(() => {
      const move = root.dataset.cover;
      if (move && move !== moves.at(-1)) moves.push(move);
      root.dataset.testMoves = moves.join();
    }).observe(root, { attributeFilter: ["data-cover"] });
  });

  await screen.getByRole("link", { name: /structured ai/i }).click();
  await expect(browser).toHaveURL("/work/structured-ai");
  await settled("open");
  expect(
    await browser.evaluate(() => {
      const box = (selector: string) =>
        document.querySelector(selector)!.getBoundingClientRect();
      return (
        box(".project-visual .cover-frame").bottom <=
        box(".project-identity h1").top
      );
    }),
  ).toBe(true);

  await screen
    .getByRole("main")
    .getByRole("link", { name: "work", exact: true })
    .click();
  await expect(browser).toHaveURL("/work");
  await settled("open,close");
});
