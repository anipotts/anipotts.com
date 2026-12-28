import { siteConfig } from "@anipotts/content/public/site-config";
import type { EditorialRecord } from "@anipotts/content/editorial/record";
import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/VStack";
import { Fragment, useRef, type ComponentProps } from "react";
import { fieldKey, type DraftFieldValues } from "../../lib/draft-fields";
import type { DraftSession } from "../../lib/draft-session";
import type { EditorialImages } from "../../lib/editorial-images";
import { ArticleBody } from "./ArticleBody";
import { AutoSizeTextArea } from "./AutoSizeTextArea";
import { DocumentTitle } from "./DocumentTitle";
import { EditorOutline } from "./EditorOutline";
import { LinkInput } from "./LinkInput";
import { HomepageWritingSelection } from "./HomepageWritingSelection";
import { ProjectMedia } from "./ProjectMedia";
import { ProjectFieldControls, ProjectSections } from "./ProjectSections";
import { RichTextField } from "./RichTextField";
import { Banner, Button } from "./WritingControls";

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
  onEdit,
  onTyped,
  images,
  onField,
  onDraftTitle,
  onTitleEnter,
  onSectionEdit,
  onMediaEdit,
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
  homepageWritingOptions: ComponentProps<
    typeof HomepageWritingSelection
  >["options"];
  onEdit: (change: (source: string) => string) => void;
  /** A long text field holds typing it has not reported through onEdit. */
  onTyped: () => void;
  /** Saves and reopens images for the article body and project media. */
  images: EditorialImages;
  onField: (key: string, element: HTMLElement | null) => void;
  onDraftTitle: (title: string) => void;
  onTitleEnter: () => void;
  onSectionEdit: ComponentProps<typeof ProjectSections>["onEdit"];
  onMediaEdit: ComponentProps<typeof ProjectMedia>["onEdit"];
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
          onEdit((source) => {
            const oldBody = parseEditorialSource(source).body;
            return source.slice(0, source.length - oldBody.length) + body;
          });
        }}
      />
    </VStack>
  );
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
  return (
    <>
      {home && (
        <EditorOutline
          label="Homepage sections"
          items={[
            ...fields.flatMap((field) =>
              field.group
                ? [
                    {
                      id: `home-field-${fieldKey(field)}`,
                      label: field.group,
                    },
                  ]
                : [],
            ),
            { id: "home-featured-writing", label: "Featured writing" },
          ]}
        />
      )}
      <FormLayout className="editor-fields">
        {shown.map((field, index) => (
          <Fragment key={fieldKey(field)}>
            <VStack
              gap={2}
              // The homepage's one-line labels pair up; a section starts
              // its own row (styles/editor.css).
              data-section-start={field.group ? "" : undefined}
              data-short={field.short ? "" : undefined}
              id={home ? `home-field-${fieldKey(field)}` : undefined}
              ref={(element) => onField(fieldKey(field), element)}
            >
              {field.group && (
                <Heading level={2} className="editor-sections-title">
                  {field.group}
                  {field.group.startsWith("Shared ") && (
                    <span className="workspace-count">used on every page</span>
                  )}
                </Heading>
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
              {index === 0 ? (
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
                    onEdit((source) =>
                      setEditorialField(source, field.path, value),
                    )
                  }
                />
              ) : field.rich ? (
                <RichTextField
                  resetGeneration={replacement}
                  compact={record.kind === "writing" && index === 1}
                  limit={field.limit}
                  tools={home ? undefined : ["bold", "italic", "link"]}
                  flushRef={
                    record.kind === "writing" ? buffers.subtitle : undefined
                  }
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
                      const next = setEditorialField(source, field.path, value);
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
                    onEdit((source) =>
                      setEditorialField(source, field.path, value),
                    )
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
                    onEdit((source) =>
                      setEditorialField(source, field.path, value),
                    )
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
          </Fragment>
        ))}
        {home && parseable && (
          <VStack id="home-featured-writing" gap={0}>
            {draft.homepageWritingSlugs === null ? (
              <Banner
                role="alert"
                status="warning"
                title="Homepage article selection needs repair"
                endContent={
                  <Button
                    label="Edit source"
                    size="sm"
                    onClick={onEditSource}
                  />
                }
              />
            ) : (
              <HomepageWritingSelection
                value={draft.homepageWritingSlugs}
                options={homepageWritingOptions}
                limit={draft.homepageWritingLimit}
                disabled={disabled}
                onChange={(slugs) => {
                  if (disabled) return;
                  onEdit((source) =>
                    setEditorialField(
                      source,
                      ["sections", "latest_thoughts", "writing_slugs"],
                      slugs,
                    ),
                  );
                }}
              />
            )}
          </VStack>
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
    </>
  );
}
