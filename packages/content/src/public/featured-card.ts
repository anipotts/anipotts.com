/** The homepage's featured card, as the homepage record stores it. */
export type FeaturedCard = {
  visible: boolean;
  /** Empty for a card without a logo. */
  logo_src: string;
  logo_alt: string;
  /** `adaptive` paints a one-color logo white on the dark theme. */
  logo_tone: "default" | "adaptive";
  title: string;
  /** Empty for a card without a line under its title. */
  copy: string;
  link_label: string;
  /** Empty for a card that opens nothing. */
  link_href: string;
};

/** What the card shows until the homepage record says otherwise. This has no
 * imports, so the editor's form stays small. */
export const featuredCardDefaults: FeaturedCard = {
  visible: true,
  logo_src: "/images/brand/business-insider-wordmark.svg",
  logo_alt: "business insider",
  logo_tone: "adaptive",
  title: "saturdays are for claude code",
  copy: "my feature in a story about coding agent usage limits",
  link_label: "read the story",
  link_href: "/writing/saturdays-are-for-claude-code",
};

export const resolveFeaturedCard = (
  card?: Partial<FeaturedCard>,
): FeaturedCard => ({ ...featuredCardDefaults, ...card });
