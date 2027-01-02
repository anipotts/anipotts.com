import { test } from "@e2e-dev/web";
import { expect } from "e2e";

// The ordinary loopback dev preview permits these GET routes. It cannot issue
// credentials or write drafts, so this suite is safe for an anonymous runner.
test("project library search opens the project editor", async ({
  app,
  browser,
  screen,
}) => {
  await app.open("/content/projects");

  await expect(
    screen.getByRole("table", { name: "Portfolio records" }),
  ).toBeVisible();
  await expect
    .poll(
      () =>
        browser.evaluate(
          () =>
            document
              .querySelector('astro-island[component-url*="EditorialApp"]')
              ?.hasAttribute("ssr") === false,
        ),
      { timeout: 20_000 },
    )
    .toBe(true);
  const search = screen.getByRole("searchbox", { name: "Search portfolio" });
  await search.fill("chainedchat");
  const record = screen.getByRole("link", { name: /chainedchat/i });
  await expect(record).toBeVisible();
  await record.click();

  await expect(browser).toHaveURL(/\/content\/projects\/chainedchat(?:\?.*)?$/);
  await expect(
    screen.getByRole("textbox", { name: "Title", exact: true }),
  ).toBeVisible();
});

test("project library shows a real no-match state", async ({
  app,
  browser,
  screen,
}) => {
  await app.open("/content/projects");
  await expect
    .poll(
      () =>
        browser.evaluate(
          () =>
            document
              .querySelector('astro-island[component-url*="EditorialApp"]')
              ?.hasAttribute("ssr") === false,
        ),
      { timeout: 20_000 },
    )
    .toBe(true);
  // React can finish hydrating after Astro clears the island marker, which
  // resets text typed before it. Type again only when the text was lost.
  const query = "no-such-project-7f4e9a";
  const search = screen.getByRole("searchbox", { name: "Search portfolio" });
  await expect
    .poll(
      async () => {
        const page = await browser.evaluate(() => ({
          text:
            document.querySelector<HTMLInputElement>('input[type="search"]')
              ?.value ?? null,
          applied: new URLSearchParams(window.location.search).get("q"),
        }));
        if (page.text !== query) await search.fill(query);
        return page.applied;
      },
      { timeout: 20_000 },
    )
    .toBe(query);

  await expect(
    screen.getByRole("heading", { name: "No matching records" }),
  ).toBeVisible();
  await expect(
    screen.getByRole("table", { name: "Portfolio records" }),
  ).not.toBeVisible();
});

test("operations and data distinguish synthetic samples from disconnected readers", async ({
  app,
  browser,
  screen,
}) => {
  // An automated browser starts with private content hidden. These records are
  // synthetic, so choose to show them, as the owner's switch does.
  await browser.addInitScript(() =>
    localStorage.setItem("admin:hide-private", "0"),
  );
  await app.open("/observability/status?fixture=synthetic");
  await expect(screen.getByText("Sample data", { exact: true })).toBeVisible();
  // Narrow tables hide the detail column. Follow the same record link on
  // both targets and verify the detail in its accessible panel.
  await screen
    .getByRole("link", { name: "Nightly inference", exact: true })
    .click();
  const inference = screen.getByRole("region", {
    name: "Nightly inference details",
    exact: true,
  });
  await expect(inference).toBeVisible();
  await expect(inference).toContainText("Inference failed");

  await app.open("/observability/status?fixture=none");
  await expect(
    screen.getByRole("heading", { name: "Credential not issued" }),
  ).toBeVisible({ timeout: 20_000 });

  await app.open("/data/records?fixture=synthetic");
  await expect(screen.getByText("Sample data", { exact: true })).toBeVisible();
  // A record's link says its state after its name.
  await expect(
    screen.getByRole("link", {
      name: "Sample person: Robin Example Confirmed",
      exact: true,
    }),
  ).toBeVisible();

  await app.open("/data/records?fixture=none");
  // The failure is an alert above the page's own layout.
  await expect(screen.getByRole("alert")).toContainText(
    "Credential not issued",
    { timeout: 20_000 },
  );
});

test("private inventory failure offers a reload path", async ({
  app,
  screen,
}) => {
  await app.open("/content/projects?fixture=error");

  await expect(
    screen.getByText("Private drafts couldn’t be loaded"),
  ).toBeVisible();
  await expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
});
