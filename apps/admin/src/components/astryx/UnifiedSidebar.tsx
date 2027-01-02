import { topLevelPath } from "../../lib/editorial-return-path";
import { libraryNames } from "../../lib/content-library-state";
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import {
  BellSimpleIcon,
  BrainIcon,
  BriefcaseIcon,
  BrowserIcon,
  ClockCounterClockwiseIcon,
  FileTextIcon,
  FolderOpenIcon,
  HeartbeatIcon,
  IdentificationBadgeIcon,
  ArticleIcon,
  PulseIcon,
  RowsIcon,
  SquaresFourIcon,
  TreeStructureIcon,
  type Icon,
} from "@phosphor-icons/react";
import {
  SIDEBAR_GROUPS_KEY,
  ALL_GROUPS_OPEN,
  sidebarGroupsState,
  type SidebarGroupId,
  type SidebarGroupsCollapsed,
} from "../../lib/admin-sidebar";
import type { AdminSearchResult } from "../../data/admin-search";
import { onClientLinkClick } from "../../lib/client-routes";

type Destination = {
  readonly id: string;
  readonly label: string;
  readonly href: string;
  readonly icon: Icon;
};

/** The one overview, above the groups. */
export const overviewDestination: Destination = {
  id: "overview",
  label: "Overview",
  href: "/",
  icon: SquaresFourIcon,
};

/** Top-level pages are independent of the collapsible library groups. */
export const projectsDestination: Destination = {
  id: "projects",
  label: "Projects",
  href: "/projects",
  icon: FolderOpenIcon,
};

export const careerDestination: Destination = {
  id: "career",
  label: "Career",
  href: "/career",
  icon: IdentificationBadgeIcon,
};

export const wikiDestination: Destination = {
  id: "wiki",
  label: "Wiki",
  href: "/wiki",
  icon: BrainIcon,
};

export const sidebarGroups: ReadonlyArray<{
  id: SidebarGroupId;
  label: string;
  items: readonly Destination[];
}> = [
  {
    id: "content",
    label: "Content",
    items: [
      {
        id: "website",
        label: libraryNames.website,
        href: "/content/pages",
        icon: BrowserIcon,
      },
      {
        id: "writing",
        label: libraryNames.writing,
        href: "/content/writing",
        icon: ArticleIcon,
      },
      {
        id: "work",
        label: libraryNames.work,
        href: "/content/projects",
        icon: BriefcaseIcon,
      },
    ],
  },
  {
    id: "data",
    label: "Data",
    items: [
      {
        id: "records",
        label: "Records",
        href: "/data/records",
        icon: RowsIcon,
      },
      {
        id: "sources",
        label: "Sources",
        href: "/data/sources",
        icon: TreeStructureIcon,
      },
      {
        id: "health",
        label: "Health",
        href: "/data/health",
        icon: HeartbeatIcon,
      },
    ],
  },
  {
    id: "observability",
    label: "Observability",
    items: [
      {
        id: "status",
        label: "Status",
        href: "/observability/status",
        icon: PulseIcon,
      },
      {
        id: "activity",
        label: "Activity",
        href: "/observability/activity",
        icon: ClockCounterClockwiseIcon,
      },
      {
        id: "alerts",
        label: "Alerts",
        href: "/observability/alerts",
        icon: BellSimpleIcon,
      },
    ],
  },
];

/** A page that search finds and no menu lists. */
export const resumeDestination: Destination = {
  id: "resume",
  label: "Resume",
  href: "/content/resume",
  icon: FileTextIcon,
};

/** A page of a group by its id, for a place outside the sidebar that links to
 * it under the same name and icon. */
export function sidebarDestination(id: string): Destination {
  for (const group of sidebarGroups)
    for (const item of group.items) if (item.id === id) return item;
  throw new Error(`No sidebar page ${id}`);
}

/** Words for what a page holds, so "sleep" finds Health. */
const DESTINATION_WORDS: Readonly<Record<string, readonly string[]>> = {
  overview: ["home page", "today"],
  career: ["jobs", "applications", "tracker", "interviews"],
  wiki: ["articles", "people", "places"],
  website: ["website"],
  writing: ["write", "posts", "articles", "blog", "drafts"],
  projects: ["pickup", "project pickup", "decisions", "autonomy", "operations"],
  work: [
    "work",
    "projects",
    "site projects",
    "website projects",
    "public projects",
    "case studies",
  ],
  records: ["messages", "texts", "mail", "email", "notes", "calls"],
  sources: ["apps", "devices", "connectors"],
  health: ["sleep", "heart", "steps", "weight", "vitals", "workouts"],
  status: ["services", "jobs", "uptime", "machines", "backups"],
  activity: ["history", "events", "runs"],
  alerts: ["problems", "failures", "incidents"],
  resume: ["cv", "resume link", "resume pdf", "curriculum vitae"],
};

const searchEntry = ({
  id,
  label,
  href,
  group,
}: Destination & { group: string }): AdminSearchResult => ({
  id: `nav:${id}`,
  label,
  href,
  domain: "navigation",
  kind: "destination",
  currentFact: group,
  source: "admin",
  freshness: "current",
  keywords: [label, group, ...(DESTINATION_WORDS[id] ?? [])],
});

/** Every sidebar destination, so search
 * reaches the whole app from any page. */
export const sidebarSearchEntries: AdminSearchResult[] = [
  { ...overviewDestination, group: "Admin" },
  { ...projectsDestination, group: "Admin" },
  { ...careerDestination, group: "Admin" },
  { ...wikiDestination, group: "Admin" },
  ...sidebarGroups.flatMap((group) =>
    group.items.map((item) => ({ ...item, group: group.label })),
  ),
].map(searchEntry);

/** Search answers with it once it is asked for, and never lists it before. */
export const resumeSearchEntry = searchEntry({
  ...resumeDestination,
  group: "Content",
});

/** Which overview, Data or Observability item a route selects. A Data record
 * detail selects Records. Content selection comes from the editorial page's
 * own record and library state. */
export function selectedSidebarItem(route: string): string | undefined {
  const url = new URL(route, "https://admin.invalid");
  const path = url.pathname.replace(/\/$/, "") || "/";
  if (topLevelPath(url) === projectsDestination.href)
    return projectsDestination.id;
  if (path === "/") return overviewDestination.id;
  if (path === careerDestination.href) return careerDestination.id;
  if (
    path === wikiDestination.href ||
    path.startsWith(`${wikiDestination.href}/`)
  )
    return wikiDestination.id;
  for (const group of sidebarGroups)
    for (const item of group.items)
      if (path === item.href || path.startsWith(`${item.href}/`))
        return item.id;
  return undefined;
}

const FOCUS_KEY = "admin:sidebar-focus";
const TARGETS = "[data-sidebar-focus]";

function focusable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(TARGETS)].filter(
    (element) => !element.closest("[inert], [aria-hidden='true'], [hidden]"),
  );
}

/** Open or closed per group, saved per viewer. The server and the first
 * client render show every group open; the prepaint script has already held
 * the saved closed groups closed with CSS, so applying the saved state after
 * hydration changes nothing on screen. */
function useSidebarGroups(active: SidebarGroupId | null) {
  const [collapsed, setCollapsed] =
    useState<SidebarGroupsCollapsed>(ALL_GROUPS_OPEN);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(SIDEBAR_GROUPS_KEY);
    } catch {
      /* The preference is a convenience; every group opens without it. */
    }
    setCollapsed(sidebarGroupsState(raw, active));
    setReady(true);
  }, [active]);
  useEffect(() => {
    // React now owns the closed groups, so the prepaint hold can go and
    // toggling animates normally.
    if (ready) delete document.documentElement.dataset.adminNavClosed;
  }, [ready]);
  const toggle = useCallback((id: SidebarGroupId, isCollapsed: boolean) => {
    setCollapsed((current) => {
      const next = { ...current, [id]: isCollapsed };
      try {
        localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(next));
      } catch {
        /* Unsaved preferences still apply to this page. */
      }
      return next;
    });
  }, []);
  return { collapsed, toggle };
}

/**
 * The one admin sidebar: Content, Data and Observability as collapsible
 * groups. In the desktop rail the groups are unlabeled runs of icons, since a
 * rail has no room for a heading and a flyout would cost a click per page.
 * Phones have no sidebar; the top bar and page chips reuse `sidebarGroups`.
 *
 * Keyboard: Up and Down move through the headings and pages, Home and End
 * jump to either end, Right opens a group or enters it, Left leaves a page for
 * its heading or closes the group. Enter and Space toggle a heading (it is a
 * button). A page opened from the keyboard gets focus back on the new page.
 */
export function UnifiedNavigation({
  rail,
  activeGroup,
  selected,
  contentHref,
  afterOverview,
  knowledgeEnabled = false,
}: {
  rail: boolean;
  /** The current page's workspace; null on the overview. */
  activeGroup: SidebarGroupId | null;
  /** The selected item id within the active group. */
  selected?: string;
  contentHref?: (id: string) => string;
  /** Optional in-flow accessory; the navigation order remains the DOM order. */
  afterOverview?: ReactNode;
  knowledgeEnabled?: boolean;
}) {
  const { collapsed, toggle } = useSidebarGroups(activeGroup);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let id: string | null = null;
    try {
      id = sessionStorage.getItem(FOCUS_KEY);
      sessionStorage.removeItem(FOCUS_KEY);
    } catch {
      return;
    }
    if (!id || !root.current) return;
    const target = focusable(root.current).find(
      (element) => element.dataset.sidebarId === id,
    );
    target?.focus({ preventScroll: true });
  }, []);

  const rememberKeyboardNavigation = (event: MouseEvent<HTMLDivElement>) => {
    // Overview and Data pages move within the document when the page can
    // draw them, so the private session is never opened twice.
    onClientLinkClick(event);
    if (event.defaultPrevented) return;
    const link = (event.target as HTMLElement).closest<HTMLElement>(
      "a[data-sidebar-id]",
    );
    // A keyboard activation reaches the link as a click with no pointer
    // presses. Pointer navigation leaves focus where the browser puts it.
    if (!link || event.detail !== 0) return;
    try {
      sessionStorage.setItem(FOCUS_KEY, link.dataset.sidebarId!);
    } catch {
      /* Focus restoration is a convenience. */
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const container = root.current;
    const current = event.target as HTMLElement;
    if (!container || !current.matches(TARGETS)) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    const targets = focusable(container);
    const index = targets.indexOf(current);
    const group = (current.dataset.sidebarGroup ??
      current.dataset.sidebarMember) as SidebarGroupId | undefined;
    const isHeading = current.dataset.sidebarFocus === "group";
    let next: HTMLElement | undefined;
    switch (event.key) {
      case "ArrowDown":
        next = targets[Math.min(index + 1, targets.length - 1)];
        break;
      case "ArrowUp":
        next = targets[Math.max(index - 1, 0)];
        break;
      case "Home":
        next = targets[0];
        break;
      case "End":
        next = targets.at(-1);
        break;
      case "ArrowRight":
        if (!isHeading || !group) return;
        if (collapsed[group]) toggle(group, false);
        else next = targets[index + 1];
        break;
      case "ArrowLeft":
        if (!group) return;
        if (isHeading) {
          if (!collapsed[group]) toggle(group, true);
        } else
          next = targets.find(
            (element) => element.dataset.sidebarGroup === group,
          );
        break;
      default:
        return;
    }
    event.preventDefault();
    next?.focus();
  };

  return (
    <div
      ref={root}
      className="admin-unified-nav"
      data-rail={rail}
      onKeyDown={onKeyDown}
      onClickCapture={rememberKeyboardNavigation}
    >
      <div className="admin-unified-nav-pages">
        <SideNavItem
          label={overviewDestination.label}
          href={overviewDestination.href}
          isSelected={selected === overviewDestination.id}
          icon={<SquaresFourIcon size={18} aria-hidden="true" />}
          data-sidebar-focus="item"
          data-sidebar-id={overviewDestination.id}
        />
        {afterOverview}
        {[
          projectsDestination,
          careerDestination,
          ...(knowledgeEnabled ? [wikiDestination] : []),
        ].map(({ id, label, href, icon: ItemIcon }) => (
          <SideNavItem
            key={id}
            label={label}
            href={href}
            isSelected={selected === id}
            icon={<ItemIcon size={18} aria-hidden="true" />}
            data-sidebar-focus="item"
            data-sidebar-id={id}
          />
        ))}
      </div>
      {sidebarGroups.map((group) => {
        const items = group.items.map(({ id, label, href, icon: ItemIcon }) => {
          return (
            <SideNavItem
              key={id}
              label={label}
              href={
                group.id === "content" && contentHref ? contentHref(id) : href
              }
              isSelected={group.id === activeGroup && selected === id}
              icon={<ItemIcon size={18} aria-hidden="true" />}
              data-sidebar-focus="item"
              data-sidebar-member={group.id}
              data-sidebar-id={`${group.id}:${id}`}
            />
          );
        });
        return rail ? (
          <SideNavSection
            key={group.id}
            title={group.label}
            isHeaderHidden
            data-sidebar-section={group.id}
          >
            {items}
          </SideNavSection>
        ) : (
          <SideNavItem
            key={group.id}
            label={group.label}
            data-sidebar-focus="group"
            data-sidebar-group={group.id}
            collapsible={{
              isCollapsed: collapsed[group.id],
              onCollapsedChange: (isCollapsed) => toggle(group.id, isCollapsed),
            }}
          >
            {items}
          </SideNavItem>
        );
      })}
    </div>
  );
}
