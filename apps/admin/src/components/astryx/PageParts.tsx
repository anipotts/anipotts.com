import {
  homepageProjects,
  workBucketProjects,
  type ProjectPlace,
  type WorkBucketId,
} from "@anipotts/content/public/project-order";
import type { EditorialRecord } from "@anipotts/content/editorial/record";
import { setEditorialField } from "@anipotts/content/editorial/source";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Switch } from "@astryxdesign/core/Switch";
import type { DraftFieldValues } from "../../lib/draft-fields";
import type { EditorialField } from "../../lib/editorial-fields";
import {
  homeSectionIsShown,
  homeSectionOrder,
  type HomeSectionId,
} from "../../lib/home-sections";
import { swapHomeSections } from "../../lib/swap-home-sections";
import { moveView } from "../../lib/motion";
import { RecordSelection, type RecordOption } from "./RecordSelection";
import { down, RowAction, up } from "./RowAction";
import { Banner, Button } from "./WritingControls";

/** A published project, and where it sits on the pages that list projects. */
export type ProjectOption = ProjectPlace & {
  title: string;
  /** Where its card is edited. */
  href?: string;
};
type OnEdit = (change: (source: string) => string) => void;

/** A saved draft can hold any YAML where a page's list belongs. */
const isList = (value: unknown): value is string[] | undefined =>
  value === undefined ||
  (Array.isArray(value) && value.every((slug) => typeof slug === "string"));

function SelectionRepair({
  title,
  onEditSource,
}: {
  title: string;
  onEditSource: () => void;
}) {
  return (
    <Banner
      role="alert"
      status="warning"
      title={title}
      endContent={
        <Button label="Edit source" size="sm" onClick={onEditSource} />
      }
    />
  );
}

/** A homepage section's title, with whether and where the page shows it. The
 * introduction is always there, and first. */
export function HomeSectionHeading({
  title,
  section,
  data,
  disabled,
  onEdit,
}: {
  title: string;
  section?: HomeSectionId;
  data: unknown;
  disabled: boolean;
  onEdit: OnEdit;
}) {
  const heading = (
    <Heading level={2} className="editor-sections-title">
      {title}
    </Heading>
  );
  if (!section || section === "intro") return heading;
  const order = homeSectionOrder(data).filter((id) => id !== "intro");
  const isLast = order.at(-1) === section;
  return (
    <HStack gap={2} vAlign="center" hAlign="between">
      {heading}
      <HStack gap={2} vAlign="center">
        <RowAction
          label={`Move ${title} ${isLast ? "up" : "down"}`}
          icon={isLast ? up : down}
          isDisabled={disabled}
          onClick={() => moveView(() => onEdit(swapHomeSections))}
        />
        <Switch
          label={`Show ${title}`}
          value={homeSectionIsShown(data, section)}
          isDisabled={disabled}
          onChange={(visible) =>
            onEdit((source) =>
              setEditorialField(
                source,
                ["sections", section, "visible"],
                visible,
              ),
            )
          }
        />
      </HStack>
    </HStack>
  );
}

/** The records a page lists after one of its fields. */
export function PageRecords({
  record,
  field,
  draft,
  writingOptions,
  projectOptions,
  disabled,
  onEdit,
  onEditSource,
}: {
  record: EditorialRecord;
  field: EditorialField;
  draft: DraftFieldValues;
  writingOptions: readonly RecordOption[];
  projectOptions: readonly ProjectOption[];
  disabled: boolean;
  onEdit: OnEdit;
  onEditSource: () => void;
}) {
  const data = draft.metadata;
  const set = (path: string[], slugs: string[]) =>
    onEdit((source) => setEditorialField(source, path, slugs));
  if (field.section === "latest_thoughts") {
    if (draft.homepageWritingSlugs === null)
      return (
        <SelectionRepair
          title="Homepage article selection needs repair"
          onEditSource={onEditSource}
        />
      );
    const section = ["sections", "latest_thoughts"];
    return (
      <RecordSelection
        label="Articles"
        noun="article"
        value={draft.homepageWritingSlugs}
        options={writingOptions}
        disabled={disabled}
        onChange={(slugs) =>
          onEdit((source) => {
            const next = setEditorialField(
              source,
              [...section, "writing_slugs"],
              slugs,
            );
            // The site stops at this many, so it follows the list.
            return slugs.length > draft.homepageWritingLimit
              ? setEditorialField(next, [...section, "limit"], slugs.length)
              : next;
          })
        }
      />
    );
  }
  if (field.section) {
    const id = field.section;
    const section =
      (data as { sections?: Record<string, { project_slugs?: string[] }> })
        .sections?.[id] ?? {};
    if (!isList(section.project_slugs))
      return (
        <SelectionRepair
          title="Homepage project selection needs repair"
          onEditSource={onEditSource}
        />
      );
    return (
      <RecordSelection
        label={id === "intro" ? "Experience" : "Projects"}
        noun="project"
        value={
          section.project_slugs ??
          homepageProjects(
            projectOptions,
            id === "intro" ? "experience" : "work",
            section,
          ).map((project) => project.slug)
        }
        options={projectOptions}
        disabled={disabled}
        onChange={(slugs) => set(["sections", id, "project_slugs"], slugs)}
      />
    );
  }
  if (record.id !== "work") return null;
  const bucket = (
    data as { buckets?: { id: WorkBucketId; project_slugs?: string[] }[] }
  ).buckets?.[Number(field.path[1])];
  if (!bucket) return null;
  if (!isList(bucket.project_slugs))
    return (
      <SelectionRepair
        title="Project order needs repair"
        onEditSource={onEditSource}
      />
    );
  const projects = workBucketProjects(
    projectOptions,
    bucket.id,
    bucket.project_slugs,
  );
  // One project has no order to choose.
  if (projects.length < 2) return null;
  return (
    <RecordSelection
      label="Order"
      noun="project"
      fixed
      value={projects.map((project) => project.slug)}
      options={projectOptions}
      disabled={disabled}
      onChange={(slugs) =>
        set(["buckets", field.path[1]!, "project_slugs"], slugs)
      }
    />
  );
}
