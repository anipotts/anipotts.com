import React, {
  useId,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react";
import { WIKI_KINDS, type WikiSummary } from "../../lib/private-reader-wiki";
import {
  exactWikiTitle,
  markWikiWords,
  matchWikiTitles,
  type WikiTitleIndex,
} from "../../lib/wiki-search";
import { WIKI_KIND_ICONS } from "./kinds";
import "./search.css";

/** Text with the words a query names marked. */
export function WikiMarks({ text, query }: { text: string; query: string }) {
  return markWikiWords(text, query).map((run, index) =>
    run.hit ? (
      <mark key={index} className="wiki-search-mark">
        {run.text}
      </mark>
    ) : (
      <React.Fragment key={index}>{run.text}</React.Fragment>
    ),
  );
}

/** A field that finds an article by name as it is typed. */
export function WikiCombobox({
  label,
  placeholder,
  index,
  value,
  onValue,
  onPick,
  onSubmit,
  suggests = true,
  submitLabel,
  shortcut,
  limit = 7,
  inputRef,
}: {
  label: string;
  placeholder: string;
  index: WikiTitleIndex;
  value: string;
  onValue: (value: string) => void;
  onPick: (article: WikiSummary) => void;
  /** Enter with no article to open, and the last row when it has a label. */
  onSubmit?: () => void;
  suggests?: boolean;
  submitLabel?: ReactNode;
  shortcut?: string;
  limit?: number;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const own = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = open && suggests ? matchWikiTitles(index, value, limit) : [];
  const hasSubmit = Boolean(submitLabel && value.trim());
  const count = matches.length + (hasSubmit ? 1 : 0);
  const shown = open && suggests && Boolean(value.trim()) && count > 0;
  const current = shown && active < count ? active : -1;
  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const choose = (at: number) => {
    const match = matches[at];
    close();
    if (match) onPick(match.article);
    else onSubmit?.();
  };
  const optionProps = (at: number) => ({
    id: `${id}-${at}`,
    role: "option",
    "aria-selected": at === current,
    // The field keeps its focus, and so its keyboard, through a click.
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onMouseMove: () => at !== current && setActive(at),
    onClick: () => choose(at),
  });
  return (
    <div
      className="wiki-search-box"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <div className="wiki-search-field">
        <MagnifyingGlassIcon weight="regular" aria-hidden="true" />
        <input
          ref={(node) => {
            own.current = node;
            if (typeof inputRef === "function") inputRef(node);
            else if (inputRef) inputRef.current = node;
          }}
          type="text"
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={shown ? `${id}-list` : undefined}
          aria-activedescendant={current >= 0 ? `${id}-${current}` : undefined}
          aria-keyshortcuts={shortcut}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          maxLength={200}
          placeholder={placeholder}
          value={value}
          onChange={(event) => {
            onValue(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (!suggests || !value.trim()) return;
              event.preventDefault();
              setOpen(true);
              if (!shown) {
                setActive(0);
                return;
              }
              const step = event.key === "ArrowDown" ? 1 : -1;
              setActive(
                current < 0
                  ? step > 0
                    ? 0
                    : count - 1
                  : (current + step + count) % count,
              );
            } else if (event.key === "Enter") {
              if (!value.trim()) return;
              event.preventDefault();
              // With nowhere else to go, the best match is the answer.
              const exact = suggests
                ? (exactWikiTitle(index, value) ??
                  (onSubmit
                    ? null
                    : matchWikiTitles(index, value, 1)[0]?.article))
                : null;
              if (current >= 0) choose(current);
              else if (exact) {
                close();
                onPick(exact);
              } else {
                close();
                onSubmit?.();
              }
            } else if (event.key === "Escape" && (shown || value)) {
              event.preventDefault();
              event.stopPropagation();
              if (shown) close();
              else onValue("");
            }
          }}
        />
        {value ? (
          <button
            type="button"
            className="wiki-search-clear"
            aria-label="Clear search"
            title="Clear search"
            onClick={() => {
              onValue("");
              own.current?.focus();
            }}
          >
            <XIcon weight="regular" aria-hidden="true" />
          </button>
        ) : (
          shortcut && <kbd aria-hidden="true">{shortcut}</kbd>
        )}
      </div>
      {shown && (
        <div
          className="wiki-search-list"
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
        >
          {matches.map(({ article, alias }, at) => {
            const Glyph = WIKI_KIND_ICONS[article.kind];
            return (
              <div
                key={article.slug}
                className="wiki-search-option"
                {...optionProps(at)}
              >
                <Glyph weight="regular" aria-hidden="true" />
                <span className="wiki-search-option-title">
                  <WikiMarks text={article.title} query={value} />
                  {alias && (
                    <span className="wiki-search-alias">
                      {" "}
                      <WikiMarks text={alias} query={value} />
                    </span>
                  )}
                </span>
                <span className="wiki-search-option-kind">
                  {WIKI_KINDS[article.kind].one}
                </span>
                <span className="wiki-search-option-about">
                  <WikiMarks text={article.description} query={value} />
                </span>
              </div>
            );
          })}
          {hasSubmit && (
            <div
              className="wiki-search-option wiki-search-option-all"
              {...optionProps(matches.length)}
            >
              <MagnifyingGlassIcon weight="regular" aria-hidden="true" />
              <span className="wiki-search-option-title">{submitLabel}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
