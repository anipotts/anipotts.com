import React, { useEffect, useRef, useState } from "react";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { VStack } from "@astryxdesign/core/VStack";
import {
  ImageInputError,
  imageShown,
  type EditorialImages,
} from "../../lib/editorial-images";
import { AdminPortalScope } from "../workspace/AdminUI";
import { AdminSkeleton } from "./AdminFeedback";
import { ArticleImageCrop } from "./ArticleImageCrop";
import { Banner } from "./WritingControls";

/** Crops a saved photo. The original stays stored; the text gets the crop. */
export function ImageCropDialog({
  src,
  images,
  onClose,
  onCropped,
}: {
  src: string;
  images: EditorialImages;
  onClose: () => void;
  /** Throws when the photo it was for is gone. */
  onCropped: (src: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef<AbortController | null>(null);
  useEffect(() => () => saving.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    setFile(null);
    setError("");
    images.load(src, controller.signal).then(
      (blob) => {
        if (!controller.signal.aborted)
          setFile(new File([blob], "original", { type: blob.type }));
      },
      () => {
        if (!controller.signal.aborted)
          setError("Couldn’t open this photo. Close this and try again.");
      },
    );
    return () => controller.abort();
  }, [images, src]);
  return (
    <Dialog
      isOpen
      purpose="form"
      width="min(calc(var(--spacing-10) * 12), calc(100vw - var(--spacing-6)))"
      maxHeight="calc(100dvh - var(--spacing-6))"
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <AdminPortalScope>
        <DialogHeader title="Crop" onOpenChange={onClose} />
        <VStack gap={3} padding={4} className="image-crop">
          {error ? (
            <Banner role="alert" status="error" title={error} />
          ) : file ? (
            <ArticleImageCrop
              file={file}
              busy={busy}
              onCancel={onClose}
              onApply={async (blob) => {
                const controller = new AbortController();
                saving.current = controller;
                setBusy(true);
                try {
                  const cropped = await images.upload(blob, controller.signal);
                  if (controller.signal.aborted) return;
                  await imageShown(cropped);
                  if (controller.signal.aborted) return;
                  onCropped(cropped);
                  onClose();
                } catch (reason) {
                  if (controller.signal.aborted) return;
                  throw reason instanceof ImageInputError
                    ? reason
                    : new ImageInputError(
                        "Couldn’t save this crop. Try again.",
                      );
                } finally {
                  if (!controller.signal.aborted) setBusy(false);
                }
              }}
            />
          ) : (
            <AdminSkeleton kind="history" />
          )}
        </VStack>
      </AdminPortalScope>
    </Dialog>
  );
}
