import { useCallback, useState } from "react";
import { siteConfig } from "@anipotts/content/public/site-config";
import { featuredCardDefaults } from "@anipotts/content/public/featured-card";
import { setEditorialField } from "@anipotts/content/editorial/source";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { ArrowRightIcon, XIcon } from "@phosphor-icons/react";
import {
  featuredCardIsShown,
  featuredCardText,
  removeFeaturedLogo,
  setFeaturedLogo,
  showFeaturedCard,
} from "../../lib/featured-card";
import type { EditorialImages } from "../../lib/editorial-images";
import { projectMediaPreview } from "../../lib/project-media-preview";
import {
  IconButton,
  Selector,
  TextInput,
} from "../workspace/WorkspaceControls";
import { ArticleImageUpload } from "./ArticleImageUpload";

type OnEdit = (change: (source: string) => string) => void;

/** The start of the homepage's featured card: whether it shows, how it reads
 * as it is typed, and its logo. Its words are ordinary fields after this. */
export function FeaturedCard({
  title,
  data,
  disabled,
  images,
  fieldError,
  onEdit,
  onImageEdit,
  onPendingChange,
}: {
  title: string;
  data: unknown;
  disabled: boolean;
  images: EditorialImages;
  fieldError: (key: string) => string | undefined;
  onEdit: OnEdit;
  /** An edit that arrives after an upload, when the draft may be gone. */
  onImageEdit: OnEdit;
  onPendingChange: (pending: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const pending = useCallback(
    (value: boolean) => {
      setBusy(value);
      onPendingChange(value);
    },
    [onPendingChange],
  );
  const src = featuredCardText(data, "logo_src");
  const alt = featuredCardText(data, "logo_alt");
  const tone = featuredCardText(data, "logo_tone");
  const copy = featuredCardText(data, "copy");
  const logo = src ? projectMediaPreview(src, siteConfig.url) : undefined;
  const status = (field: string) => {
    const message = fieldError(`featured.${field}`);
    return message ? { type: "error" as const, message } : undefined;
  };
  return (
    <VStack gap={4}>
      <HStack gap={2} vAlign="center" hAlign="between">
        <Heading level={2} className="editor-sections-title">
          {title}
        </Heading>
        <Switch
          label={`Show ${title}`}
          value={featuredCardIsShown(data)}
          isDisabled={disabled}
          onChange={(visible) =>
            onEdit((source) => showFeaturedCard(source, visible))
          }
        />
      </HStack>
      {/* A picture of the fields around it, which already say all of this. */}
      <Card
        aria-hidden="true"
        padding={4}
        elevation="low"
        className="featured-card-preview"
      >
        <HStack gap={4} wrap="wrap" vAlign="center">
          {logo && (
            <img
              src={logo}
              alt=""
              data-tone={tone}
              // The built-in wordmark's own shape holds its place as it loads.
              {...(src === featuredCardDefaults.logo_src && {
                width: 930,
                height: 320,
              })}
            />
          )}
          <VStack gap={1} className="featured-card-preview-words">
            <Text type="large" weight="semibold">
              {featuredCardText(data, "title")}
            </Text>
            {copy.trim() && <Text color="secondary">{copy}</Text>}
          </VStack>
          {featuredCardText(data, "link_href") && (
            <HStack gap={2} vAlign="center">
              <Text weight="medium">
                {featuredCardText(data, "link_label")}
              </Text>
              <ArrowRightIcon weight="regular" />
            </HStack>
          )}
        </HStack>
      </Card>
      <HStack
        gap={1}
        wrap="wrap"
        vAlign="center"
        className={src ? undefined : "editor-add-row"}
      >
        {src && <Text>Logo</Text>}
        <ArticleImageUpload
          name="logo"
          images={images}
          disabled={disabled}
          hasImage={Boolean(src)}
          existingSrc={logo && src}
          onUploaded={(uploaded) =>
            onImageEdit((source) => setFeaturedLogo(source, uploaded))
          }
          onPendingChange={pending}
        />
        {src && (
          <IconButton
            label="Remove logo"
            tooltip="Remove logo"
            variant="ghost"
            size="sm"
            icon={<XIcon weight="regular" aria-hidden="true" />}
            isDisabled={disabled || busy}
            onClick={() => onEdit(removeFeaturedLogo)}
          />
        )}
      </HStack>
      {src && (
        <>
          <TextInput
            label="What the logo shows"
            value={alt}
            isDisabled={disabled}
            status={status("logo_alt")}
            onChange={(value) =>
              onEdit((source) =>
                setEditorialField(source, ["featured", "logo_alt"], value),
              )
            }
          />
          <Selector
            label="Logo colors"
            value={tone}
            options={[
              { value: "default", label: "Original colors" },
              { value: "adaptive", label: "Match light and dark" },
            ]}
            isDisabled={disabled}
            status={status("logo_tone")}
            onChange={(value) =>
              onEdit((source) =>
                setEditorialField(source, ["featured", "logo_tone"], value),
              )
            }
          />
        </>
      )}
    </VStack>
  );
}
