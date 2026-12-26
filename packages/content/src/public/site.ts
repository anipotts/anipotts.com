import { z } from "zod";
import { safeHttpsUrl } from "./urls.js";
import {
  footerProfileDefaults,
  navItems,
  siteConfig,
  siteLinks,
} from "./site-config.js";

export { footerProfileDefaults, navItems, siteConfig, siteLinks };

const settingText = z.string().trim().min(1).max(300);
const profile = z
  .object({
    label: settingText.optional(),
    href: z
      .string()
      .max(2048)
      .refine(safeHttpsUrl, "Use an HTTPS URL without credentials")
      .optional(),
  })
  .strict();
/** Optional overrides share the homepage's immutable reviewed publication.
 * Routes, icons, account identity and executable behavior remain code-owned. */
export const siteSettingsSchema = z
  .object({
    navigation: z
      .object({
        work: settingText.optional(),
        writing: settingText.optional(),
        systems: settingText.optional(),
      })
      .strict()
      .optional(),
    footer: z
      .object({
        prompt: settingText.optional(),
        rss_label: settingText.optional(),
        admin_label: settingText.optional(),
        profiles: z
          .object({
            github: profile.optional(),
            x: profile.optional(),
            linkedin: profile.optional(),
            instagram: profile.optional(),
            tiktok: profile.optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
    seo: z
      .object({
        homepage_title: settingText.optional(),
        description: z.string().trim().min(1).max(1000).optional(),
        title_suffix: settingText.optional(),
        feed_description: z.string().trim().min(1).max(1000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type SiteSettings = z.infer<typeof siteSettingsSchema>;

export function resolveSiteSettings(settings?: SiteSettings) {
  const profiles = Object.fromEntries(
    Object.entries(footerProfileDefaults).map(([key, fallback]) => {
      const override =
        settings?.footer?.profiles?.[key as keyof typeof footerProfileDefaults];
      return [
        key,
        {
          ...fallback,
          label: override?.label ?? fallback.label,
          title: override?.label ?? fallback.title,
          href: override?.href ?? fallback.href,
        },
      ];
    }),
  ) as Record<
    keyof typeof footerProfileDefaults,
    {
      label: string;
      title: string;
      href: string;
      icon: string;
    }
  >;
  return {
    navigation: navItems.map((item) => ({
      ...item,
      name: settings?.navigation?.[item.name] ?? item.name,
    })),
    footer: {
      prompt: settings?.footer?.prompt ?? "have a question?",
      rss: {
        ...siteLinks.rss,
        label: settings?.footer?.rss_label ?? siteLinks.rss.label,
        title: settings?.footer?.rss_label ?? siteLinks.rss.title,
      },
      admin: {
        ...siteLinks.admin,
        label: settings?.footer?.admin_label ?? siteLinks.admin.label,
        title: settings?.footer?.admin_label ?? siteLinks.admin.title,
      },
      profiles,
    },
    seo: {
      homepageTitle: settings?.seo?.homepage_title ?? siteConfig.homepageTitle,
      description: settings?.seo?.description ?? siteConfig.description,
      titleSuffix: settings?.seo?.title_suffix ?? siteConfig.displayName,
      feedDescription:
        settings?.seo?.feed_description ?? siteConfig.feedDescription,
    },
  };
}
