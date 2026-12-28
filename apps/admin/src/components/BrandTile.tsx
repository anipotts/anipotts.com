/**
 * The one tile every brand, app, device and fallback mark sits in: a rounded
 * square with the badge's corner radius scaled to the tile. An app plate
 * fills the tile edge to edge; a flat brand glyph gets the brand's own
 * plate, edge to edge, with the glyph in the plate's ink, so it reads as an
 * app icon, never a small mark in a grey square; a device render is the
 * icon itself, with no fill behind it. Brand artwork keeps its own colours
 * in both themes. An id the registry does not know draws the Phosphor glyph
 * for its kind on the neutral fill, so a row never loses its lead.
 *
 * Sizes are 20 (inline), 24 (desktop rows), 28 (phone rows) and 36 (an open
 * item's header). Without `size` the tile follows `--row-mark-size`, which RowTitle
 * sets for its `mark` slot. State never lives in the tile, and the tile is
 * never the tap target.
 */
import React, { type CSSProperties } from "react";
import {
  ArchiveIcon,
  ArrowsCounterClockwiseIcon,
  ArrowsLeftRightIcon,
  BrowserIcon,
  CalendarBlankIcon,
  ClockIcon,
  CloudArrowUpIcon,
  DatabaseIcon,
  DesktopTowerIcon,
  DevicesIcon,
  GaugeIcon,
  GearSixIcon,
  GitBranchIcon,
  GlobeSimpleIcon,
  HardDriveIcon,
  HeartbeatIcon,
  KeyIcon,
  PencilSimpleLineIcon,
  QuestionIcon,
  SparkleIcon,
  type Icon,
} from "@phosphor-icons/react";
import { brandMark } from "@anipotts/brand/marks";
import type { GlyphKind } from "../lib/marks";
import "./brand-tile.css";

export const TILE_GLYPHS: Readonly<Record<GlyphKind, Icon>> = {
  agenda: CalendarBlankIcon,
  backup: ArchiveIcon,
  browser: BrowserIcon,
  checkout: GitBranchIcon,
  desktop: DesktopTowerIcon,
  device: DevicesIcon,
  handoff: ArrowsLeftRightIcon,
  health: HeartbeatIcon,
  host: HardDriveIcon,
  inference: SparkleIcon,
  job: ClockIcon,
  key: KeyIcon,
  loopback: ArrowsCounterClockwiseIcon,
  sampler: GaugeIcon,
  service: GearSixIcon,
  snapshot: CloudArrowUpIcon,
  source: DatabaseIcon,
  unknown: QuestionIcon,
  web: GlobeSimpleIcon,
  writer: PencilSimpleLineIcon,
};

export type BrandTileSize = 20 | 24 | 28 | 36;

/** Whether a plate is dark (GitHub's, X's) or light: a white plate has no
 * edge on a white surface, so its glyph is drawn larger. */
export function plateTone(hex: string): "dark" | "light" {
  const value = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [value >> 16, (value >> 8) & 255, value & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 64 ? "dark" : "light";
}

export function BrandTile({
  id,
  artwork,
  artworkTone,
  artworkFit = "plate",
  kind = "unknown",
  glyph,
  size,
  label,
  className,
}: {
  /** A registry mark id. Anything else draws the glyph for `kind`. */
  id?: string | null;
  /** Existing local project artwork, emitted as a cached asset URL. */
  artwork?: string | null;
  artworkTone?: "default" | "light" | "adaptive";
  /** `free` artwork has its own outline (a mascot, an open mark), so it is
   * drawn whole: no plate behind it and no corner cut off it. `opaque`
   * artwork fills its square, so it is clipped with no plate to bleed
   * through at the corners. */
  artworkFit?: "plate" | "opaque" | "free";
  /** The Phosphor fallback when `id` has no mark. */
  kind?: GlyphKind;
  glyph?: Icon;
  /** Omit inside RowTitle's mark slot to follow `--row-mark-size`. */
  size?: BrandTileSize;
  /** The accessible name and tooltip. Omit when text beside the tile already
   * names the thing, and the tile is hidden from assistive technology. */
  label?: string;
  className?: string;
}) {
  const mark = brandMark(id);
  const style = {
    // Transparent project artwork keeps its authored dark ink readable in both themes.
    ...(artwork && artworkFit === "plate"
      ? {
          backgroundColor:
            artworkTone === "light"
              ? "light-dark(var(--color-text-primary), var(--color-background-surface))"
              : artworkTone === "adaptive"
                ? "var(--color-background-surface)"
                : "var(--color-project-artwork-plate)",
        }
      : {}),
    ...(size ? { "--brand-tile-size": `${size}px` } : {}),
    ...(mark?.plate && mark.color
      ? { "--brand-plate": mark.plate, "--brand-mark-color": mark.color }
      : {}),
  } as CSSProperties;
  const naming = label
    ? { role: "img", "aria-label": label, title: label }
    : { "aria-hidden": true as const };
  const Glyph = glyph ?? TILE_GLYPHS[kind] ?? QuestionIcon;

  return (
    <span
      className={className ? `brand-tile ${className}` : "brand-tile"}
      data-mark={mark?.id ?? kind}
      data-kind={mark?.kind}
      data-artwork-tone={artwork ? artworkTone : undefined}
      data-fit={
        artwork
          ? artworkFit === "free"
            ? "free"
            : "fill"
          : mark
            ? mark.fit
            : "glyph"
      }
      data-plate={mark?.plate ? plateTone(mark.plate) : undefined}
      style={style}
      {...naming}
    >
      {artwork ? (
        <img
          className="brand-tile-art"
          src={artwork}
          alt=""
          loading="lazy"
          decoding="async"
        />
      ) : !mark ? (
        <Glyph className="brand-tile-glyph" weight="regular" aria-hidden />
      ) : mark.art.type === "symbol" ? (
        <svg className="brand-tile-art" aria-hidden="true" focusable="false">
          <use href={mark.art.href} />
        </svg>
      ) : mark.art.type === "vector" ? (
        <img
          className="brand-tile-art"
          src={mark.art.src}
          alt=""
          loading="lazy"
          decoding="async"
        />
      ) : (
        <picture>
          <source
            type="image/webp"
            srcSet={`${mark.art.webp40} 40w, ${mark.art.webp56} 56w, ${mark.art.webp112} 112w`}
            // `auto` reads the laid-out tile, so a 20px row gets its exact 2x file.
            sizes={size ? `${size}px` : "auto, 28px"}
          />
          <img
            className="brand-tile-art"
            src={mark.art.png}
            alt=""
            loading="lazy"
            decoding="async"
          />
        </picture>
      )}
    </span>
  );
}
