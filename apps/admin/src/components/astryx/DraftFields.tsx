import { siteConfig } from "@anipotts/content/public/site-config";
import type { EditorialRecord } from "@anipotts/content/editorial/record";
import {
  setEditorialBody,
  setEditorialField,
} from "@anipotts/content/editorial/source";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/VStack";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import {
  Fragment,
  useCallback,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { fieldKey, type DraftFieldValues } from "../../lib/draft-fields";
import type { DraftSession } from "../../lib/draft-session";
import type { EditorialField } from "../../lib/editorial-fields";
import type { EditorialImages } from "../../lib/editorial-images";
import { setOptionalField } from "../../lib/optional-field";
import type { WorkflowStepEdit } from "../../lib/workflow-steps";
import { ArticleBody } from "./ArticleBody";
import { AutoSizeTextArea } from "./AutoSizeTextArea";
import { DocumentTitle } from "./DocumentTitle";
import { FeaturedCard } from "./FeaturedCard";
import { EditorOutline } from "./EditorOutline";
import { LinkInput } from "./LinkInput";
import {
  HomeSectionHeading,
  PageRecords,
  type ProjectOption,
} from "./PageParts";
import { ProjectMedia } from "./ProjectMedia";
import { ProjectFieldControls, ProjectSections } from "./ProjectSections";
import {
  AddWorkflowStep,
  WorkflowApps,
  WorkflowStepActions,
} from "./WorkflowSteps";
import { RichTextField } from "./RichTextField";
import type { RecordOption } from "./RecordSelection";

/**
 * The form for one draft. It draws what it is given and reports what the
 * author does. Saving, publishing and moving between views belong to the
 * editor around it.
 */
export function DraftFields({
  record,
  draft,
  source,
  disabled,
  uploading,
  replacement,
  buffers,
  fieldError,
  homepageWritingOptions,
  projectOptions,
  onEdit,
  onTyped,
  images,
  onField,
  onDraftTitle,
  onTitleEnter,
  onSectionEdit,
  onStepEdit,
  onMediaEdit,
  onImageEdit,
  onMediaPending,
  onEditSource,
}: {
  record: EditorialRecord;
  draft: DraftFieldValues;
  source: string;
  disabled: boolean;
  /** Project sections hold still while an image upload could move them. */
  uploading: boolean;
  /** Changes when the text is replaced from outside the form. */
  replacement: number;
  /** Where the long text fields register how to hand over their typing. */
  buffers: DraftSession["buffers"];
  /** The problem to show under a field, if the author should see it yet. */
  fieldError: (key: string) => string | undefined;
  homepageWritingOptions: readonly RecordOption[];
  /** Published projects, for the pages that list them. */
  projectOptions: readonly ProjectOption[];
  onEdit: (change: (source: string) => string) => void;
  /** A long text field holds typing it has not reported through onEdit. */
  onTyped: () => void;
  /** Saves and reopens images for the article body and project media. */
  images: EditorialImages;
  onField: (key: string, element: HTMLElement | null) => void;
  onDraftTitle: (title: string) => void;
  onTitleEnter: () => void;
  onSectionEdit: ComponentProps<typeof ProjectSections>["onEdit"];
  onStepEdit: (edit: WorkflowStepEdit) => void;
  onMediaEdit: ComponentProps<typeof ProjectMedia>["onEdit"];
  /** An edit an upload makes once it finishes. */
  onImageEdit: (change: (source: string) => string) => void;
  onMediaPending: (slot: string, pending: boolean) => void;
  onEditSource: () => void;
}) {
  const { fields, values, errors, parseable } = draft;
  const home = record.kind === "page" && record.id === "home";
  // An opening note is rare, so it waits in Properties.
  const shown =
    record.kind === "writing"
      ? fields.filter((field) => fieldKey(field) !== "opening")
      : fields;
  const mediaPending = useRef(onMediaPending);
  mediaPending.current = onMediaPending;
  const featuredPending = useCallback(
    (pending: boolean) => mediaPending.current("featured", pending),
    [],
  );
  const articleBody = useRef<HTMLDivElement>(null);
  const media = (storyIndex?: number) => {
    const slot = storyIndex === undefined ? "project" : `story-${storyIndex}`;
    return (
      <ProjectMedia
        images={images}
        key={slot}
        storyIndex={storyIndex}
        source={source}
        errors={errors}
        disabled={disabled}
        siteUrl={siteConfig.url}
        onEdit={onMediaEdit}
        onPendingChange={(pending) => onMediaPending(slot, pending)}
      />
    );
  };
  const body = (label?: string) => (
    <VStack gap={0} ref={articleBody}>
      <ArticleBody
        images={images}
        resetGeneration={replacement}
        flushRef={buffers.body}
        onDirty={onTyped}
        value={draft.body}
        label={label}
        disabled={disabled}
        onChange={(body) => {
          onEdit((source) => setEditorialBody(source, body));
        }}
      />
    </VStack>
  );
  const [sharedOpen, setSharedOpen] = useState(false);
  // Something to fix is never folded away, nor folded up once it is fixed.
  if (
    !sharedOpen &&
    fields.some((field) => field.shared && fieldError(fieldKey(field)))
  )
    setSharedOpen(true);
  /** The page's own name for itself, wherever its section sits. */
  const titleKey = home ? "sections.intro.heading" : fieldKey(fields[0]!);
  /** Whether a list of records follows this field: after a homepage
   * section's last field, or a Work page group's label. */
  const listEnding = (index: number) => {
    const { section, path } = shown[index]!;
    if (record.kind !== "page") return false;
    return section
      ? shown[index + 1]?.section !== section
      : path[0] === "buckets";
  };
  /** The story whose last field this is: its photo goes right after it. */
  const storyEnding = (index: number) => {
    const [kind, section] = shown[index]!.path;
    const next = shown[index + 1]?.path;
    return record.kind === "work" &&
      kind === "story" &&
      !(next?.[0] === "story" && next[1] === section)
      ? Number(section)
      : undefined;
  };
  const drawField = (field: EditorialField, index: number) => (
    <Fragment key={fieldKey(field)}>
      {field.group && (
        <VStack data-section-start="" id={`home-field-${fieldKey(field)}`}>
          {parseable && field.path[0] === "featured" ? (
            <FeaturedCard
              title={field.group}
              data={draft.metadata}
              disabled={disabled}
              images={images}
              fieldError={fieldError}
              onEdit={onEdit}
              onImageEdit={onImageEdit}
              onPendingChange={featuredPending}
            />
          ) : (
            <HomeSectionHeading
              title={field.group}
              section={parseable ? field.section : undefined}
              data={draft.metadata}
              disabled={disabled}
              onEdit={onEdit}
            />
          )}
        </VStack>
      )}
      <VStack
        gap={2}
        // The homepage's one-line labels pair up (styles/editor.css).
        data-short={field.short ? "" : undefined}
        ref={(element) => onField(fieldKey(field), element)}
      >
        {parseable && field.path[0] === "workflow" && (
          <WorkflowStepActions
            data={draft.metadata}
            path={field.path}
            disabled={disabled}
            onEdit={onStepEdit}
          />
        )}
        {record.kind === "work" && parseable && (
          <ProjectFieldControls
            data={draft.metadata}
            path={field.path}
            position="before"
            disabled={uploading || disabled}
            onEdit={onSectionEdit}
          />
        )}
        {fieldKey(field) === titleKey ? (
          <DocumentTitle
            resetGeneration={replacement}
            key={fieldKey(field)}
            label={field.label}
            value={values[index] ?? ""}
            disabled={!parseable || disabled}
            error={fieldError(fieldKey(field))}
            flushRef={buffers.title}
            onDirty={onTyped}
            onEnter={onTitleEnter}
            onDraftTitle={onDraftTitle}
            onCommit={(value) =>
              onEdit((source) => setEditorialField(source, field.path, value))
            }
          />
        ) : field.rich ? (
          <RichTextField
            resetGeneration={replacement}
            compact={record.kind === "writing" && index === 1}
            limit={field.limit}
            tools={home ? undefined : ["bold", "italic", "link"]}
            flushRef={record.kind === "writing" ? buffers.subtitle : undefined}
            onDirty={record.kind === "writing" ? onTyped : undefined}
            key={fieldKey(field)}
            label={field.label}
            placeholder={field.placeholder}
            onEnter={
              record.kind === "writing"
                ? () =>
                    articleBody.current
                      ?.querySelector<HTMLElement>('[role="textbox"]')
                      ?.focus()
                : undefined
            }
            validationError={fieldError(fieldKey(field))}
            value={values[index] ?? ""}
            disabled={!parseable || disabled}
            onChange={(value) => {
              onEdit((source) => {
                const next = field.optional
                  ? setOptionalField(source, field.path, value)
                  : setEditorialField(source, field.path, value);
                return field.formatPath
                  ? setEditorialField(next, field.formatPath, "markdown")
                  : next;
              });
            }}
          />
        ) : field.link ? (
          <LinkInput
            key={fieldKey(field)}
            label={field.label}
            status={
              fieldError(fieldKey(field))
                ? { type: "error", message: fieldError(fieldKey(field)) }
                : undefined
            }
            value={values[index] ?? ""}
            isDisabled={!parseable || disabled}
            onChange={(value) =>
              onEdit((source) => setEditorialField(source, field.path, value))
            }
          />
        ) : (
          <AutoSizeTextArea
            key={fieldKey(field)}
            label={field.label}
            status={
              fieldError(fieldKey(field))
                ? {
                    type: "error",
                    message: fieldError(fieldKey(field)),
                  }
                : undefined
            }
            value={values[index] ?? ""}
            isDisabled={!parseable || disabled}
            onChange={(value) =>
              onEdit((source) => setEditorialField(source, field.path, value))
            }
          />
        )}
        {record.kind === "work" && parseable && (
          <ProjectFieldControls
            data={draft.metadata}
            path={field.path}
            position="after"
            disabled={uploading || disabled}
            onEdit={onSectionEdit}
          />
        )}
        {parseable &&
          storyEnding(index) !== undefined &&
          media(storyEnding(index))}
      </VStack>
      {/* The page shows this text before the stories. */}
      {record.kind === "work" &&
        parseable &&
        fieldKey(field) === "description" &&
        body("Main text")}
      {parseable && field.path[0] === "workflow" && (
        <WorkflowApps
          data={draft.metadata}
          path={field.path}
          disabled={disabled}
          onChange={(path, value) =>
            onEdit((source) => setEditorialField(source, path, value))
          }
        />
      )}
      {parseable &&
        field.path[1] === "steps" &&
        shown[index + 1]?.path[1] !== "steps" && (
          <AddWorkflowStep
            data={draft.metadata}
            disabled={disabled}
            onEdit={onStepEdit}
          />
        )}
      {parseable && listEnding(index) && (
        <PageRecords
          record={record}
          field={field}
          draft={draft}
          writingOptions={homepageWritingOptions}
          projectOptions={projectOptions}
          disabled={disabled}
          onEdit={onEdit}
          onEditSource={onEditSource}
        />
      )}
    </Fragment>
  );
  return (
    <>
      {home && (
        <EditorOutline
          label="Homepage sections"
          items={[
            ...fields.flatMap((field) =>
              field.group && !field.shared
                ? [{ id: `home-field-${fieldKey(field)}`, label: field.group }]
                : [],
            ),
            { id: "home-every-page", label: "Every page" },
          ]}
        />
      )}
      <FormLayout className="editor-fields">
        {shown.map((field, index) =>
          field.shared ? null : drawField(field, index),
        )}
        {record.kind === "work" && parseable && (
          <ProjectSections
            source={source}
            errors={errors}
            disabled={uploading || disabled}
            onEdit={onSectionEdit}
          />
        )}
        {record.kind === "work" && parseable && media()}
        {record.kind === "writing" && parseable && body()}
      </FormLayout>
      {home && (
        <VStack id="home-every-page" gap={0}>
          <Collapsible
            trigger={
              <Heading level={2} className="editor-sections-title">
                Every page
                <span className="workspace-count">
                  navigation, footer and search
                </span>
              </Heading>
            }
            isOpen={sharedOpen}
            onOpenChange={setSharedOpen}
          >
            <FormLayout className="editor-fields">
              {shown.map((field, index) =>
                field.shared ? drawField(field, index) : null,
              )}
            </FormLayout>
          </Collapsible>
        </VStack>
      )}
    </>
  );
}
