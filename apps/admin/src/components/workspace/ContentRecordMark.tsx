import { publicSiteUrl } from "../../lib/public-site-url";
import React from "react";
import {
  ownedProjectArtwork,
  projectMark,
  projectMarkFit,
  projectMarkTone,
} from "@anipotts/brand/project-marks";
import { BrandTile } from "../BrandTile";
import {
  BriefcaseIcon,
  ChartLineUpIcon,
  DesktopTowerIcon,
  HardDrivesIcon,
  BookOpenTextIcon,
  ActivityIcon,
  type Icon,
  WaveformIcon,
} from "@phosphor-icons/react";
import { projectMediaPreview } from "../../lib/project-media-preview";
import type { CatalogRecord } from "../astryx/EditorialApp";
const GLYPHS: Readonly<Record<string, Icon>> = {
  briefcase: BriefcaseIcon,
  "chart-line-up": ChartLineUpIcon,
  "desktop-tower": DesktopTowerIcon,
  "hard-drives": HardDrivesIcon,
  "book-open-text": BookOpenTextIcon,
  waveform: WaveformIcon,
  activity: ActivityIcon,
};
/** One project identity renderer for library rows and other catalog surfaces. */
export function ContentRecordMark({
  record,
  className,
  siteUrl = publicSiteUrl,
}: {
  record: Pick<CatalogRecord, "id" | "href" | "projectIdentity">;
  className?: string;
  siteUrl?: string;
}) {
  const id = record.id ?? record.href.split("?")[0].split("/").at(-1);
  const identity = record.projectIdentity;
  const configuredArtwork =
    ownedProjectArtwork(identity?.logo_src) ??
    projectMediaPreview(identity?.logo_src, siteUrl);
  const artwork =
    configuredArtwork ??
    (!identity ||
    // A saved icon is a stand-in: the project's own mark comes first.
    (identity.icon && identity.logo_src === undefined)
      ? projectMark(id)
      : null);
  if (artwork) {
    const fit = projectMarkFit(artwork);
    return (
      <BrandTile
        id={id}
        artwork={artwork}
        artworkTone={
          // A one-ink tone would flatten artwork that fills its square.
          fit === "opaque"
            ? undefined
            : ((configuredArtwork ? identity?.logo_tone : undefined) ??
              projectMarkTone(artwork))
        }
        artworkFit={fit}
        className={className}
      />
    );
  }
  const Glyph =
    GLYPHS[identity?.icon ?? ""] ??
    (id === "options-pricing-sensitivity" ? ChartLineUpIcon : BriefcaseIcon);
  return <BrandTile glyph={Glyph} className={className} />;
}
