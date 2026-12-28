import React, { type ReactNode } from "react";
import { AutoSizeTextArea } from "./AutoSizeTextArea";
import { LinkInput } from "./LinkInput";
import { ArticleDate } from "./ArticleDate";
import { TagInput } from "./TagInput";
import { Selector, TextInput } from "./WritingControls";
import { setArticleArtifactField } from "../../lib/article-artifact";
import { setOptionalField } from "../../lib/optional-field";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Collapsible, CollapsibleGroup } from "@astryxdesign/core/Collapsible";
import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";

export function ArticleSettings({
  source,
  address,
  disabled,
  onChange,
  errors,
  disclosure = true,
}: {
  disclosure?: boolean;
  errors: Map<string, string>;
  source: string;
  /** Where the article lives, as its own field. */
  address?: ReactNode;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const data = parseEditorialSource(source).data as Record<string, unknown>;
  const fieldStatus = (name: string) =>
    errors.has(name)
      ? { type: "error" as const, message: errors.get(name) }
      : undefined;
  const update = (name: string, value: unknown) =>
    onChange(setEditorialField(source, [name], value));
  const fields = (
    <FormLayout>
      <Selector
        label="Type"
        value={
          typeof data.content_type === "string" ? data.content_type : "article"
        }
        status={fieldStatus("content_type")}
        isDisabled={disabled}
        options={[
          { value: "article", label: "Article" },
          { value: "note", label: "Note" },
          { value: "playbook", label: "Playbook" },
        ]}
        onChange={(value) => update("content_type", value)}
      />
      {/* Publish sets this. Only a date set elsewhere leaves a choice. */}
      {data.status === "scheduled" && (
        <Selector
          label="On the website"
          value="scheduled"
          status={fieldStatus("status")}
          isDisabled={disabled}
          options={[
            { value: "scheduled", label: "Scheduled", disabled: true },
            { value: "published", label: "When you publish" },
          ]}
          onChange={(value) => {
            const next = setEditorialField(source, ["status"], value);
            onChange(
              data.published_at
                ? next
                : setEditorialField(
                    next,
                    ["published_at"],
                    new Date().toISOString(),
                  ),
            );
          }}
        />
      )}
      {(data.status === "published" || data.status === "scheduled") && (
        <ArticleDate
          label={
            data.status === "scheduled" ? "Scheduled date" : "Publication date"
          }
          value={
            data.status === "scheduled" ? data.scheduled_at : data.published_at
          }
          error={errors.get(
            data.status === "scheduled" ? "scheduled_at" : "published_at",
          )}
          disabled={disabled}
          onChange={(value) =>
            update(
              data.status === "scheduled" ? "scheduled_at" : "published_at",
              value,
            )
          }
        />
      )}
      <TagInput
        value={data.tags}
        disabled={disabled}
        error={errors.get("tags")}
        onChange={(tags) => update("tags", tags)}
      />
      <AutoSizeTextArea
        label="Opening note"
        description="A line in italics above the article."
        size="sm"
        value={typeof data.opening === "string" ? data.opening : ""}
        status={fieldStatus("opening")}
        isDisabled={disabled}
        onChange={(value) =>
          onChange(setOptionalField(source, "opening", value))
        }
      />
      <LinkInput
        label="Source or demo link"
        value={typeof data.artifact_url === "string" ? data.artifact_url : ""}
        status={fieldStatus("artifact_url")}
        isDisabled={disabled}
        onChange={(value) =>
          onChange(setArticleArtifactField(source, "artifact_url", value))
        }
      />
      <TextInput
        label="Link label"
        description="Optional text shown with the link on the article."
        value={
          typeof data.artifact_label === "string" ? data.artifact_label : ""
        }
        status={fieldStatus("artifact_label")}
        isDisabled={disabled}
        onChange={(value) =>
          onChange(setArticleArtifactField(source, "artifact_label", value))
        }
      />
      <Selector
        label="Link type"
        value={typeof data.artifact_type === "string" ? data.artifact_type : ""}
        status={fieldStatus("artifact_type")}
        isDisabled={disabled}
        options={[
          { value: "", label: "Not specified" },
          { value: "repo", label: "Repository" },
          { value: "gist", label: "Gist" },
          { value: "demo", label: "Demo" },
          { value: "screenshot", label: "Screenshot" },
          { value: "recording", label: "Recording" },
        ]}
        onChange={(value) =>
          onChange(setArticleArtifactField(source, "artifact_type", value))
        }
      />
      {address}
    </FormLayout>
  );
  return disclosure ? (
    <CollapsibleGroup type="multiple">
      <Collapsible value="article-details" trigger="Properties">
        {fields}
      </Collapsible>
    </CollapsibleGroup>
  ) : (
    fields
  );
}
