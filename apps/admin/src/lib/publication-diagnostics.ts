import { z } from "astro/zod";
import { editorialRecordSchema } from "@anipotts/content/editorial/record";
import type { SnapshotIssue } from "@anipotts/content/editorial/snapshot";

const issueSchema = z.object({
  record: z.unknown(),
  field: z
    .string()
    .max(200)
    .regex(/^[\w.-]*$/u),
  code: z.enum([
    "invalid_field",
    "invalid_source",
    "duplicate_record",
    "required_page_missing",
    "private_homepage_selection",
    "route_mismatch",
    "duplicate_slug",
    "invalid_slug",
    "unknown_project_reference",
    "featured_writing_unavailable",
    "invalid_content_reference",
    "unsupported_slug_change",
  ]),
});

/** Both persisted and browser diagnostics stay bounded and value-silent. */
export function publicationIssues(value: unknown): SnapshotIssue[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((issue) => {
    const parsed = issueSchema.safeParse(issue);
    if (!parsed.success) return [];
    const record = editorialRecordSchema
      .nullable()
      .safeParse(parsed.data.record);
    return record.success ? [{ ...parsed.data, record: record.data }] : [];
  });
}

export function publicationIssueMessage(issue: SnapshotIssue): string {
  switch (issue.code) {
    case "duplicate_slug":
      return "Something else already uses this address.";
    case "unknown_project_reference":
      return "This project no longer exists. Choose another, or remove it.";
    case "featured_writing_unavailable":
      return "The homepage shows this article. Remove it there first.";
    case "unsupported_slug_change":
      return "Change the address in the form, so the old one keeps working. Put the old one back.";
    case "route_mismatch":
      return "The address doesn’t match this project.";
    case "private_homepage_selection":
      return "A hidden project can’t be on the homepage.";
    case "required_page_missing":
      return "A page the site needs is missing.";
    default:
      return "This isn’t filled in the right way yet.";
  }
}

/** Why a publish or an unpublish stopped, in the reader's words. `retry` says
 * whether trying the same thing again can work. Codes the editor does not
 * know stay out of the interface. */
export function publicationProblem(code: unknown): {
  message: string;
  retry: boolean;
} {
  const fix = (message: string) => ({ message, retry: false });
  const again = (message: string) => ({ message, retry: true });
  switch (code) {
    case "baseline_changed":
    case "publication_base_changed":
    case "publication_conflict":
      return again("The live page changed while this was publishing.");
    case "publication_in_progress":
      return again("The last publish is still finishing.");
    case "revision_conflict":
      return again("This was edited somewhere else at the same moment.");
    case "reader_not_ready":
    case "public_reader_not_ready":
      return again("The website isn’t answering.");
    case "publication_image_missing":
    case "media_missing":
    case "media_not_found":
      return fix("One of the images is missing. Add it again.");
    case "publication_image_corrupt":
    case "media_invalid":
    case "media_hash_mismatch":
    case "invalid_publication_media":
      return fix("One of the images is damaged. Add it again.");
    case "publication_images_too_large":
    case "too_many_images":
    case "media_too_large":
    case "media_limit":
    case "snapshot_too_large":
      return fix("There are too many images, or they are too big.");
    case "verification_failed":
    case "verification_incomplete":
    case "public_content_mismatch":
      return again("The website still shows the old version.");
    case "invalid_snapshot":
    case "invalid_content":
    case "invalid_source":
      return fix("Something here isn’t filled in the right way yet.");
    case "unsupported_slug_change":
      return fix(
        "Change the address in the form, so the old one keeps working.",
      );
    case "unpublish_breaks_reference":
      return fix("Another page still links to this. Remove it there first.");
    case "unsupported_visibility_change":
      return fix("Scheduling isn’t available yet.");
    case "already_hidden":
      return fix("This is already off the website.");
    case "unpublish_unsupported":
      return fix("Pages stay on the website.");
    case "publisher_not_configured":
      return fix("Publishing is turned off here.");
    case "publication_review_upgrade_required":
      return fix("This tab is out of date. Reload it, then publish.");
    default:
      return again("The website didn’t answer.");
  }
}

/** Field paths stay in the protocol; the interface uses familiar editor labels. */
export function publicationIssueField(field: string): string {
  const selection = /^sections\.latest_thoughts\.writing_slugs\.(\d+)$/.exec(
    field,
  );
  if (selection) return `Writing selection ${Number(selection[1]) + 1}`;
  const labels: Record<string, string> = {
    title: "Title",
    summary: "Subtitle",
    slug: "Address",
    project: "Related project",
    detail_path: "Detail path",
    homepage_placement: "On the homepage",
    link_live: "Website link",
    link_repo: "Repository link",
    card_copy_compact: "Shorter summary for phones",
    card_title: "Short title for cards",
    status: "Visibility",
    public_state: "Visibility",
    published_at: "Publication date",
    body: "Article body",
    "featured.title": "Card title",
    "featured.link_label": "Card link text",
    "featured.link_href": "Card link",
    "featured.logo_alt": "What the logo shows",
    "featured.logo_src": "Featured card logo",
  };
  return labels[field] ?? field.replaceAll("_", " ").split(".").join(" / ");
}
