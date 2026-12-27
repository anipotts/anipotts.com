import { publicationSourceHash } from "@anipotts/content/editorial/publication-contract";
import type { HomeBase } from "./editorial-home-api";
import type { DirectPublicationStatus } from "./editorial-publication-status";
import { verifiedPublication } from "./publication-tracker";

/** The baseline must identify the approved public effect, not just a newer
 * timestamp. This function never receives or mutates the editable draft. */
export async function reconcilePublishedBaseline(
  job: DirectPublicationStatus,
  base: HomeBase,
): Promise<HomeBase> {
  if (
    !verifiedPublication(job) ||
    !base ||
    base.publicationId !== job.publicationId ||
    typeof base.source !== "string" ||
    (await publicationSourceHash(base.source)) !== job.sourceSha256
  )
    throw new Error("Published comparison is not confirmed");
  return base;
}
