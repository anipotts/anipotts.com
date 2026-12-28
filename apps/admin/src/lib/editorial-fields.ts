import type { EditorialRecord } from "@anipotts/content/editorial/record";
import { featuredCardDefaults } from "@anipotts/content/public/featured-card";
import {
  navItems,
  siteConfig,
  siteLinks,
  footerProfileDefaults,
} from "@anipotts/content/public/site-config";
import {
  HOME_SECTION_NAMES,
  homeSectionOrder,
  type HomeSectionId,
} from "./home-sections";
import { workflowSteps } from "./workflow-steps";
export type EditorialField = {
  label: string;
  defaultValue?: string;
  /** Starts a titled section with this field. */
  group?: string;
  /** The homepage section it belongs to. */
  section?: HomeSectionId;
  /** Shown on every page of the site, so it is out of the way. */
  shared?: boolean;
  /** One short line of text, which can share a row with the next one. */
  short?: boolean;
  path: string[];
  rich?: boolean;
  /** Explicit per-field markdown marker for source-preserving rich edits. */
  formatPath?: string[];
  /** Legacy homepage mentions belong only to the field that opts into them. */
  mentionKeysPath?: string[];
  /** A web address, completed when it is typed without its scheme. */
  link?: boolean;
  /** Clearing it removes it, rather than leaving an empty one. */
  optional?: boolean;
  /** Shown while the field is empty. */
  placeholder?: string;
  /** Visible characters the field allows; its counter shows near the end. */
  limit?: number;
};
/** Whether the draft holds something at a path. */
const hasAt = (data: unknown, path: string[]) =>
  path.reduce<unknown>(
    (value, key) =>
      value && typeof value === "object"
        ? (value as Record<string, unknown>)[key]
        : undefined,
    data,
  ) !== undefined;
/** "Instagram", without the handle its tooltip on the site carries. */
const linkName = (title: string) => title.replace(/ \(.*/u, "");
/** The site's own words, on every page. They live in the homepage's record. */
const sharedFields: EditorialField[] = [
  ...navItems.map((item, index) => ({
    label: `${item.name[0]!.toUpperCase()}${item.name.slice(1)} navigation label`,
    path: ["site_settings", "navigation", item.name],
    defaultValue: item.name,
    short: true,
    ...(index === 0 ? { group: "Navigation" } : {}),
  })),
  {
    label: "Footer prompt",
    path: ["site_settings", "footer", "prompt"],
    defaultValue: "have a question?",
    group: "Footer",
  },
  ...Object.entries(footerProfileDefaults).flatMap(([key, link]) => [
    {
      label: `${linkName(link.title)} label`,
      path: ["site_settings", "footer", "profiles", key, "label"],
      defaultValue: link.label,
      short: true,
    },
    {
      label: `${linkName(link.title)} link`,
      path: ["site_settings", "footer", "profiles", key, "href"],
      defaultValue: link.href,
      short: true,
      link: true,
    },
  ]),
  {
    label: "RSS label",
    path: ["site_settings", "footer", "rss_label"],
    defaultValue: siteLinks.rss.label,
    short: true,
  },
  {
    label: "Admin link label",
    path: ["site_settings", "footer", "admin_label"],
    defaultValue: siteLinks.admin.label,
    short: true,
  },
  {
    label: "Homepage search title",
    path: ["site_settings", "seo", "homepage_title"],
    defaultValue: siteConfig.homepageTitle,
    group: "Search and feeds",
  },
  {
    label: "Homepage search description",
    path: ["site_settings", "seo", "description"],
    defaultValue: siteConfig.description,
  },
  {
    label: "Search title suffix",
    path: ["site_settings", "seo", "title_suffix"],
    defaultValue: siteConfig.displayName,
  },
  {
    label: "Feed description",
    path: ["site_settings", "seo", "feed_description"],
    defaultValue: siteConfig.feedDescription,
  },
].map((field) => ({ ...field, shared: true }));
/** The homepage's featured card. Its logo and switch come with its title. */
const featuredFields: EditorialField[] = [
  {
    label: "Card title",
    path: ["featured", "title"],
    defaultValue: featuredCardDefaults.title,
    group: "Featured card",
  },
  {
    label: "Card text",
    path: ["featured", "copy"],
    defaultValue: featuredCardDefaults.copy,
    placeholder: "What it is, in a line",
  },
  {
    label: "Card link text",
    path: ["featured", "link_label"],
    defaultValue: featuredCardDefaults.link_label,
    short: true,
  },
  {
    label: "Card link",
    path: ["featured", "link_href"],
    defaultValue: featuredCardDefaults.link_href,
    short: true,
    link: true,
  },
];
export function editorialFields(
  record: EditorialRecord,
  data?: unknown,
): EditorialField[] {
  if (record.kind === "writing")
    return [
      { label: "Title", path: ["title"] },
      {
        label: "Subtitle",
        path: ["summary"],
        rich: true,
        placeholder: "What it’s about, in a line",
      },
      { label: "Opening note", path: ["opening"] },
    ];
  if (record.kind === "work") {
    const fields: EditorialField[] = [
      { label: "Title", path: ["title"] },
      {
        label: "Summary",
        path: ["card_copy"],
        rich: true,
        limit: 180,
        placeholder: "What it is, in a line",
      },
      {
        label: "Search description",
        path: ["description"],
        rich: true,
        placeholder: "More about it, for search results",
      },
    ];
    const content =
      data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    for (const name of ["story", "technical"] as const) {
      const sections = content[name];
      if (!Array.isArray(sections)) continue;
      sections.forEach((section: unknown, index: number) => {
        if (!section || typeof section !== "object") return;
        const entry = section as Record<string, unknown>;
        const prefix = `${name === "story" ? "Story" : "Technical section"} ${index + 1}`;
        fields.push({
          label: `${prefix} heading`,
          path: [name, String(index), "title"],
        });
        if (name === "technical")
          fields.push({
            label: `${prefix} text`,
            path: [name, String(index), "content"],
            rich: true,
          });
        else if (Array.isArray(entry.paragraphs))
          entry.paragraphs.forEach(
            (paragraph: unknown, paragraphIndex: number) => {
              if (typeof paragraph === "string")
                fields.push({
                  label: `${prefix}, paragraph ${paragraphIndex + 1}`,
                  path: [
                    name,
                    String(index),
                    "paragraphs",
                    String(paragraphIndex),
                  ],
                  rich: true,
                });
            },
          );
      });
    }
    return fields;
  }
  if (record.id === "home") {
    const intro: EditorialField[] = [
      { label: "Heading", path: ["sections", "intro", "heading"] },
      {
        label: "Subheading",
        path: ["sections", "intro", "subheading"],
        formatPath: ["sections", "intro", "subheading_format"],
        mentionKeysPath: ["sections", "intro", "mention_keys"],
        rich: true,
      },
      {
        label: "Shorter, for phones",
        path: ["sections", "intro", "subheading_compact"],
        formatPath: ["sections", "intro", "subheading_compact_format"],
        rich: true,
      },
    ];
    const list = (id: HomeSectionId): EditorialField[] => [
      {
        label: `${HOME_SECTION_NAMES[id]} section label`,
        path: ["sections", id, "label"],
        short: true,
      },
      // The website says "view all" where a section has no link of its own.
      ...(hasAt(data, ["sections", id, "links", "0"])
        ? [
            {
              label: `${HOME_SECTION_NAMES[id]} link text`,
              path: ["sections", id, "links", "0", "label"],
              short: true,
            },
          ]
        : []),
    ];
    // In the order the page draws them.
    const sections = homeSectionOrder(data).flatMap((id) => [
      ...(id === "intro" ? intro : list(id)).map((field, index) => ({
        ...field,
        section: id,
        ...(index === 0 ? { group: HOME_SECTION_NAMES[id] } : {}),
      })),
      ...(id === "intro" ? featuredFields : []),
    ]);
    return [...sections, ...sharedFields];
  }
  const fields: EditorialField[] = [
    { label: "Heading", path: ["hero_title"] },
    { label: "Introduction", path: ["hero_summary"], rich: true },
    {
      label: "Shorter, for phones",
      path: ["hero_summary_compact"],
      rich: true,
    },
    { label: "Search title", path: ["title"] },
    { label: "Search description", path: ["description"] },
  ];
  // The page shows these above its projects, so they come before search text.
  // It finds each by id, whatever their order.
  if (record.id === "work") {
    const buckets = (data as { buckets?: unknown } | undefined)?.buckets;
    const ids = Array.isArray(buckets)
      ? buckets.map((bucket: { id?: unknown } | null) => bucket?.id)
      : [];
    for (const [id, name] of [
      ["experience", "Experience"],
      ["selected", "Selected projects"],
      ["archive", "Archive"],
    ] as const)
      if (ids.includes(id))
        fields.splice(-2, 0, {
          label: `${name} section label`,
          path: ["buckets", String(ids.indexOf(id)), "label"],
        });
  }
  // In the page's order too: introduction, steps, the loop back, closing text.
  if (record.id === "systems") {
    // Four until the page is read, which is what it has held so far.
    const steps = data ? workflowSteps(data) : Array.from({ length: 4 });
    fields.splice(
      -2,
      0,
      {
        label: "Workflow introduction",
        path: ["workflow", "intro"],
        rich: true,
      },
      ...steps.flatMap((_, i) => [
        {
          label: `Step ${i + 1} label`,
          path: ["workflow", "steps", String(i), "label"],
        },
        {
          label: `Step ${i + 1} detail`,
          path: ["workflow", "steps", String(i), "detail"],
          rich: true,
        },
      ]),
      { label: "Feedback note", path: ["workflow", "feedback"], rich: true },
      {
        label: "Workflow closing text",
        path: ["workflow", "outro"],
        rich: true,
        optional: true,
      },
    );
  }
  return fields;
}
