import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import {
  ArrowRightIcon,
  ArrowsInIcon,
  ArrowsOutIcon,
  CrosshairIcon,
  GraphIcon,
  MinusIcon,
  PlusIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  WIKI_KINDS,
  type WikiIndex,
  type WikiKind,
  type WikiSummary,
} from "../../lib/private-reader-wiki";
import {
  wikiGraph,
  wikiNeighborhood,
  wikiSubgraph,
  type WikiGraph,
  type WikiNode,
} from "../../lib/wiki-graph";
import { wikiHref } from "../../lib/wiki-routes";
import { countWikiKinds, wikiTitleIndex } from "../../lib/wiki-search";
import {
  CELL_WIDTHS,
  DataTable,
  Figure,
  RowTitle,
  StateNotice,
  WorkspaceSection,
} from "../workspace/Workspace";
import { useWiki, useWikiHead } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";
import { mapLabel, MapScene, type MapPlaces } from "./map-scene";
import { WikiCombobox } from "./WikiCombobox";
import { WikiKindChips, wikiKindColor } from "./WikiKindChips";
import { WikiLink } from "./WikiText";
import "./map.css";

/** Where nodes came to rest, so coming back to the map finds it as it was.
 * It lives exactly as long as the index it was drawn from. */
const rested = new WeakMap<WikiIndex, MapPlaces>();

const links = (count: number) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? "link" : "links"}`;

function About({ article, node }: { article: WikiSummary; node: WikiNode }) {
  return (
    <>
      <p className="wiki-map-kind">
        <span
          className="wiki-kind-dot"
          style={wikiKindColor(article.kind)}
          aria-hidden="true"
        />
        {WIKI_KINDS[article.kind].one}
      </p>
      <p className="wiki-map-name">{article.title}</p>
      <p className="wiki-map-about">{article.description}</p>
      <p className="wiki-map-counts">
        {links(node.backlinks)} in, {node.links.toLocaleString("en-US")} out
      </p>
    </>
  );
}

/** The chosen article: what it is, what it links with, and where to go. */
function Chosen({
  article,
  graph,
  centered,
  onCenter,
  onClose,
}: {
  article: WikiSummary;
  graph: WikiGraph;
  centered: boolean;
  onCenter: () => void;
  onClose: () => void;
}) {
  const { navigate } = useWiki();
  const at = graph.at.get(article.slug)!;
  const near = [...graph.neighbors[at]!]
    .map((index) => graph.nodes[index]!)
    .sort((a, b) => b.backlinks - a.backlinks);
  return (
    <section className="wiki-map-chosen" aria-label={article.title}>
      <IconButton
        label="Close"
        tooltip="Close"
        variant="ghost"
        className="wiki-map-close"
        icon={<XIcon weight="regular" aria-hidden="true" />}
        onClick={onClose}
      />
      <About article={article} node={graph.nodes[at]!} />
      {near.length > 0 && (
        <p className="wiki-map-near">
          {near.slice(0, 6).map(({ slug, title }) => (
            <WikiLink key={slug} slug={slug} preview={false}>
              {title}
            </WikiLink>
          ))}
          {near.length > 6 && <span>and {near.length - 6} more</span>}
        </p>
      )}
      <div className="wiki-map-actions">
        <Button
          label="Open article"
          size="sm"
          variant="primary"
          endContent={<ArrowRightIcon weight="regular" aria-hidden="true" />}
          onClick={() => navigate(wikiHref(article.slug))}
        />
        {!centered && (
          <Button
            label="Center on this"
            size="sm"
            variant="secondary"
            icon={<CrosshairIcon weight="regular" aria-hidden="true" />}
            onClick={onCenter}
          />
        )}
      </div>
    </section>
  );
}

const TOP = 24;

/** The map in words, for everyone who reads rather than looks. */
function Connected({
  graph,
  picked,
  onShow,
}: {
  graph: WikiGraph;
  picked: ReadonlySet<WikiKind>;
  onShow: (slug: string) => void;
}) {
  const [limit, setLimit] = useState(TOP);
  const ranked = useMemo(
    () =>
      graph.nodes
        .map((node, index) => ({ node, near: graph.neighbors[index]!.size }))
        .filter(({ node }) => !picked.size || picked.has(node.kind))
        .sort(
          (a, b) => b.near - a.near || a.node.title.localeCompare(b.node.title),
        ),
    [graph, picked],
  );
  const rows = ranked
    .slice(0, limit)
    .map(({ node: { slug, title, kind }, near }) => ({
      slug,
      title,
      kind,
      near,
    }));
  return (
    <WorkspaceSection title="Most connected">
      <DataTable
        tableId="wiki-map"
        label="Most connected"
        noun={["article", "articles"]}
        rows={rows}
        rowKey="slug"
        phoneDetails
        columns={[
          {
            key: "article",
            header: "Article",
            render: ({ slug, title, kind, near }) => (
              <RowTitle
                icon={WIKI_KIND_ICONS[kind]}
                kind={WIKI_KINDS[kind].one}
                title={title}
                href={wikiHref(slug)}
                mobile={`Linked with ${near}`}
              />
            ),
          },
          {
            key: "kind",
            header: "Kind",
            width: CELL_WIDTHS.state,
            hideBelow: "large",
            render: ({ kind }) => (
              <span className="wiki-map-kind">
                <span
                  className="wiki-kind-dot"
                  style={wikiKindColor(kind)}
                  aria-hidden="true"
                />
                {WIKI_KINDS[kind].one}
              </span>
            ),
          },
          {
            key: "near",
            header: "Linked with",
            width: CELL_WIDTHS.time,
            numeric: true,
            offPhone: true,
            render: ({ near }) => <Figure value={near} />,
          },
          {
            key: "show",
            header: <span className="sr-only">Show on the map</span>,
            width: 64,
            align: "end",
            render: ({ slug, title }) => (
              <IconButton
                label={`Show ${title} on the map`}
                tooltip="Show on the map"
                variant="ghost"
                icon={<CrosshairIcon weight="regular" aria-hidden="true" />}
                onClick={() => onShow(slug)}
              />
            ),
          },
        ]}
      />
      {ranked.length > limit && (
        <div>
          <Button
            label={`Show ${Math.min(TOP * 2, ranked.length - limit)} more`}
            variant="secondary"
            size="sm"
            onClick={() => setLimit(limit + TOP * 2)}
          />
        </div>
      )}
    </WorkspaceSection>
  );
}

/** Every article and the links between them. */
export function WikiMap() {
  const { index, articles, bySlug, navigate } = useWiki();
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<MapScene | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<WikiKind>>(new Set());
  const [hover, setHover] = useState<{
    slug: string;
    x: number;
    y: number;
  } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [center, setCenter] = useState<{ slug: string; steps: 1 | 2 } | null>(
    null,
  );
  const [find, setFind] = useState("");
  const whole = useMemo(() => wikiGraph(articles), [articles]);
  const titles = useMemo(() => wikiTitleIndex(articles), [articles]);
  const middle = center && whole.at.get(center.slug);
  const graph = useMemo(
    () =>
      center && typeof middle === "number"
        ? wikiSubgraph(whole, wikiNeighborhood(whole, middle, center.steps))
        : whole,
    [whole, center, middle],
  );
  const counts = useMemo(() => countWikiKinds(graph.nodes), [graph]);
  const going = useRef(navigate);
  going.current = navigate;
  const [jump, setJump] = useState<{ slug: string } | null>(null);

  useEffect(() => {
    const made = new MapScene(
      canvas.current!,
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
      {
        hover: (slug, at) => setHover(slug ? { slug, ...at } : null),
        open: (slug) => going.current(wikiHref(slug)),
        select: setSelected,
        settled: (places) => rested.set(index, places),
      },
    );
    setScene(made);
    return () => made.destroy();
  }, [index]);
  const chosenKind =
    selected !== null && graph.at.has(selected)
      ? bySlug.get(selected)?.kind
      : undefined;
  const chosen =
    chosenKind && (!picked.size || picked.has(chosenKind)) ? selected : null;
  // Before the effects that move the camera: they aim beside the panel.
  useEffect(() => {
    if (!scene) return;
    const wide = canvas.current!.clientWidth >= 600;
    scene.cover(chosen && wide ? 336 : 0, chosen && !wide ? 220 : 0);
    scene.select(chosen);
  }, [scene, chosen]);
  useEffect(() => {
    if (!scene) return;
    setHover(null);
    scene.setGraph(graph, rested.get(index), graph === whole);
  }, [scene, graph, whole, index]);
  useEffect(() => scene?.setKinds(picked), [scene, picked]);
  // Last, so it wins over the fit that a new graph or filter asks for.
  useEffect(() => {
    if (jump) scene?.select(jump.slug, true);
  }, [scene, jump]);

  const show = (slug: string) => {
    if (picked.size && !picked.has(bySlug.get(slug)!.kind))
      setPicked(new Set());
    setSelected(slug);
    setJump({ slug });
    if (!graph.at.has(slug)) setCenter(null);
    stage.current?.scrollIntoView({ block: "nearest" });
  };
  const hovered = hover && bySlug.get(hover.slug);
  const hoveredAt = hover ? graph.at.get(hover.slug) : undefined;
  const box = canvas.current;
  useWikiHead({
    title: "Map",
    count: graph.nodes.length,
    meta: center
      ? `Around ${bySlug.get(center.slug)?.title}, ${links(graph.edges.length)}`
      : links(graph.edges.length),
  });
  if (articles.length < 2)
    return (
      <StateNotice
        kind="empty"
        icon={GraphIcon}
        title="The map needs two articles or more"
      />
    );
  return (
    <div className="wiki-map">
      <div className="wiki-tools">
        <WikiKindChips
          label="Kinds on the map"
          counts={counts}
          picked={picked}
          onPicked={setPicked}
          colored
        />
        <div className="wiki-map-tools">
          {center && (
            <>
              <SegmentedControl
                label="How far to go"
                value={String(center.steps)}
                size="sm"
                onChange={(steps) =>
                  setCenter({ ...center, steps: steps === "2" ? 2 : 1 })
                }
              >
                <SegmentedControlItem value="1" label="1 step" />
                <SegmentedControlItem value="2" label="2 steps" />
              </SegmentedControl>
              <Button
                label="Whole map"
                size="sm"
                variant="secondary"
                icon={<ArrowsOutIcon weight="regular" aria-hidden="true" />}
                onClick={() => setCenter(null)}
              />
            </>
          )}
          <WikiCombobox
            label="Find on the map"
            placeholder="Find on the map"
            index={titles}
            value={find}
            onValue={setFind}
            onPick={(article) => {
              setFind("");
              show(article.slug);
            }}
          />
        </div>
      </div>
      <div className="wiki-map-stage" ref={stage}>
        <canvas
          ref={canvas}
          role="img"
          tabIndex={0}
          aria-label={mapLabel(graph)}
          aria-describedby="wiki-map-keys"
          onKeyDown={(event) => {
            if (!scene || event.metaKey || event.ctrlKey || event.altKey)
              return;
            const act: Record<string, () => void> = {
              ArrowLeft: () => scene.pan(-80, 0),
              ArrowRight: () => scene.pan(80, 0),
              ArrowUp: () => scene.pan(0, -80),
              ArrowDown: () => scene.pan(0, 80),
              "+": () => scene.zoom(1.4),
              "=": () => scene.zoom(1.4),
              "-": () => scene.zoom(1 / 1.4),
              "0": () => scene.fit(),
              Escape: () => setSelected(null),
            };
            if (!act[event.key]) return;
            event.preventDefault();
            act[event.key]!();
          }}
        />
        <p id="wiki-map-keys" hidden>
          Arrow keys move the map, plus and minus zoom, zero fits it. The list
          below holds the same articles.
        </p>
        {hover && hovered && hoveredAt !== undefined && box && (
          <div
            className="wiki-map-card"
            aria-hidden="true"
            data-left={hover.x > box.clientWidth / 2 || undefined}
            data-up={hover.y > box.clientHeight / 2 || undefined}
            style={{ left: hover.x, top: hover.y }}
          >
            <About article={hovered} node={graph.nodes[hoveredAt]!} />
          </div>
        )}
        <div className="wiki-map-zoom">
          <IconButton
            label="Zoom in"
            tooltip="Zoom in"
            variant="secondary"
            icon={<PlusIcon weight="regular" aria-hidden="true" />}
            onClick={() => scene?.zoom(1.5)}
          />
          <IconButton
            label="Zoom out"
            tooltip="Zoom out"
            variant="secondary"
            icon={<MinusIcon weight="regular" aria-hidden="true" />}
            onClick={() => scene?.zoom(1 / 1.5)}
          />
          <IconButton
            label="Fit the map"
            tooltip="Fit the map"
            variant="secondary"
            icon={<ArrowsInIcon weight="regular" aria-hidden="true" />}
            onClick={() => scene?.fit()}
          />
        </div>
        {chosen !== null && (
          <Chosen
            article={bySlug.get(chosen)!}
            graph={graph}
            centered={center?.slug === chosen}
            onCenter={() => setCenter({ slug: chosen, steps: 1 })}
            onClose={() => {
              setSelected(null);
              canvas.current?.focus({ preventScroll: true });
            }}
          />
        )}
      </div>
      <Connected graph={graph} picked={picked} onShow={show} />
    </div>
  );
}
