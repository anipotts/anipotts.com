import {
  IconButton,
  TextInput,
  Selector,
} from "../workspace/WorkspaceControls";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Heading } from "@astryxdesign/core/Heading";
import { XIcon } from "@phosphor-icons/react";
import { Text } from "@astryxdesign/core/Text";
import { parseEditorialSource } from "@anipotts/content/editorial/source";
import { ArticleImageUpload } from "./ArticleImageUpload";
import {
  projectIconOptions,
  type ProjectMediaEdit,
  type ProjectBaseMediaEdit,
} from "../../lib/project-media";
import type { EditorialImages } from "../../lib/editorial-images";
import { projectMediaPreview } from "../../lib/project-media-preview";

export function ProjectMedia({
  source,
  errors,
  disabled,
  siteUrl,
  images,
  onEdit,
  onPendingChange,
  storyIndex,
}: {
  storyIndex?: number;
  source: string;
  errors: Map<string, string>;
  disabled?: boolean;
  siteUrl: string;
  images: EditorialImages;
  onEdit: (edit: ProjectMediaEdit) => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const data = parseEditorialSource(source).data as Record<string, unknown>;
  const identity = (data.identity ?? {}) as Record<string, unknown>;
  const section =
    storyIndex === undefined
      ? undefined
      : ((Array.isArray(data.story) ? data.story[storyIndex] : undefined) as
          Record<string, unknown> | undefined);
  const expectedSection = JSON.stringify(section);
  const mediaLabel =
    storyIndex === undefined ? "Cover image" : `Story ${storyIndex + 1} image`;
  const emit = (edit: ProjectBaseMediaEdit) => {
    if (storyIndex === undefined) onEdit(edit);
    else if (section)
      onEdit({ type: "story-media", index: storyIndex, expectedSection, edit });
  };
  const preview = (
    storyIndex === undefined ? data.preview_media : section?.media
  ) as Record<string, unknown> | null | undefined;
  const [busy, setBusy] = useState(false);
  const pending = useRef({ logo: false, preview: false });
  const notify = useRef(onPendingChange);
  notify.current = onPendingChange;
  const blocked = useRef(disabled);
  blocked.current = disabled;
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      notify.current(false);
    };
  }, []);
  const logoPending = useCallback((value: boolean) => {
    pending.current.logo = value;
    setBusy(value || pending.current.preview);
    notify.current(value || pending.current.preview);
  }, []);
  const previewPending = useCallback((value: boolean) => {
    pending.current.preview = value;
    setBusy(value || pending.current.logo);
    notify.current(value || pending.current.logo);
  }, []);
  const status = (field: string) => {
    const path =
      storyIndex === undefined
        ? field
        : field.replace("preview_media", `story.${storyIndex}.media`);
    return errors.has(path)
      ? { type: "error" as const, message: errors.get(path) }
      : undefined;
  };
  const logoSrc = projectMediaPreview(identity.logo_src, siteUrl);
  const previewSrc = projectMediaPreview(preview?.src, siteUrl);
  const upload = (slot: "logo" | "preview", src: string) => {
    if (active.current && !blocked.current) emit({ type: "upload", slot, src });
  };
  return (
    <VStack gap={4}>
      <VStack gap={4}>
        {storyIndex === undefined && (
          <Heading level={2} className="editor-sections-title">
            Cover image
          </Heading>
        )}
        <HStack
          gap={1}
          wrap="wrap"
          vAlign="center"
          className={preview ? "editor-media-row" : "editor-add-row"}
        >
          {preview &&
            (previewSrc && preview.kind !== "video" ? (
              <img
                src={previewSrc}
                alt={String(preview.alt ?? "")}
                className="editor-media-thumb"
                data-fit={preview.fit === "contain" ? "contain" : "cover"}
              />
            ) : (
              <Text
                type="supporting"
                color="secondary"
                className="editor-address-path"
              >
                {String(preview.src ?? "")}
              </Text>
            ))}
          <ArticleImageUpload
            name={
              storyIndex === undefined
                ? "cover image"
                : `story ${storyIndex + 1} image`
            }
            images={images}
            disabled={disabled}
            hasImage={Boolean(preview)}
            existingSrc={
              previewSrc &&
              preview?.kind === "image" &&
              typeof preview.src === "string"
                ? preview.src
                : undefined
            }
            onUploaded={(src) => upload("preview", src)}
            onPendingChange={previewPending}
          />
          {preview && (
            <IconButton
              label={
                storyIndex === undefined
                  ? "Remove cover image"
                  : `Remove story ${storyIndex + 1} image`
              }
              tooltip="Remove"
              variant="ghost"
              size="sm"
              icon={<XIcon weight="regular" aria-hidden="true" />}
              isDisabled={disabled || busy}
              onClick={() => emit({ type: "remove", slot: "preview" })}
            />
          )}
        </HStack>
        {preview && (
          <>
            <TextInput
              label={
                storyIndex === undefined
                  ? "What the cover image shows"
                  : `What the story ${storyIndex + 1} image shows`
              }
              value={String(preview.alt ?? "")}
              isDisabled={disabled}
              status={status("preview_media.alt")}
              onChange={(value) => emit({ type: "preview-alt", value })}
            />
            <TextInput
              label={`${mediaLabel} caption`}
              value={String(preview.caption ?? "")}
              isDisabled={disabled}
              status={status("preview_media.caption")}
              onChange={(value) => emit({ type: "preview-caption", value })}
            />
            <Selector
              label={`${mediaLabel} fit`}
              value={preview.fit === "contain" ? "contain" : "cover"}
              options={[
                { value: "cover", label: "Fill the frame" },
                { value: "contain", label: "Show all of it" },
              ]}
              isDisabled={disabled}
              status={status("preview_media.fit")}
              onChange={(value) =>
                emit({
                  type: "preview-fit",
                  value: value as "cover" | "contain",
                })
              }
            />
          </>
        )}
      </VStack>
      {storyIndex === undefined && (
        <VStack gap={4}>
          <Heading level={2} className="editor-sections-title">
            Logo
          </Heading>
          <HStack
            gap={1}
            wrap="wrap"
            vAlign="center"
            className={logoSrc ? "editor-media-row" : "editor-add-row"}
          >
            {logoSrc && (
              <img
                src={logoSrc}
                alt={String(identity.logo_alt ?? "")}
                className="editor-media-thumb"
                data-fit="contain"
              />
            )}
            <ArticleImageUpload
              name="logo"
              images={images}
              disabled={disabled}
              hasImage={Boolean(identity.logo_src)}
              existingSrc={
                logoSrc && typeof identity.logo_src === "string"
                  ? identity.logo_src
                  : undefined
              }
              onUploaded={(src) => upload("logo", src)}
              onPendingChange={logoPending}
            />
            {Boolean(identity.logo_src) && (
              <IconButton
                label="Remove logo"
                tooltip="Remove logo"
                variant="ghost"
                size="sm"
                icon={<XIcon weight="regular" aria-hidden="true" />}
                isDisabled={disabled || busy}
                onClick={() => emit({ type: "remove", slot: "logo" })}
              />
            )}
          </HStack>
          {!identity.logo_src && (
            <Selector
              label="Icon when there’s no logo"
              value={String(identity.icon ?? "")}
              options={[
                ...projectIconOptions,
                ...(identity.icon &&
                !projectIconOptions.some(
                  (option) => option.value === identity.icon,
                )
                  ? [
                      {
                        value: String(identity.icon),
                        label: `Current: ${String(identity.icon)}`,
                      },
                    ]
                  : []),
              ]}
              isDisabled={disabled || busy}
              status={status("identity.icon")}
              onChange={(value) => emit({ type: "icon", value })}
            />
          )}
          {Boolean(identity.logo_src) && (
            <Selector
              label="Logo colors"
              value={String(identity.logo_tone ?? "default")}
              options={[
                { value: "default", label: "Original colors" },
                { value: "light", label: "Light logo" },
                { value: "adaptive", label: "Match light and dark" },
              ]}
              isDisabled={disabled}
              status={status("identity.logo_tone")}
              onChange={(value) =>
                emit({
                  type: "logo-tone",
                  value: value as "default" | "light" | "adaptive",
                })
              }
            />
          )}
          {Boolean(identity.logo_src || identity.logo_alt) && (
            <TextInput
              label="What the logo shows"
              value={String(identity.logo_alt ?? "")}
              isDisabled={disabled}
              status={status("identity.logo_alt")}
              onChange={(value) => emit({ type: "logo-alt", value })}
            />
          )}
        </VStack>
      )}
    </VStack>
  );
}
