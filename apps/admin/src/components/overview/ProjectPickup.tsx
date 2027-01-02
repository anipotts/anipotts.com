import { useEffect, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import { Text } from "@astryxdesign/core/Text";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import {
  BellIcon,
  CaretDownIcon,
  ChatCircleIcon,
  GraduationCapIcon,
  LightningIcon,
  QuestionIcon,
  type Icon,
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

const modeIcons = {
  autonomous: LightningIcon,
  on_request: ChatCircleIcon,
  coach: GraduationCapIcon,
  reminder: BellIcon,
  unreviewed: QuestionIcon,
} satisfies Record<Pickup["mode"], Icon>;

function AgentMode({ mode }: { mode: Pickup["mode"] }) {
  const Glyph = modeIcons[mode];
  return (
    <HStack gap={1} vAlign="center" className="project-mode" data-mode={mode}>
      <Glyph
        aria-hidden="true"
        weight={mode === "autonomous" ? "fill" : "regular"}
      />
      {modes[mode]}
    </HStack>
  );
}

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
    <VStack gap={2} id={"pickup-" + row.id} className="project-details">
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
      {next && <Text className="project-question">{next}</Text>}
      <Text color="secondary">{scopeOf(row)}</Text>
      {(local || root) && (
        <HStack gap={2} wrap="wrap">
          {local && <Button label={local[0]} href={local[1]} />}
          {root && (
            <>
              {issue !== undefined && (
                <Button
                  {...external}
                  variant="primary"
                  label={"View issue #" + issue}
                  href={root + "/issues/" + issue}
                />
              )}
              {pr !== undefined && (
                <Button
                  {...external}
                  variant="primary"
                  label={"Pull request #" + pr}
                  href={root + "/pull/" + pr}
                />
              )}
              <Button {...external} label="Repository" href={root} />
              {!issue && (
                <Button {...external} label="Issues" href={root + "/issues"} />
              )}
              {!pr && (
                <Button
                  {...external}
                  label="Pull requests"
                  href={root + "/pulls"}
                />
              )}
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
  const matches = list.rows.filter((row) =>
    [row.id, row.name, row.repo, groups[row.group]].some((value) =>
      value?.toLowerCase().includes(needle),
    ),
  );
  const rows = mode ? matches.filter((row) => row.mode === mode) : matches;
  const available = new Set(list.rows.map((row) => row.mode));
  const choices = (Object.keys(modes) as Pickup["mode"][])
    .filter((key) => available.has(key))
    .map((value) => ({
      value,
      label: modes[value],
      count: matches.filter((row) => row.mode === value).length,
    }));
  const filter = (value: string) => {
    select(null);
    choose(value);
  };
  return (
    <>
      <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
        <Text color="secondary" type="supporting">
          Open a row to check decisions. No work starts here.
        </Text>
        <Text type="supporting" color="secondary" role="status">
          {filtered
            ? `${rows.length} of ${list.rows.length} shown`
            : `${list.rows.length} ${list.rows.length === 1 ? "entry" : "entries"}`}{" "}
          · Updated <RelativeTime value={list.updatedAt} />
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
          <HStack
            className="project-mode-filter"
            data-many={choices.length > 3}
          >
            <SegmentedControl
              label="Agent mode"
              size="sm"
              value={mode || "all"}
              onChange={(value) => filter(value === "all" ? "" : value)}
            >
              <SegmentedControlItem
                value="all"
                label={`All (${matches.length})`}
              />
              {choices.map(({ value, label, count }) => (
                <SegmentedControlItem
                  key={value}
                  value={value}
                  label={`${label} (${count})`}
                />
              ))}
            </SegmentedControl>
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
                onChange={filter}
              >
                <DropdownMenuRadioItem value="" label="All modes" />
                {choices.map(({ value, label }) => (
                  <DropdownMenuRadioItem
                    key={value}
                    value={value}
                    label={label}
                  />
                ))}
              </DropdownMenuRadioGroup>
            </FilterMenu>
          </HStack>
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
        emptyMessage={
          filtered ? "No projects match these filters." : "No projects to show."
        }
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
                  row.next && open !== row.id ? (
                    <DetailText lines={2}>{row.next}</DetailText>
                  ) : undefined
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
            render: (row) => <AgentMode mode={row.mode} />,
          },
          {
            key: "scope",
            header: "Scope or question",
            share: 0.78,
            min: 220,
            offPhone: true,
            render: (row) =>
              open === row.id ? (
                row.repo && <DetailText>{row.repo}</DetailText>
              ) : (
                <DetailText lines={2}>{row.next ?? scopeOf(row)}</DetailText>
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
