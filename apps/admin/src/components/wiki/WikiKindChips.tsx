import type { CSSProperties } from "react";
import {
  WIKI_KIND_LIST,
  WIKI_KINDS,
  type WikiKind,
} from "../../lib/private-reader-wiki";
import { WIKI_KIND_ICONS } from "./kinds";
import "./kind-chips.css";

/** A kind's color, the same on the map and the timeline. */
export const wikiKindColor = (kind: WikiKind) =>
  ({ "--wiki-kind": `var(--wiki-kind-${kind})` }) as CSSProperties;

/** Filters by kind. Nothing picked shows everything. */
export function WikiKindChips({
  label,
  counts,
  picked,
  onPicked,
  colored = false,
}: {
  label: string;
  counts: ReadonlyMap<WikiKind, number>;
  picked: ReadonlySet<WikiKind>;
  onPicked: (picked: ReadonlySet<WikiKind>) => void;
  /** Doubles as the legend. */
  colored?: boolean;
}) {
  const kinds = WIKI_KIND_LIST.filter(
    (kind) => counts.has(kind) || picked.has(kind),
  );
  return (
    <div className="wiki-kind-chips" role="group" aria-label={label}>
      {kinds.map((kind) => {
        const Glyph = WIKI_KIND_ICONS[kind];
        return (
          <button
            key={kind}
            type="button"
            className="wiki-kind-chip"
            aria-pressed={picked.has(kind)}
            data-dim={(picked.size > 0 && !picked.has(kind)) || undefined}
            onClick={() => {
              const next = new Set(picked);
              if (!next.delete(kind)) next.add(kind);
              onPicked(next.size === kinds.length ? new Set() : next);
            }}
          >
            {colored ? (
              <span
                className="wiki-kind-dot"
                style={wikiKindColor(kind)}
                aria-hidden="true"
              />
            ) : (
              <Glyph weight="regular" aria-hidden="true" />
            )}
            {WIKI_KINDS[kind].label}
            {!colored && (
              <span className="wiki-kind-count">{counts.get(kind) ?? 0}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
