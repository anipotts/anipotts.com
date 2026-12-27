import type { APIRoute } from "astro";
import {
  inventoryFixture,
  loadEditorialInventory,
} from "../../../lib/editorial-inventory-server";
import { privateJson } from "../../../lib/editorial-security";
import {
  summarizeLibraries,
  type OverviewContentSnapshot,
} from "../../../lib/overview-inventory";
import { runtimeEnv } from "../../../lib/runtime-env";
import { measureServerTiming } from "../../../lib/server-timing";

/** The editorial middleware requires the verified owner and sets private headers.
 * This read hydrates independently of the overview and other workspace readers. */
export const GET: APIRoute = async ({ locals, url }) => {
  try {
    const inventory = await measureServerTiming(locals, "inventory", () =>
      loadEditorialInventory(runtimeEnv(), inventoryFixture(url), "metadata"),
    );
    return privateJson({
      libraries: summarizeLibraries(inventory.records),
      contentInventory: inventory.status,
      searchEntries: inventory.searchEntries,
    } satisfies OverviewContentSnapshot);
  } catch {
    return privateJson({ error: "inventory_unavailable" }, 503);
  }
};
