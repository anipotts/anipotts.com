import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { flushSync } from "react-dom";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  ArticleIcon,
  BriefcaseIcon,
  BrowserIcon,
  FileTextIcon,
  MagnifyingGlassIcon,
  XIcon,
  type Icon,
} from "@phosphor-icons/react";
import "./AdminSearch.css";
import "../brand-tile.css";
import { ContentRecordMark } from "../workspace/Workspace";
import {
  searchAdminResults,
  type AdminSearchResult,
} from "../../data/admin-search";
import { COMPACT_QUERY } from "../../lib/admin-sidebar";
import {
  providedSearchEntries,
  readSearchSources,
  searchEntriesVersion,
  subscribeSearchEntries,
} from "../../lib/admin-search-index";
import { staysInDocument } from "../../lib/client-routes";
import { navigateAdmin } from "../../lib/editorial-navigation";
import { useHidePrivate } from "../../lib/hide-private";
import { joinView, moveView } from "../../lib/motion";
import { handSearch, type SearchPage } from "../../lib/search-handoff";
import { wikiSpecialHref } from "../../lib/wiki-routes";
import {
  careerDestination,
  overviewDestination,
  projectsDestination,
  sidebarGroups,
  resumeDestination,
  resumeSearchEntry,
  sidebarSearchEntries,
  wikiDestination,
} from "./UnifiedSidebar";

/** A command search runs in place instead of opening a page. */
export type SearchAction = {
  id: string;
  label: string;
  icon: Icon;
  keywords?: readonly string[];
  run: () => void;
};

type Row = AdminSearchResult & {
  icon: Icon;
  what: string;
  run?: () => void;
  /** The page that carries on with the words, for a search further in. */
  hand?: SearchPage;
};

/** Each row leads with the glyph of what it opens: a destination's own
 * sidebar icon, or the kind of Content record. */
const DESTINATION_GLYPHS = new Map<string, Icon>([
  [overviewDestination.href, overviewDestination.icon],
  [projectsDestination.href, projectsDestination.icon],
  [careerDestination.href, careerDestination.icon],
  [wikiDestination.href, wikiDestination.icon],
  [resumeDestination.href, resumeDestination.icon],
  ...sidebarGroups.flatMap((group) =>
    group.items.map((item) => [item.href, item.icon] as const),
  ),
]);
const KIND_GLYPHS: Readonly<Record<string, Icon>> = {
  pages: BrowserIcon,
  writing: ArticleIcon,
  projects: BriefcaseIcon,
};
const CONTENT_KINDS: Readonly<Record<string, string>> = {
  pages: "Page",
  writing: "Article",
  projects: "Project",
};

/** What a result is and where it lives, at the end of its row: the thing
 * first, so a wiki article about a project reads as a project. */
function what(row: AdminSearchResult): string {
  switch (row.domain) {
    case "navigation":
      return row.currentFact || "Page";
    case "content":
      if (row.kind === "projects") return "Portfolio project";
      return `${CONTENT_KINDS[row.kind] ?? "Page"} in Content`;
    case "data":
      return `${row.currentFact || "Record"} in Records`;
    case "wiki":
      return `${row.kind} in Wiki`;
    case "system":
      return row.kind === "alert" ? "Alert" : "Service in Status";
  }
}

const toRow = (entry: AdminSearchResult): Row => ({
  ...entry,
  what: what(entry),
  icon:
    entry.icon ??
    DESTINATION_GLYPHS.get(entry.href) ??
    KIND_GLYPHS[entry.kind] ??
    (entry.domain === "content" ? BrowserIcon : FileTextIcon),
});

/** Starting something new is what search is opened for most, so it is first. */
const startsSomething = (row: Row) => row.id.startsWith("action:new-");

const actionRow = ({
  id,
  label,
  icon,
  keywords = [],
  run,
}: SearchAction): Row => ({
  id: `action:${id}`,
  label,
  domain: "navigation",
  kind: "action",
  currentFact: "",
  source: "admin",
  freshness: "current",
  href: "",
  keywords: [...keywords],
  what: "Action",
  icon,
  run,
});

const FURTHER: Readonly<
  Record<SearchPage, { name: string; href: string; icon: Icon }>
> = {
  records: {
    name: "records",
    href: "/data/records",
    icon: DESTINATION_GLYPHS.get("/data/records") ?? FileTextIcon,
  },
  wiki: {
    name: "wiki text",
    href: wikiSpecialHref("search"),
    icon: wikiDestination.icon,
  },
};

/** Carries the words on to a page that reads more than search knows. The row
 * is no link: another tab would open that page without them. */
const furtherRow = (page: SearchPage, words: string): Row => ({
  id: `further:${page}`,
  label: `Search ${FURTHER[page].name} for “${words}”`,
  domain: "navigation",
  kind: "further",
  currentFact: "",
  source: "admin",
  freshness: "current",
  href: "",
  keywords: [],
  what: "",
  icon: FURTHER[page].icon,
  hand: page,
});

/** The label with the starts of its words that were typed marked. */
function Matched({ label, typed }: { label: string; typed: string }) {
  const terms = typed.match(/[\p{L}\p{N}]+/gu);
  if (!terms) return label;
  // Longest first, so "wo" never marks less of a word than "work" does.
  terms.sort((a, b) => b.length - a.length);
  const starts = new RegExp(`(?<![\\p{L}\\p{N}])(${terms.join("|")})`, "giu");
  return label
    .split(starts)
    .map((part, at) => (at % 2 ? <mark key={at}>{part}</mark> : part));
}

/**
 * Admin's one search. It opens in the sidebar's place with Cmd+K, Ctrl+K or
 * the `admin:search` event (the sidebar and phone search buttons), and the
 * sheet slides over to make room (AdminSearch.css). The page beside it stays
 * live: a click on it, Escape or Cmd+K again puts the sidebar back. Phones
 * and tablets have no sidebar, so there it lies over the page as a sheet
 * with every page in it, and typing gives it the whole screen.
 *
 * It finds every sidebar destination, whatever the workspaces have provided
 * (lib/admin-search-index.ts) and the shell's actions. What is typed stays in
 * this component.
 */
export function AdminSearch({
  selected = "overview",
  knowledgeEnabled = false,
  actions = [],
  siteUrl,
}: {
  selected?: string;
  knowledgeEnabled?: boolean;
  siteUrl?: string;
  actions?: readonly SearchAction[];
}) {
  const [isOpen, setIsOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const returnFocus = useRef(false);
  // A tap on a phone asks for the pages, so the keyboard waits for the field.
  const toField = useRef(true);

  const open = useCallback((event?: Event) => {
    if (panel.current) {
      field.current?.focus({ preventScroll: true });
      field.current?.select();
      return;
    }
    opener.current = document.activeElement as HTMLElement | null;
    const compact = window.matchMedia(COMPACT_QUERY).matches;
    toField.current = !compact || !event;
    if (compact) flushSync(() => setIsOpen(true));
    else moveView(() => setIsOpen(true));
  }, []);
  const shut = useCallback(() => setIsOpen(false), []);
  const close = useCallback(() => {
    returnFocus.current = true;
    moveView(shut);
  }, [shut]);

  useLayoutEffect(() => {
    if (isOpen)
      return (toField.current ? field : panel).current?.focus({
        preventScroll: true,
      });
    if (returnFocus.current && opener.current?.isConnected)
      opener.current.focus({ preventScroll: true });
    returnFocus.current = false;
    opener.current = null;
  }, [isOpen]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey ||
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "k"
      )
        return;
      const active = document.activeElement;
      // Rich text uses the same keys for a link, and a dialog keeps its focus.
      if (active?.closest('[contenteditable="true"], [role="dialog"], dialog'))
        return;
      event.preventDefault();
      if (panel.current?.contains(active)) close();
      else open();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("admin:search", open);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("admin:search", open);
    };
  }, [open, close]);

  useEffect(() => {
    if (!isOpen) return;
    // The click still does its own work first. If that moves the screen, the
    // sidebar comes back in the same motion.
    const outside = (event: MouseEvent) => {
      if (panel.current?.contains(event.target as Node)) return;
      setTimeout(joinView(shut));
    };
    document.addEventListener("click", outside, true);
    return () => document.removeEventListener("click", outside, true);
  }, [isOpen, shut]);

  if (!isOpen) return null;
  return (
    <>
      <div className="admin-search-dim" aria-hidden="true" />
      <SearchPanel
        selected={selected}
        panel={panel}
        field={field}
        knowledgeEnabled={knowledgeEnabled}
        siteUrl={siteUrl}
        actions={actions}
        close={close}
        shut={shut}
      />
    </>
  );
}

function SearchPanel({
  selected,
  panel,
  field,
  knowledgeEnabled,
  siteUrl,
  actions,
  close,
  shut,
}: {
  selected: string;
  panel: React.RefObject<HTMLElement | null>;
  field: React.RefObject<HTMLInputElement | null>;
  knowledgeEnabled: boolean;
  siteUrl?: string;
  actions: readonly SearchAction[];
  /** Puts the sidebar back and returns focus to what opened search. */
  close: () => void;
  /** The change alone, for a motion that is already happening. */
  shut: () => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  // The row Return opens. Nothing is chosen until something is typed.
  const [at, setAt] = useState(-1);
  // Once the field is used, the phone's sheet takes the screen and keeps it.
  const [typing, setTyping] = useState(false);
  const [reading, setReading] = useState(true);
  const list = useRef<HTMLElement>(null);
  const hidePrivate = useHidePrivate();
  const version = useSyncExternalStore(
    subscribeSearchEntries,
    searchEntriesVersion,
    searchEntriesVersion,
  );
  useEffect(() => {
    let current = true;
    void readSearchSources(knowledgeEnabled && !hidePrivate)
      .catch(() => {})
      .then(() => current && setReading(false));
    return () => {
      current = false;
    };
  }, [knowledgeEnabled, hidePrivate]);

  const pages = useMemo(
    () =>
      sidebarSearchEntries
        .filter(
          (entry) => knowledgeEnabled || entry.href !== wikiDestination.href,
        )
        .map(toRow),
    [knowledgeEnabled],
  );
  const commands = useMemo(() => actions.map(actionRow), [actions]);
  const index = useMemo(
    () => [
      ...pages,
      toRow(resumeSearchEntry),
      ...providedSearchEntries(hidePrivate).map(toRow),
      ...commands,
    ],
    [pages, commands, hidePrivate, version],
  );
  const words = typed.trim();
  const groups = useMemo(() => {
    if (words)
      return [
        { name: "Best matches", rows: searchAdminResults(index, words) },
        // While private content is hidden there is nothing to search there.
        // From Content those pages load a new document, which the words, kept
        // only in memory, would not reach.
        {
          name: "Search further",
          rows: (knowledgeEnabled
            ? (["records", "wiki"] as const)
            : (["records"] as const)
          )
            .filter(
              (page) => !hidePrivate && staysInDocument(FURTHER[page].href),
            )
            .map((page) => furtherRow(page, words)),
        },
      ].filter(({ rows }) => rows.length);
    return [
      { name: "Start", rows: commands.filter(startsSomething) },
      { name: "Go to", rows: pages },
      {
        name: "Actions",
        rows: commands.filter((row) => !startsSomething(row)),
      },
    ].filter(({ rows }) => rows.length);
  }, [words, index, pages, commands, hidePrivate, knowledgeEnabled]);
  const rows = groups.flatMap((group) => group.rows);
  const unmatched = Boolean(words) && groups[0]?.name !== "Best matches";

  const chosen = Math.min(at, rows.length - 1);

  // Under the phone's sheet the page keeps its place and takes no input.
  useLayoutEffect(() => {
    const shell = document.querySelector(".editorial-workspace-shell");
    const compact = window.matchMedia(COMPACT_QUERY);
    const cover = () => shell?.toggleAttribute("inert", compact.matches);
    cover();
    compact.addEventListener("change", cover);
    return () => {
      compact.removeEventListener("change", cover);
      shell?.removeAttribute("inert");
    };
  }, []);

  useEffect(() => {
    // On a phone the keyboard covers the bottom of the screen; the list
    // scrolls in what the visual viewport leaves above it.
    const viewport = window.visualViewport;
    const element = panel.current;
    if (!viewport || !element) return;
    const fit = () =>
      element.style.setProperty(
        "--admin-search-height",
        `${Math.round(viewport.height)}px`,
      );
    fit();
    viewport.addEventListener("resize", fit);
    return () => viewport.removeEventListener("resize", fit);
  }, [panel]);

  const search = (text: string) => {
    setTyped(text);
    setAt(text.trim() ? 0 : -1);
    list.current?.scrollTo?.(0, 0);
  };
  const choose = (row: Row) => {
    if (row.run) {
      close();
      return row.run();
    }
    // The page and the sidebar arrive in one motion.
    const finish = joinView(shut);
    if (row.hand) handSearch(row.hand, words);
    navigateAdmin(row.hand ? FURTHER[row.hand].href : row.href);
    finish();
  };
  const move = (to: number) => {
    setAt(to);
    document
      .getElementById(`${id}-${to}`)
      ?.scrollIntoView?.({ block: "nearest" });
  };
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      return close();
    }
    if (event.target !== field.current || !rows.length) return;
    if (event.key === "ArrowDown") move((chosen + 1) % rows.length);
    else if (event.key === "ArrowUp")
      move(chosen <= 0 ? rows.length - 1 : chosen - 1);
    else if (event.key === "Enter" && rows[chosen]) choose(rows[chosen]);
    else return;
    event.preventDefault();
  };
  const onRowClick = (event: ReactMouseEvent, row: Row) => {
    // An unsaved draft's guard hears a link first, asks, and goes there or
    // stays (NewWriting.tsx). Search only steps aside, so it asks once.
    if (event.defaultPrevented) return moveView(shut);
    // A modified click opens the link in its own tab, as anywhere else.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    choose(row);
  };

  let position = -1;
  return (
    <VStack
      ref={panel}
      className="admin-search"
      role="search"
      aria-label="Search admin"
      tabIndex={-1}
      data-typing={typing || Boolean(typed) || undefined}
      onKeyDown={onKeyDown}
    >
      <HStack vAlign="center" className="admin-search-bar">
        <HStack vAlign="center" className="admin-search-field">
          <MagnifyingGlassIcon size={18} aria-hidden="true" />
          <input
            ref={field}
            role="combobox"
            aria-label="Search admin"
            aria-expanded={rows.length > 0}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={chosen < 0 ? undefined : `${id}-${chosen}`}
            type="text"
            inputMode="search"
            enterKeyHint="go"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Search"
            value={typed}
            onFocus={() => setTyping(true)}
            onChange={(event) => search(event.currentTarget.value)}
          />
          {typed && (
            <Button
              className="admin-search-clear"
              label="Clear search"
              tooltip="Clear search"
              isIconOnly
              size="md"
              variant="ghost"
              icon={<XIcon size={16} aria-hidden="true" />}
              onClick={() => {
                search("");
                field.current?.focus({ preventScroll: true });
              }}
            />
          )}
        </HStack>
        <button
          type="button"
          className="admin-search-close"
          aria-label="Close search"
          onClick={close}
        >
          <Text type="supporting" className="admin-search-esc">
            esc
          </Text>
          <Text color="secondary" className="admin-search-cancel">
            Cancel
          </Text>
        </button>
      </HStack>
      <VStack ref={list} isScrollable className="admin-search-scroll">
        <Text
          as="p"
          color="secondary"
          display="block"
          className="admin-search-none"
          role="status"
        >
          {unmatched ? (reading ? "Looking" : "No matches") : ""}
        </Text>
        <VStack id={`${id}-list`} role="listbox" aria-label="Results">
          {groups.map((group) => (
            <VStack
              key={group.name}
              role="group"
              className={
                group.rows === pages ? "admin-search-pages" : undefined
              }
              aria-labelledby={`${id}-${group.name}`}
            >
              <Text
                id={`${id}-${group.name}`}
                type="supporting"
                weight="semibold"
                display="block"
                className="admin-search-heading"
              >
                {group.name}
              </Text>
              {group.rows.map((row) => {
                position += 1;
                const here = position;
                const Glyph = row.icon;
                return (
                  <a
                    key={row.id}
                    id={`${id}-${here}`}
                    className="admin-search-row"
                    data-top-level={
                      (knowledgeEnabled &&
                        row.domain === "navigation" &&
                        row.currentFact === "Admin") ||
                      undefined
                    }
                    role="option"
                    aria-selected={here === chosen}
                    aria-current={
                      !words && row.id === "nav:" + selected
                        ? "page"
                        : undefined
                    }
                    href={row.href || undefined}
                    tabIndex={-1}
                    // Focus stays in the field, so typing carries on.
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseMove={() => here !== chosen && setAt(here)}
                    onClick={(event) => onRowClick(event, row)}
                  >
                    {/^\/content\/projects\/[^/?]+/.test(row.href) ? (
                      <ContentRecordMark
                        siteUrl={siteUrl}
                        record={{
                          href: row.href,
                          projectIdentity: row.projectIdentity,
                        }}
                        className="admin-search-mark"
                      />
                    ) : (
                      <Glyph size={18} aria-hidden="true" />
                    )}
                    <Text maxLines={1} className="admin-search-label">
                      <Matched
                        label={row.label}
                        typed={row.hand ? "" : words}
                      />
                    </Text>
                    {(words || row.domain === "navigation") && row.what && (
                      <Text type="supporting" className="admin-search-what">
                        {row.what}
                      </Text>
                    )}
                  </a>
                );
              })}
            </VStack>
          ))}
        </VStack>
      </VStack>
    </VStack>
  );
}
