import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import { Text } from "@astryxdesign/core/Text";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import {
  CaretDownIcon,
  CaretRightIcon,
  FunnelSimpleIcon,
} from "@phosphor-icons/react";
import { useHidePrivate } from "../../lib/hide-private";
import {
  decisionStatus,
  groups,
  modes,
  type Pickup,
  type ProjectList,
} from "../../lib/ops-projects";
import { PrivateReaderError } from "../../lib/private-reader-fetch";
import type { OpsStatusController } from "../../lib/ops-reader";
import { useOpsStatus } from "../hooks/useOpsStatus";
import type { OpsViewProps } from "../observability/frame";
import {
  CELL_WIDTHS,
  DataTable,
  DetailText,
  FilterBar,
  FilterMenu,
  HiddenBadge,
  RelativeTime,
  RowTitle,
  SampleBadge,
  StateNotice,
  StickyBar,
  WorkspacePage,
} from "../workspace/Workspace";

const destinations = new Map<string, readonly [string, string]>([
  ["jobs", ["Career", "/career"]],
  ["site", ["Edit portfolio", "/content/projects"]],
  ["health", ["Health", "/data/health"]],
  ["system", ["Alerts", "/observability/alerts"]],
  ["fleet", ["Status", "/observability/status"]],
  ["memory", ["Sources", "/data/sources"]],
] as const);

const scopeOf = (row: Pickup) =>
  row.scope ??
  (row.mode === "autonomous"
    ? "Approved work only."
    : "Wait for a direct request.");

type Reader = { controller?: OpsStatusController };
function Details({ row, controller }: { row: Pickup } & Reader) {
  const [result, setResult] = useState<
    Awaited<ReturnType<OpsStatusController["decision"]>> | string
  >();
  const check =
    controller &&
    row.group !== "experiment" &&
    row.mode !== "unreviewed" &&
    row.repo &&
    /^(anipotts|anipottsbuilds)\//i.test(row.repo);
  useEffect(() => {
    if (!check || !controller) return;
    const request = new AbortController();
    controller.decision(row.id, request.signal).then(
      (answer) => {
        if (!request.signal.aborted) setResult(answer);
      },
      (error) => {
        if (!request.signal.aborted)
          setResult(
            error instanceof PrivateReaderError &&
              [401, 403].includes(error.status)
              ? "Access refused"
              : decisionStatus.unavailable,
          );
      },
    );
    return () => request.abort();
  }, [check, controller, row.id]);
  const decision = typeof result === "object" ? result : undefined;
  const { issue, pr, next } = check ? (decision ?? {}) : row;
  const local = destinations.get(row.id);
  const root = row.repo && "https://github.com/" + row.repo;
  const external = {
    target: "_blank",
    rel: "noopener noreferrer",
    variant: "secondary" as const,
  };
  return (
    <VStack gap={3} id={"pickup-" + row.id}>
      {check && (
        <Text role="status" color="secondary">
          {decision ? (
            <>
              {decisionStatus[decision.status]}. Checked{" "}
              <RelativeTime value={decision.updatedAt} />
            </>
          ) : typeof result === "string" ? (
            result
          ) : (
            "Checking for questions…"
          )}
        </Text>
      )}
      {next && <Text>{next}</Text>}
      <Text color="secondary">{scopeOf(row)}</Text>
      {(local || root) && (
        <HStack gap={2} wrap="wrap">
          {local && <Button label={local[0]} href={local[1]} />}
          {root && (
            <>
              <Button {...external} label="Repository" href={root} />
              <Button
                {...external}
                label={issue ? "View issue #" + issue : "Issues"}
                href={root + "/issues" + (issue ? "/" + issue : "")}
              />
              <Button
                {...external}
                label={pr ? "Pull request #" + pr : "Pull requests"}
                href={root + (pr ? "/pull/" + pr : "/pulls")}
              />
            </>
          )}
        </HStack>
      )}
    </VStack>
  );
}

function List({ list, controller }: { list: ProjectList } & Reader) {
  const [query, search] = useState("");
  const [mode, choose] = useState("");
  const [open, select] = useState<string | null>(null);
  const needle = query.toLowerCase().trim();
  const filtered = Boolean(needle || mode);
  const rows = list.rows.filter(
    (row) =>
      (!mode || mode === row.mode) &&
      [row.id, row.name, row.repo, groups[row.group]].some((value) =>
        value?.toLowerCase().includes(needle),
      ),
  );
  const available = new Set(list.rows.map((row) => row.mode));
  return (
    <>
      <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
        <Text color="secondary">
          Open a row to check for decisions. Viewing a project never starts
          work.
        </Text>
        <Text type="supporting" color="secondary" role="status">
          {filtered && (
            <>
              {rows.length} of {list.rows.length} shown.{" "}
            </>
          )}
          Updated <RelativeTime value={list.updatedAt} />
        </Text>
      </HStack>
      <StickyBar>
        <FilterBar
          search={{
            label: "Search projects",
            value: query,
            onChange: (value) => {
              select(null);
              search(value);
            },
          }}
        >
          <FilterMenu
            label="Mode"
            icon={FunnelSimpleIcon}
            value={modes[mode as Pickup["mode"]] ?? "All"}
            isActive={!!mode}
            showLabel
          >
            <DropdownMenuRadioGroup
              label="Mode"
              value={mode}
              onChange={(value) => {
                select(null);
                choose(value);
              }}
            >
              <DropdownMenuRadioItem value="" label="All modes" />
              {Object.entries(modes)
                .filter(([key]) => available.has(key as Pickup["mode"]))
                .map(([value, label]) => (
                  <DropdownMenuRadioItem
                    key={value}
                    value={value}
                    label={label}
                  />
                ))}
            </DropdownMenuRadioGroup>
          </FilterMenu>
          {filtered && (
            <Button
              label="Clear filters"
              variant="ghost"
              onClick={() => {
                select(null);
                search("");
                choose("");
              }}
            />
          )}
        </FilterBar>
      </StickyBar>
      <DataTable<Pickup>
        label="Projects"
        tableId="project-pickup"
        noun={["entry", "entries"]}
        rowKey="id"
        rows={rows}
        searchActive={filtered}
        interactive
        phoneDetails
        groupBy={(row) => groups[row.group]}
        collapsibleGroups={!filtered}
        renderExpanded={(row) =>
          open === row.id && (
            <Details key={row.id} row={row} controller={controller} />
          )
        }
        columns={[
          {
            key: "name",
            header: "Name",
            render: (row) => (
              <RowTitle
                title={row.name}
                kind={groups[row.group]}
                icon={open === row.id ? CaretDownIcon : CaretRightIcon}
                mobile={
                  row.next && open !== row.id ? row.next : modes[row.mode]
                }
                expanded={open === row.id}
                controls={open === row.id ? "pickup-" + row.id : undefined}
                onSelect={() => select(open === row.id ? null : row.id)}
              />
            ),
          },
          {
            key: "mode",
            header: "Agent mode",
            width: CELL_WIDTHS.state,
            offPhone: true,
            render: (row) => modes[row.mode],
          },
          {
            key: "scope",
            header: "Scope or question",
            share: 0.62,
            min: 220,
            offPhone: true,
            render: (row) => (
              <DetailText lines={2}>
                {open === row.id
                  ? (row.repo ?? modes[row.mode])
                  : (row.next ?? scopeOf(row))}
              </DetailText>
            ),
          },
        ]}
      />
    </>
  );
}

function LiveList({ controller }: { controller: OpsStatusController }) {
  const [result, setResult] = useState<ProjectList | string>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    controller.projects(request.signal).then(
      (list) => {
        if (!request.signal.aborted) setResult(list);
      },
      (error) => {
        if (!request.signal.aborted)
          setResult(
            error instanceof PrivateReaderError &&
              [401, 403].includes(error.status)
              ? "Access refused"
              : "Couldn’t load projects",
          );
      },
    );
    return () => request.abort();
  }, [controller, attempt]);
  if (!result) return <Text role="status">Loading projects…</Text>;
  if (typeof result === "string")
    return (
      <StateNotice
        kind="error"
        title={result}
        action={
          <Button
            label="Try again"
            onClick={() => {
              setResult(undefined);
              retry((n) => n + 1);
            }}
          />
        }
      />
    );
  return <List list={result} controller={controller} />;
}

export function ProjectPickup({
  enabled,
  fixture,
  controller: injected,
}: OpsViewProps) {
  const hidden = useHidePrivate();
  const sample = import.meta.env.DEV && fixture !== undefined;
  const { controller, state } = useOpsStatus({
    enabled: enabled && !hidden && !sample,
    controller: injected,
  });
  return (
    <WorkspacePage
      title="Projects"
      badge={
        <>
          {sample && <SampleBadge />}
          <HiddenBadge />
        </>
      }
    >
      {hidden ? (
        <StateNotice kind="empty" title="Project details are hidden" />
      ) : sample ? (
        <List
          list={{
            updatedAt: "2026-12-29T17:20:00Z",
            rows: [
              {
                group: "project",
                mode: "autonomous",
                name: "Field notes",
                id: "field-notes",
                repo: "example/field-notes",
                next: "Which field study belongs in the next edition?",
                issue: 42,
                scope:
                  "Maintain approved features and fix confirmed regressions.",
              },
              {
                group: "project",
                mode: "on_request",
                name: "Type studies",
                id: "type-studies",
                scope: "Refine the type specimen before the next review.",
              },
              {
                group: "project",
                mode: "coach",
                name: "Geometry",
                id: "geometry",
                scope: "Offer hints and review exercises on request.",
              },
              {
                group: "operations",
                mode: "autonomous",
                name: "System",
                id: "system",
                scope: "Check backups and report drift.",
              },
              {
                group: "experiment",
                mode: "on_request",
                name: "Paper planes",
                id: "paper-planes",
              },
            ],
          }}
        />
      ) : !enabled ? (
        <StateNotice kind="not-connected" title="Projects are disconnected" />
      ) : controller && state.connection === "connected" ? (
        <LiveList controller={controller} />
      ) : ["idle", "connecting"].includes(state.connection) ? (
        <Text role="status">Connecting…</Text>
      ) : (
        <StateNotice
          kind="error"
          title={
            state.connection === "denied"
              ? "Access refused"
              : "Can’t reach the private reader"
          }
          action={
            <Button label="Try again" onClick={() => controller?.start()} />
          }
        />
      )}
    </WorkspacePage>
  );
}
