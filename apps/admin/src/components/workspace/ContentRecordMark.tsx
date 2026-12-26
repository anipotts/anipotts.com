import { publicSiteUrl } from "../../lib/public-site-url";
import React from "react";
import {
  projectMark,
  ownedProjectArtwork,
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
/** One project identity renderer for library rows and other catalog surfaces. */
export function ContentRecordMark({
  record,
  className,
  siteUrl = publicSiteUrl,
  preferOfficialArtwork = false,
}: {
  record: Pick<CatalogRecord, "id" | "href" | "projectIdentity">;
  className?: string;
  siteUrl?: string;
  /** Activity uses known provider marks when a project only stores a glyph. */
  preferOfficialArtwork?: boolean;
}) {
  const id = record.id ?? record.href.split("?")[0].split("/").at(-1);
  const identity = record.projectIdentity;
  const configuredArtwork =
    ownedProjectArtwork(identity?.logo_src) ??
    projectMediaPreview(identity?.logo_src, siteUrl);
  const artwork =
    configuredArtwork ??
    (!identity ||
    (preferOfficialArtwork && identity.icon && identity.logo_src === undefined)
      ? projectMark(id)
      : null);
  if (artwork)
    return (
      <BrandTile
        id={id}
        artwork={artwork}
        artworkTone={configuredArtwork ? identity?.logo_tone : undefined}
        className={className}
      />
    );
  const configuredGlyph = (
    {
      briefcase: BriefcaseIcon,
      "chart-line-up": ChartLineUpIcon,
      "desktop-tower": DesktopTowerIcon,
      "hard-drives": HardDrivesIcon,
      "book-open-text": BookOpenTextIcon,
      waveform: WaveformIcon,
      activity: ActivityIcon,
    } as Record<string, Icon>
  )[identity?.icon ?? ""];
  const Glyph =
    configuredGlyph ??
    (id === "options-pricing-sensitivity"
      ? ChartLineUpIcon
      : id === "range-media-partners" || id === "saeshify"
        ? WaveformIcon
        : BriefcaseIcon);
  return <BrandTile glyph={Glyph} className={className} />;
}
