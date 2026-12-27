import { useEffect, useRef, useState } from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { PlusIcon } from "@phosphor-icons/react";
import { editorialMediaPrefix } from "../../lib/editorial-media";
import {
  ImageInputError,
  type EditorialImages,
} from "../../lib/editorial-images";
import { ImageCropDialog } from "./ImageCropDialog";
import { Button } from "./WritingControls";

/** The buttons for one picture: add it, then replace or crop it. */
export function ArticleImageUpload({
  name,
  images,
  disabled,
  onUploaded,
  onPendingChange,
  existingSrc,
  hasImage = Boolean(existingSrc),
}: {
  /** What the picture is, as in "Add cover image". */
  name: string;
  images: EditorialImages;
  disabled?: boolean;
  onUploaded: (src: string) => void;
  onPendingChange: (pending: boolean) => void;
  /** The stored picture, when it can be cropped. */
  existingSrc?: string;
  hasImage?: boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const uploading = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [failed, setFailed] = useState<{ file: File; message: string }>();
  useEffect(() => () => uploading.current?.abort(), []);
  useEffect(() => {
    onPendingChange(busy || cropping);
  }, [busy, cropping, onPendingChange]);
  useEffect(() => () => onPendingChange(false), [onPendingChange]);
  const upload = async (file: File) => {
    if (uploading.current || disabled) return;
    const controller = new AbortController();
    uploading.current = controller;
    setBusy(true);
    setFailed(undefined);
    try {
      // A file that is no picture stops here, before anything is sent.
      (await createImageBitmap(file)).close();
      controller.signal.throwIfAborted();
      const src = await images.upload(file, controller.signal);
      if (!controller.signal.aborted) onUploaded(src);
    } catch (error) {
      if (!controller.signal.aborted)
        setFailed({
          file,
          message:
            error instanceof ImageInputError
              ? error.message
              : "Couldn’t save the image. Try again.",
        });
    } finally {
      if (!controller.signal.aborted) {
        uploading.current = null;
        setBusy(false);
      }
    }
  };
  const isOff = disabled || busy;
  const canCrop =
    existingSrc?.startsWith(editorialMediaPrefix) &&
    !existingSrc.endsWith(".gif");
  return (
    <>
      <HStack gap={1} wrap="wrap" vAlign="center">
        <Button
          label={`${hasImage ? "Replace" : "Add"} ${name}`}
          icon={
            hasImage ? undefined : (
              <PlusIcon weight="regular" aria-hidden="true" />
            )
          }
          size="sm"
          variant="ghost"
          isDisabled={isOff}
          isLoading={busy}
          onClick={() => picker.current?.click()}
        >
          {hasImage ? "Replace" : `Add ${name}`}
        </Button>
        {canCrop && (
          <Button
            label={`Crop ${name}`}
            size="sm"
            variant="ghost"
            isDisabled={isOff}
            onClick={() => setCropping(true)}
          >
            Crop
          </Button>
        )}
        {failed && (
          <>
            <Text role="alert" color="secondary">
              {failed.message}
            </Text>
            <Button
              label="Try again"
              size="sm"
              variant="ghost"
              isDisabled={isOff}
              onClick={() => void upload(failed.file)}
            />
          </>
        )}
      </HStack>
      <input
        ref={picker}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        aria-label={`Choose ${name}`}
        hidden
        disabled={isOff}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          // The same picture can be picked again.
          event.currentTarget.value = "";
          if (file) void upload(file);
        }}
      />
      {cropping && existingSrc && (
        <ImageCropDialog
          src={existingSrc}
          images={images}
          onClose={() => setCropping(false)}
          onCropped={(src) => {
            if (disabled) throw new ImageInputError("This can’t change now.");
            onUploaded(src);
          }}
        />
      )}
    </>
  );
}
