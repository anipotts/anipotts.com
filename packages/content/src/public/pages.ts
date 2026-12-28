import { z } from "zod";
import { siteSettingsSchema } from "./site.js";
import { publicSlugSchema } from "./schema.js";
import { workflowProviders } from "./providers.js";
import {
  safeContentLinkUrl,
  safeHomepageAssetUrl,
  safeHttpsUrl,
} from "./urls.js";

const text = z.string().min(1);
const contentLink = text.refine(safeContentLinkUrl, {
  message: "Use an internal path, #anchor, or HTTPS URL without credentials",
});
const link = z.object({ label: text, href: contentLink });
const section = z.object({
  visible: z.boolean(),
  label: text,
  heading: z.string(),
  subheading: text.optional(),
  subheading_format: z.literal("markdown").optional(),
  subheading_compact: z.string().optional(),
  subheading_compact_format: z.literal("markdown").optional(),
  mention_keys: z.array(text).optional(),
  links: z.array(link).optional(),
  limit: z.number().int().positive().optional(),
  view_all: contentLink.optional(),
  writing_slugs: z.array(publicSlugSchema).optional(),
  project_slugs: z.array(publicSlugSchema).optional(),
});

export const homepageMentionSchema = z.object({
  label: text,
  href: contentLink.optional(),
  logoSrc: text
    .refine(safeHomepageAssetUrl, "Use a local asset path under /images/")
    .optional(),
  logoAlt: text.optional(),
  logoTone: z.enum(["native", "white"]).optional(),
  logoShape: z.enum(["square", "wide", "mark", "large"]).optional(),
  visualLabel: text.optional(),
  visualPrefix: text.optional(),
  visualSuffix: text.optional(),
  presentation: z.enum(["brand", "facet"]).optional(),
});

/** Every field falls back to `featuredCardDefaults`. */
const featuredCardSchema = z.object({
  visible: z.boolean().optional(),
  logo_src: z
    .string()
    .refine(
      (src) => src === "" || safeHomepageAssetUrl(src),
      "Use a local asset path under /images/",
    )
    .optional(),
  logo_alt: text.optional(),
  logo_tone: z.enum(["default", "adaptive"]).optional(),
  title: text.optional(),
  copy: z.string().optional(),
  link_label: text.optional(),
  link_href: z
    .string()
    .refine((href) => href === "" || safeContentLinkUrl(href), {
      message:
        "Use an internal path, #anchor, or HTTPS URL without credentials",
    })
    .optional(),
});

export const homepageSchema = z
  .object({
    site_settings: siteSettingsSchema.optional(),
    featured: featuredCardSchema.optional(),
    sections: z.object({
      intro: section.extend({ subheading: text }),
      past_work: section,
      latest_thoughts: section,
    }),
    section_order: z.array(z.enum(["intro", "past_work", "latest_thoughts"])),
    mentions: z.record(z.string(), homepageMentionSchema),
  })
  .superRefine((home, ctx) => {
    for (const key of home.sections.intro.mention_keys ?? []) {
      if (!home.mentions[key])
        ctx.addIssue({
          code: "custom",
          message: `Unknown homepage mention: ${key}`,
        });
    }
  });

export const listingPageSchema = z.object({
  title: text,
  description: text,
  hero_title: text,
  hero_summary: text,
  hero_summary_compact: z.string().optional(),
  section_label: text.optional(),
});

export const workPageSchema = listingPageSchema.extend({
  buckets: z
    .array(
      z.object({
        id: z.enum(["experience", "selected", "archive"]),
        label: text,
        note: text,
        project_slugs: z.array(publicSlugSchema).optional(),
      }),
    )
    .length(3),
});

const providerId = text.refine(
  (id) => Object.hasOwn(workflowProviders, id),
  "Unknown workflow provider",
);
export const systemsPageSchema = listingPageSchema.extend({
  workflow: z.object({
    intro: text,
    outro: text.optional(),
    sources: z.array(providerId).min(1),
    steps: z
      .array(
        z.object({
          id: text,
          label: text,
          detail: text,
          marks: z.array(providerId),
        }),
      )
      // The drawing on the page has room for these.
      .min(2)
      .max(5),
    feedback: text,
  }),
});

export const newsletterPageSchema = z.object({
  status: z.literal("draft").default("draft"),
  headline: text,
  deck: text,
  cta_label: text,
  success_message: text,
  error_message: text,
  footer_text: text,
  buttondown_url: text.refine(
    safeHttpsUrl,
    "Use an HTTPS URL without credentials",
  ),
  archive_label: text,
  archive_copy: text,
  archive_link_label: text,
  archive_url: contentLink,
  sender_name: text,
  sender_email: z.string().email(),
  reply_to: z.string().email(),
});

export type Homepage = z.infer<typeof homepageSchema>;
export type HomepageMention = z.infer<typeof homepageMentionSchema>;
export type SystemsPage = z.infer<typeof systemsPageSchema>;
export type ListingPage = z.infer<typeof listingPageSchema>;
export type WorkPage = z.infer<typeof workPageSchema>;
export type WorkPageBucket = WorkPage["buckets"][number];
export type NewsletterPage = z.infer<typeof newsletterPageSchema>;
