/** A row's lead cell. */
import React, { type ReactNode } from "react";
import { useTooltip } from "@astryxdesign/core/Tooltip";
import { Text } from "@astryxdesign/core/Text";
import type { Icon } from "@phosphor-icons/react";
import { WordSafeText } from "./cells";
import { Withheld } from "./still";

/** A title that ends in an ellipsis, keeping `keep` (its end, ", ap-mini")
 * whole. With `wrap`, a title too long for its
 * column wraps at a space onto a second line instead, so no word is ever
 * cut; `keep` stays on the line of the word before it. */
export function TitleText({
  title,
  keep,
  wrap = false,
  className = "workspace-row-title",
}: {
  title: string;
  keep?: string;
  wrap?: boolean;
  className?: string;
}) {
  const wraps = wrap ? "" : undefined;
  if (!keep || !title.endsWith(keep) || keep === title)
    return (
      <span className={className} data-wrap={wraps}>
        {title}
      </span>
    );
  return (
    <span className={className} data-keep="" data-wrap={wraps}>
      <span className="workspace-title-base">
        {title.slice(0, -keep.length)}
      </span>
      <span className="workspace-title-keep">{keep}</span>
    </span>
  );
}

/**
 * A row's lead cell: the mark tile and the title. A table with `phoneDetails`
 * adds line 2 on a phone, `mobile` then `secondary`: only what adds
 * information there.
 *
 * `mark` fills the tile: a BrandTile, or any node sized to the slot. The slot
 * sets `--row-mark-size` (24px, 28px at compact), `--row-mark-glyph` and
 * `--row-mark-radius`, and paints the neutral fill a full-bleed app icon
 * covers. Without a mark, `icon` draws a Phosphor glyph in the same tile.
 */
export function RowTitle({
  icon: Glyph,
  mark,
  kind,
  title,
  keep,
  href,
  onSelect,
  isPressed,
  expanded,
  controls,
  secondary,
  mobile,
  external = false,
  linkLabel,
  tooltip,
  anchorId,
  titleIndicator,
  tooltipOnFocus = false,
  wrap = true,
  withheld = false,
}: {
  icon?: Icon;
  mark?: ReactNode;
  /** The row's kind, as the tile's tooltip and for assistive technology. */
  kind: string;
  title: string;
  /** The end of `title` that never truncates, such as ", ap-mini" on a name
   * two hosts share: the rest of the title gives way first. */
  keep?: string;
  /** The row's destination. The whole row opens it; the link itself wraps
   * only the title text. */
  href?: string;
  /** Opens the row in place. With an href, a plain click opens in place and
   * a modified click (new tab) follows the link. */
  onSelect?: (trigger: HTMLElement) => void;
  isPressed?: boolean;
  expanded?: boolean;
  controls?: string;
  /** Line 2, after `mobile`. */
  secondary?: ReactNode;
  /** Line 2 on a phone: a non-default state, a reason. */
  mobile?: ReactNode;
  /** The destination is outside admin: it opens in a new tab. */
  external?: boolean;
  /** The link's accessible name when it differs from the title. */
  linkLabel?: string;
  /** Extra detail on hover, kept out of the row so rows stay short. */
  tooltip?: string;
  /** An id for the row, so other pages can link to it. */
  anchorId?: string;
  /** Compact, non-wrapping evidence beside the title. */
  titleIndicator?: ReactNode;
  tooltipOnFocus?: boolean;
  /** A title too long for its column wraps at a space rather than ending
   * in an ellipsis (TitleText), so no word is ever cut; on by default. */
  wrap?: boolean;
  /** Draws a still bar for the title, which must then name nothing private:
   * assistive technology still reads it. */
  withheld?: boolean;
}) {
  const titleTooltip = useTooltip({
    delay: 300,
    placement: "above",
    isEnabled: tooltipOnFocus,
  });
  const select = onSelect
    ? (event: React.MouseEvent<HTMLElement>) => {
        if (
          href &&
          (event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0)
        )
          return;
        event.preventDefault();
        onSelect(event.currentTarget);
      }
    : undefined;
  const label = (
    <>
      {withheld ? (
        <Withheld size="title" label={title} />
      ) : (
        <TitleText title={title} keep={keep} wrap={wrap} />
      )}
      {titleIndicator}
    </>
  );
  return (
    <div className="workspace-row" id={anchorId}>
      {(mark || Glyph) && (
        <span className="workspace-row-mark" title={kind}>
          {mark ?? (Glyph && <Glyph weight="regular" aria-hidden="true" />)}
          <span className="sr-only">{kind}</span>
        </span>
      )}
      <div className="workspace-row-body">
        <div className="workspace-row-line">
          {href ? (
            <a
              href={href}
              className="workspace-row-link"
              data-row-link=""
              target={external ? "_blank" : undefined}
              rel={external ? "noopener noreferrer" : undefined}
              referrerPolicy={external ? "no-referrer" : undefined}
              aria-label={linkLabel}
              title={tooltipOnFocus ? undefined : tooltip}
              ref={titleTooltip.ref}
              aria-describedby={titleTooltip.describedBy}
              onClick={select}
              aria-current={onSelect && isPressed ? "true" : undefined}
              aria-controls={controls}
            >
              {label}
            </a>
          ) : onSelect ? (
            <button
              type="button"
              className="workspace-row-link"
              data-row-link=""
              title={tooltipOnFocus ? undefined : tooltip}
              ref={titleTooltip.ref}
              aria-describedby={titleTooltip.describedBy}
              onClick={select}
              aria-pressed={isPressed}
              aria-expanded={expanded}
              aria-controls={controls}
            >
              {label}
            </button>
          ) : (
            <span className="workspace-row-text" title={tooltip}>
              {label}
            </span>
          )}
          {titleTooltip.renderTooltip(
            <Text type="supporting" style={{ color: "inherit" }}>
              {tooltip}
            </Text>,
          )}
        </div>
        {(secondary || mobile) && (
          <div
            className="workspace-row-meta"
            data-compact-only={secondary ? undefined : "true"}
          >
            {mobile && <span className="workspace-row-detail">{mobile}</span>}
            {secondary && (
              <Text
                type="supporting"
                color="secondary"
                className="workspace-row-secondary"
              >
                {typeof secondary === "string" ? (
                  <WordSafeText title={secondary}>{secondary}</WordSafeText>
                ) : (
                  secondary
                )}
              </Text>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
