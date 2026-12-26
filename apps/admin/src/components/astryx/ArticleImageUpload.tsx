import React, { useEffect, useRef, useState } from "react";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Button } from "./WritingControls";
import { VStack } from "@astryxdesign/core/VStack";
import { editorialMediaPrefix } from "../../lib/editorial-media";
import {
  ImageInputError,
  type EditorialImages,
} from "../../lib/editorial-images";
import { ArticleImageCrop } from "./ArticleImageCrop";

export function ArticleImageUpload({
  images,
  disabled,
  onUploaded,
  onPendingChange,
  initialFile,
  existingSrc,
  startCropping = false,
}: {
  images: EditorialImages;
  disabled?: boolean;
  onUploaded: (src: string) => void;
  onPendingChange: (pending: boolean) => void;
  initialFile?: File | null;
  existingSrc?: string;
  startCropping?: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const mounted = useRef(true);
  const uploadController = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      uploadController.current?.abort();
      uploadController.current = null;
      pending.current = false;
    };
  }, []);
  const [cropping, setCropping] = useState(false);
  const [original, setOriginal] = useState("");
  useEffect(() => {
    if (
      !existingSrc?.startsWith(editorialMediaPrefix) ||
      initialFile ||
      disabled
    )
      return;
    const controller = new AbortController();
    let loading = true;
    setBusy(true);
    images
      .load(existingSrc, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        setFile(new File([blob], "original-image", { type: blob.type }));
        setOriginal(existingSrc);
        setCropping(startCropping && blob.type !== "image/gif");
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof ImageInputError
              ? error.message
              : "Couldn’t load this image. Choose its original file to crop it.",
          );
      })
      .finally(() => {
        loading = false;
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => {
      controller.abort();
      // An aborted load's finally still runs but skips setBusy because the
      // signal is aborted, so release busy here while the load still owns it.
      // Once the load settles, busy may belong to an upload in progress.
      if (loading) setBusy(false);
    };
  }, [images, existingSrc, initialFile, disabled, startCropping]);
  useEffect(() => {
    if (initialFile && !disabled) {
      setFile(initialFile);
      void upload(initialFile);
    }
  }, [initialFile, disabled]);
  useEffect(() => {
    onPendingChange(busy || cropping);
  }, [busy, cropping, onPendingChange]);
  useEffect(() => () => onPendingChange(false), [onPendingChange]);
  async function upload(selected: File) {
    if (pending.current || disabled) return;
    pending.current = true;
    const controller = new AbortController();
    uploadController.current = controller;
    setBusy(true);
    setError("");
    try {
      const decoded = await createImageBitmap(selected);
      decoded.close();
      controller.signal.throwIfAborted();
      const src = await images.upload(selected, controller.signal);
      if (!mounted.current || controller.signal.aborted) return;
      setOriginal(src);
      onUploaded(src);
    } catch (error) {
      if (!mounted.current || controller.signal.aborted) return;
      setError(
        error instanceof ImageInputError
          ? error.message
          : "Couldn’t save the image. Try again.",
      );
    } finally {
      if (uploadController.current === controller) {
        uploadController.current = null;
        if (mounted.current) setBusy(false);
        pending.current = false;
      }
    }
  }
  return (
    <VStack gap={2}>
      <FileInput
        label="Upload image"
        value={file}
        mode="dropzone"
        accept="image/jpeg,image/png,image/webp,image/gif"
        maxSize={10 * 1024 * 1024}
        isDisabled={disabled || busy || cropping}
        isLoading={busy}
        status={error ? { type: "error", message: error } : undefined}
        onChange={(value) => {
          const selected = Array.isArray(value) ? (value[0] ?? null) : value;
          setFile(selected);
          setOriginal("");
          setCropping(false);
          setError("");
          if (selected) void upload(selected);
        }}
      />
      {file && file.type !== "image/gif" && original && !cropping && (
        <Button
          label="Crop image"
          variant="secondary"
          size="sm"
          isDisabled={disabled || busy}
          onClick={() => setCropping(true)}
        />
      )}
      {file && cropping && (
        <ArticleImageCrop
          file={file}
          busy={busy}
          onCancel={() => setCropping(false)}
          onApply={async (blob) => {
            if (pending.current || disabled) return;
            pending.current = true;
            const controller = new AbortController();
            uploadController.current = controller;
            setBusy(true);
            try {
              const src = await images.upload(blob, controller.signal);
              if (!mounted.current || controller.signal.aborted) return;
              onUploaded(src);
              setCropping(false);
            } catch (error) {
              throw error instanceof ImageInputError
                ? error
                : new ImageInputError("Couldn’t save this crop. Try again.");
            } finally {
              if (uploadController.current === controller) {
                uploadController.current = null;
                pending.current = false;
                if (mounted.current) setBusy(false);
              }
            }
          }}
        />
      )}
      {error && file && (
        <Button
          label="Retry image upload"
          variant="secondary"
          size="sm"
          isDisabled={disabled || busy || cropping}
          onClick={() => void upload(file)}
        />
      )}
    </VStack>
  );
}
