import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { KindFilters } from "../workspace/KindFilters";
import { VStack } from "@astryxdesign/core/VStack";
import {
  ArrowBendUpLeftIcon,
  ArrowClockwiseIcon,
  BrainIcon,
} from "@phosphor-icons/react";
import {
  dataRecordHref,
  knowledgeEntityHref,
  knowledgeHref,
  type KnowledgeRoute,
} from "../../lib/data-routes";
import type { PrivateReaderSession } from "../../lib/private-reader-client";
import { PrivateReaderError } from "../../lib/private-reader-fetch";
import { READER_HOP_TITLES, ReaderNoReplyError } from "../../lib/reader-reach";
import {
  ENTITY_KINDS,
  KNOWLEDGE_KINDS,
  KnowledgeContractError,
  createFixtureKnowledgeReader,
  createPrivateKnowledgeReader,
  entityKind,
  type Entity,
  type EntitySummary,
  type KnowledgeFixture,
  type KnowledgeReader,
} from "../../lib/private-reader-knowledge";
import {
  WikiContractError,
  createFixtureWikiReader,
  createPrivateWikiReader,
  type WikiFixture,
} from "../../lib/private-reader-wiki";
import { sharedPrivateSession } from "../../lib/private-session-store";
import { wikiPlace } from "../../lib/wiki-routes";
import {
  FilterBar,
  LOADING_PAGE_ROWS,
  LoadingFacts,
  LoadingSkeleton,
  RowTitle,
  SampleBadge,
  StateNotice,
  EasternClock,
  WorkspacePage,
} from "../workspace/Workspace";
import { ADMIN_TIME_ZONE } from "../workspace/format";
import { kindGlyph } from "./data-model";
import {
  DataSessionControl,
  SessionNotice,
  type DataNavigate,
} from "./DataNotices";
import { useDataSession } from "./useDataSession";
import { CoveredWiki } from "../wiki/CoveredWiki";
import { WikiShape } from "../wiki/WikiShapes";
import { WikiNav, WikiView, WikiWaiting } from "../wiki/WikiView";
import { useHidePrivate } from "../../lib/hide-private";
import "./data-workspace.css";
import "./knowledge.css";

/**
 * The Wiki. Its pages are the encyclopedia's (components/wiki), read from the
 * articles System publishes. An `ent-` id is a record page: one person,
 * project, place or topic derived from records. The directory of those pages
 * stands in while the reader serves no articles.
 *
 * The view makes no reader request when PRIVATE_READER_KNOWLEDGE_ENABLED
 * is off. Wiki has no independent freshness route.
 */

type Failure = { title: string };

function failureOf(error: unknown): Failure {
  if (
    error instanceof KnowledgeContractError ||
    error instanceof WikiContractError
  )
    return { title: "Unreadable response" };
  if (error instanceof PrivateReaderError) {
    if (error.failure === "forbidden" || error.failure === "unauthorized")
      return { title: "Access refused" };
    if (error.failure === "not_found") return { title: "Not served yet" };
    if (error.failure === "malformed") return { title: "Unreadable response" };
  }
  // Which hop failed (A-26): only a request that got no reply names ap-mini.
  if (error instanceof ReaderNoReplyError)
    return { title: READER_HOP_TITLES[error.hop] };
  return { title: READER_HOP_TITLES.reader };
}

const kindName = (kind: string) =>
  entityKind(kind)
    ? KNOWLEDGE_KINDS[entityKind(kind)!].one
    : kindGlyph(kind)[1];

function entityLabel(kind: string) {
  const known = entityKind(kind);
  return known ? KNOWLEDGE_KINDS[known].label : kindName(kind);
}

function KindChips({
  route,
  navigate,
  disabled,
}: {
  route: KnowledgeRoute;
  navigate: DataNavigate;
  disabled?: boolean;
}) {
  return (
    <HStack className="data-chips" wrap="wrap" gap={2}>
      <KindFilters
        label="Entity kind"
        disabled={disabled}
        value={route.kind}
        onChange={(value) =>
          navigate(knowledgeHref(entityKind(value)), { replace: true })
        }
        options={ENTITY_KINDS.map((kind) => {
          const [Glyph] = kindGlyph(kind);
          return {
            value: kind,
            label: KNOWLEDGE_KINDS[kind].label,
            icon: <Glyph weight="regular" aria-hidden="true" />,
          };
        })}
      />
    </HStack>
  );
}

function EntityList({
  reader,
  route,
  navigate,
  q,
  onSearch,
  onCount,
  onOpen,
}: {
  reader: KnowledgeReader;
  route: KnowledgeRoute;
  navigate: DataNavigate;
  q: string;
  onSearch: (query: string) => void;
  onCount: (count: number | undefined) => void;
  onOpen: (id: string, trigger: HTMLElement) => void;
}) {
  const [items, setItems] = useState<EntitySummary[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const reads = useRef(0);
  async function load(offset: number) {
    const token = ++reads.current;
    setBusy(true);
    try {
      const page = await reader.list({ kind: route.kind, q, offset });
      if (token !== reads.current) return;
      setFailure(null);
      setItems((previous) =>
        offset === 0
          ? page.items
          : [
              ...new Map(
                [...(previous ?? []), ...page.items].map((item) => [
                  item.id,
                  item,
                ]),
              ).values(),
            ],
      );
      setNext(page.nextOffset);
      onCount(page.total ?? undefined);
    } catch (error) {
      if (token !== reads.current) return;
      setFailure(failureOf(error));
      if (offset === 0) {
        setItems([]);
        onCount(undefined);
      }
    } finally {
      if (token === reads.current) setBusy(false);
    }
  }
  useEffect(() => {
    void load(0);
    // The kind and the query are the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, route.kind, q]);
  const groups =
    route.kind || q.trim()
      ? [[null, items ?? []] as const]
      : [...new Set(items?.map((item) => item.kind))].map(
          (kind) =>
            [
              entityLabel(kind),
              items?.filter((item) => item.kind === kind) ?? [],
            ] as const,
        );
  let body: React.ReactNode;
  if (!items)
    body = (
      <LoadingSkeleton
        label="wiki pages"
        rows={LOADING_PAGE_ROWS}
        columns={2}
      />
    );
  else if (failure && !items.length)
    body = (
      <StateNotice
        kind="error"
        title={failure.title}
        action={
          <Button
            label="Try again"
            size="sm"
            variant="secondary"
            icon={<ArrowClockwiseIcon weight="regular" aria-hidden="true" />}
            onClick={() => void load(0)}
          />
        }
      />
    );
  else if (!items.length)
    body = (
      <StateNotice
        kind="empty"
        title={q || route.kind ? "No matching pages" : "No wiki pages yet"}
      />
    );
  else
    body = (
      <VStack gap={3}>
        <Grid
          columns={{ minWidth: 360, max: 2, repeat: "fit" }}
          gap={6}
          className="knowledge-directory"
        >
          {groups.map(([label, entries]) => (
            <section
              key={label}
              className="knowledge-group"
              aria-label={label ?? "Pages"}
            >
              {label && <Heading level={2}>{label}</Heading>}
              <ul className="knowledge-pages">
                {entries.map((entity) => {
                  const [Glyph] = kindGlyph(entity.kind);
                  return (
                    <li key={entity.id}>
                      <RowTitle
                        icon={Glyph}
                        kind={kindName(entity.kind)}
                        title={entity.name}
                        href={knowledgeEntityHref(entity.id, route.kind)}
                        onSelect={(trigger) => onOpen(entity.id, trigger)}
                      />
                      {entity.summary && (
                        <p className="knowledge-page-summary">
                          {entity.summary}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </Grid>
        {next !== null && (
          <HStack gap={3} wrap="wrap">
            {failure && <Text role="status">{failure.title}</Text>}
            <Button
              label={failure ? "Retry loading more pages" : "Load more"}
              size="sm"
              variant="secondary"
              isLoading={busy}
              onClick={() => void load(next)}
            />
          </HStack>
        )}
      </VStack>
    );
  return (
    <VStack gap={4} className="knowledge-list">
      <VStack className="data-toolbar" gap={2}>
        <FilterBar
          search={{
            label: "Search Wiki",
            value: q,
            onChange: (value) => onSearch(value.slice(0, 2048)),
            isBusy: busy,
          }}
        />
        <KindChips route={route} navigate={navigate} />
      </VStack>
      {body}
    </VStack>
  );
}

const EVENT_DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: ADMIN_TIME_ZONE,
});
const EVENT_DATE_UTC = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/** A timeline entry's day. A calendar date reads as itself everywhere; a
 * moment reads on the Eastern calendar, as every admin time does, the same
 * on the server and in the browser. */
function EventDate({ at }: { at: string }) {
  const ms = Date.parse(at);
  const dateOnly = at.length === 10;
  return (
    <time dateTime={at} className="workspace-time">
      {(dateOnly ? EVENT_DATE_UTC : EVENT_DATE).format(ms)}
    </time>
  );
}

function entitySections(facts: Entity["facts"]) {
  const sections = new Map<string, Entity["facts"]>();
  for (const fact of facts) {
    const group = sections.get(fact.label) ?? [];
    group.push(fact);
    sections.set(fact.label, group);
  }
  return [...sections].map(([label, facts], index) => ({
    id: `wiki-section-${index + 1}`,
    label,
    facts,
  }));
}

function entitySources(entity: Entity) {
  const sources = new Map<string, string>();
  for (const event of entity.timeline) {
    if (event.recordId && !sources.has(event.recordId))
      sources.set(event.recordId, event.title);
  }
  for (const fact of entity.facts) {
    if (fact.recordId && !sources.has(fact.recordId)) {
      sources.set(
        fact.recordId,
        fact.label === "summary" ? "Summary source" : fact.label,
      );
    }
  }
  for (const id of entity.backlinks) {
    if (!sources.has(id)) sources.set(id, "Linked record");
  }
  return [...sources].map(([id, title], index) => ({
    id,
    title,
    number: index + 1,
  }));
}

function EntityBody({ entity }: { entity: Entity }) {
  const matchesLead = ({ label, value }: Entity["facts"][number]) =>
    label === "summary" && value === entity.summary;
  const sections = entitySections(
    entity.facts.filter((fact) => !matchesLead(fact)),
  );
  const sources = entitySources(entity);
  const sourceNumbers = new Map(sources.map(({ id, number }) => [id, number]));
  const summarySource = entity.facts.find(matchesLead)?.recordId;
  const related = entity.relatedPages ?? [];
  const contents = [
    ...sections,
    ...(entity.timeline.length
      ? [{ id: "wiki-timeline", label: "Timeline" }]
      : []),
    ...(related.length ? [{ id: "wiki-related", label: "Related pages" }] : []),
    ...(sources.length ? [{ id: "wiki-sources", label: "Sources" }] : []),
  ];
  function cite(id: string | null | undefined) {
    const number = id ? sourceNumbers.get(id) : undefined;
    if (number === undefined) return null;
    return (
      <sup className="knowledge-cite">
        <a href={`#wiki-source-${number}`} aria-label={`Source ${number}`}>
          [{number}]
        </a>
      </sup>
    );
  }
  return (
    <HStack gap={5} className="knowledge-article-layout">
      {contents.length > 1 && (
        <nav aria-label="On this page" className="knowledge-contents">
          <Text as="p" type="supporting" color="secondary">
            On this page
          </Text>
          <ul>
            {contents.map(({ id, label }) => (
              <li key={id}>
                <a href={`#${id}`}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <VStack gap={6} className="knowledge-prose">
        {entity.summary && (
          <p className="knowledge-lead">
            {entity.summary}
            {cite(summarySource)}
          </p>
        )}
        {sections.map(({ id, label, facts }) => (
          <VStack
            as="section"
            gap={2}
            key={id}
            aria-labelledby={id}
            className="knowledge-part"
          >
            <Heading level={2} id={id}>
              {label}
            </Heading>
            {facts.map((fact, index) => (
              <p key={index}>
                {fact.value}
                {cite(fact.recordId)}
              </p>
            ))}
          </VStack>
        ))}
        {entity.timeline.length > 0 && (
          <VStack
            as="section"
            gap={2}
            aria-labelledby="wiki-timeline"
            className="knowledge-part"
          >
            <Heading level={2} id="wiki-timeline">
              Timeline
            </Heading>
            <ul className="knowledge-timeline">
              {entity.timeline.map((event, index) => (
                <li key={index}>
                  <EventDate at={event.at} />
                  <span>
                    {event.title}
                    {cite(event.recordId)}
                  </span>
                </li>
              ))}
            </ul>
          </VStack>
        )}
        {related.length > 0 && (
          <VStack
            as="section"
            gap={2}
            aria-labelledby="wiki-related"
            className="knowledge-part"
          >
            <Heading level={2} id="wiki-related">
              Related pages
            </Heading>
            <ul className="knowledge-related">
              {related.map(({ id, name }) => (
                <li key={id}>
                  <a href={knowledgeEntityHref(id)}>{name}</a>
                </li>
              ))}
            </ul>
          </VStack>
        )}
        {sources.length > 0 && (
          <VStack
            as="section"
            gap={2}
            aria-labelledby="wiki-sources"
            className="knowledge-part"
          >
            <Heading level={2} id="wiki-sources">
              Sources
            </Heading>
            <ol className="knowledge-sources">
              {sources.map(({ id, title, number }) => (
                <li key={id} id={`wiki-source-${number}`}>
                  <a href={dataRecordHref(id)}>{title}</a>
                </li>
              ))}
            </ol>
          </VStack>
        )}
        {!entity.summary && contents.length === 0 && (
          <StateNotice kind="empty" title="This article is empty" />
        )}
      </VStack>
    </HStack>
  );
}

function EntityArticle({
  reader,
  id,
  onClose,
  badge,
  actions,
}: {
  reader: KnowledgeReader;
  id: string;
  onClose: () => void;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const article = useRef<HTMLElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [entity, setEntity] = useState<Entity | null | undefined>(undefined);
  const [failure, setFailure] = useState<Failure | null>(null);
  useEffect(() => article.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (entity && hash.startsWith("wiki-")) {
      document.getElementById(hash)?.scrollIntoView();
    }
  }, [entity]);
  useEffect(() => {
    let current = true;
    setEntity(undefined);
    setFailure(null);
    reader.get(id).then(
      (found) => current && setEntity(found),
      (error: unknown) => current && setFailure(failureOf(error)),
    );
    return () => {
      current = false;
    };
  }, [reader, id, attempt]);
  return (
    <VStack
      as="article"
      gap={5}
      className="knowledge-article"
      aria-labelledby="wiki-article-title"
      tabIndex={-1}
      ref={article}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <HStack gap={3} vAlign="center" hAlign="between">
        <Button
          label="Wiki"
          size="sm"
          variant="ghost"
          icon={<ArrowBendUpLeftIcon weight="regular" aria-hidden="true" />}
          onClick={onClose}
        />
        <HStack gap={3} vAlign="center">
          {badge}
          {actions}
          <EasternClock />
        </HStack>
      </HStack>
      <header className="knowledge-article-header">
        {entity && (
          <Text as="p" type="supporting" color="secondary">
            {kindName(entity.kind)}
          </Text>
        )}
        <Heading level={1} id="wiki-article-title">
          {entity?.name ?? "Wiki page"}
        </Heading>
      </header>
      {failure ? (
        <StateNotice
          kind="error"
          title={failure.title}
          action={
            <Button
              label="Retry page"
              size="sm"
              onClick={() => setAttempt((n) => n + 1)}
            />
          }
        />
      ) : entity === undefined ? (
        <LoadingFacts label="wiki page" />
      ) : entity === null ? (
        <StateNotice kind="empty" title="Page unavailable" />
      ) : (
        <EntityBody entity={entity} />
      )}
    </VStack>
  );
}

function Page({
  count,
  badge,
  actions,
  children,
}: {
  count?: number;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <WorkspacePage
      title="Wiki"
      count={count}
      countNoun={["page", "pages"]}
      badge={badge}
      actions={actions}
    >
      {children}
    </WorkspacePage>
  );
}

function KnowledgeWorkspace({
  reader,
  route,
  navigate,
  badge,
  actions,
}: {
  reader: KnowledgeReader;
  route: KnowledgeRoute;
  navigate: DataNavigate;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const [count, setCount] = useState<number | undefined>(undefined);
  const [q, setQ] = useState("");
  const hadPage = useRef(false);
  useEffect(() => {
    if (!route.id && hadPage.current) {
      const search = document.querySelector<HTMLElement>(
        ".knowledge-list input",
      );
      search?.focus({ preventScroll: true });
    }
    hadPage.current = Boolean(route.id);
  }, [route.id]);
  return (
    <div
      className="data-workspace knowledge-view"
      data-view="knowledge"
      data-entity-open={route.id ? "true" : "false"}
    >
      {route.id ? (
        <EntityArticle
          key={route.id}
          reader={reader}
          id={route.id}
          badge={badge}
          actions={actions}
          onClose={() => navigate(knowledgeHref(route.kind), { replace: true })}
        />
      ) : (
        <Page count={count} badge={badge} actions={actions}>
          <EntityList
            reader={reader}
            route={route}
            navigate={navigate}
            q={q}
            onSearch={setQ}
            onCount={setCount}
            onOpen={(id) => navigate(knowledgeEntityHref(id, route.kind))}
          />
        </Page>
      )}
    </div>
  );
}

/** A reader older than the encyclopedia refuses its routes. */
const notServed = (error: unknown) =>
  error instanceof PrivateReaderError &&
  (error.failure === "not_found" || error.failure === "malformed");

const failureTitle = (error: unknown) => failureOf(error).title;

/** Production: entities through the Data session, once System serves them. */
function LiveKnowledge({
  route,
  navigate,
  session: injected,
  fetch: fetcher,
}: {
  route: KnowledgeRoute;
  navigate: DataNavigate;
  session?: PrivateReaderSession;
  fetch?: typeof fetch;
}) {
  const [base] = useState<PrivateReaderSession | null>(
    () =>
      injected ??
      (typeof window === "undefined" ? null : sharedPrivateSession()),
  );
  const session = useDataSession({
    enabled: true,
    session: base ?? undefined,
    fetch: fetcher,
  });
  const ready = session.status === "ready" && base !== null;
  const reader = useMemo(
    () =>
      ready && base
        ? createPrivateKnowledgeReader(base, { fetch: fetcher })
        : null,
    // A new session is a new reader, so nothing read by the last one stays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, base, fetcher, session.generation],
  );
  const wiki = useMemo(
    () =>
      ready && base ? createPrivateWikiReader(base, { fetch: fetcher }) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, base, fetcher, session.generation],
  );
  const actions = <DataSessionControl session={session} />;
  if (!reader || !wiki)
    return (
      <WikiWaiting route={route} actions={actions}>
        <SessionNotice session={session} label="wiki">
          <WikiShape place={wikiPlace(route)} />
        </SessionNotice>
      </WikiWaiting>
    );
  const directory = (
    <KnowledgeWorkspace
      key={session.generation}
      reader={reader}
      route={route}
      navigate={navigate}
      actions={actions}
    />
  );
  if (wikiPlace(route).page === "record") return directory;
  return (
    <WikiView
      key={session.generation}
      reader={wiki}
      route={route}
      navigate={navigate}
      actions={actions}
      failureTitle={failureTitle}
      fallback={(error) =>
        notServed(error) && !route.id ? directory : undefined
      }
    />
  );
}

/** One gate for every wiki page, the record pages included: while Hide
 * private is on, none of the views below mounts, so nothing is read. */
export function KnowledgeView(props: Parameters<typeof KnowledgeViews>[0]) {
  const sample = Boolean(props.fixture ?? props.wikiFixture);
  if (useHidePrivate() && (sample || props.enabled))
    return (
      <CoveredWiki
        route={props.route}
        nav={<WikiNav page={wikiPlace(props.route).page} />}
        badge={sample && <SampleBadge />}
      />
    );
  return <KnowledgeViews {...props} />;
}

function KnowledgeViews({
  route,
  navigate,
  enabled,
  fixture,
  wikiFixture,
  session,
  fetch: fetcher,
}: {
  route: KnowledgeRoute;
  navigate: DataNavigate;
  /** PRIVATE_READER_ENABLED and PRIVATE_READER_KNOWLEDGE_ENABLED are both
   * exactly "true" on the server. */
  enabled: boolean;
  /** Development only: a synthetic wiki in the target contract's shape. */
  fixture?: KnowledgeFixture;
  /** Development only: the synthetic encyclopedia. */
  wikiFixture?: WikiFixture;
  session?: PrivateReaderSession;
  fetch?: typeof fetch;
}) {
  const fixtureReader = useMemo(
    () => (fixture ? createFixtureKnowledgeReader(fixture) : null),
    [fixture],
  );
  const fixtureWiki = useMemo(
    () => (wikiFixture ? createFixtureWikiReader(wikiFixture) : null),
    [wikiFixture],
  );
  if (fixtureWiki && wikiPlace(route).page !== "record")
    return (
      <WikiView
        reader={fixtureWiki}
        route={route}
        navigate={navigate}
        badge={<SampleBadge />}
        failureTitle={failureTitle}
      />
    );
  if (fixtureReader)
    return (
      <KnowledgeWorkspace
        reader={fixtureReader}
        route={route}
        navigate={navigate}
        badge={<SampleBadge />}
      />
    );
  if (!enabled)
    return (
      <div className="data-workspace knowledge-view" data-view="knowledge">
        <Page>
          <StateNotice
            kind="empty"
            icon={BrainIcon}
            title="Wiki is unavailable"
            description="The private Wiki reader is currently off."
            action={<a href="/data/records">Search records</a>}
          />
        </Page>
      </div>
    );
  return (
    <LiveKnowledge
      route={route}
      navigate={navigate}
      session={session}
      fetch={fetcher}
    />
  );
}
