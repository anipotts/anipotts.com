import { Selector, Button, Banner } from "../workspace/WorkspaceControls";
import React, { useEffect, useRef, useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Slider } from "@astryxdesign/core/Slider";
import { Text } from "@astryxdesign/core/Text";
import {
  cropOutputSize,
  imageCrop,
  MAX_ZOOM,
  movedCrop,
} from "../../lib/image-crop";

const shapes = [
  { value: "original", label: "Original" },
  { value: "panorama", label: "Panorama (2.4:1)" },
  { value: "wide", label: "Wide (16:9)" },
  { value: "landscape", label: "Landscape (3:2)" },
  { value: "square", label: "Square (1:1)" },
  { value: "portrait", label: "Portrait (4:5)" },
];
const ratios: Record<string, number> = {
  panorama: 2.4,
  wide: 16 / 9,
  landscape: 1.5,
  square: 1,
  portrait: 0.8,
};
const steps: Record<string, { right?: number; down?: number }> = {
  ArrowLeft: { right: 0.05 },
  ArrowRight: { right: -0.05 },
  ArrowUp: { down: 0.05 },
  ArrowDown: { down: -0.05 },
};

/** The size the photo is drawn at inside its frame, in CSS pixels. */
function shownSize(canvas: HTMLCanvasElement) {
  const box = canvas.getBoundingClientRect();
  const scale = Math.min(box.width / canvas.width, box.height / canvas.height);
  return {
    width: canvas.width * scale || 1,
    height: canvas.height * scale || 1,
  };
}

export function ArticleImageCrop({
  file,
  busy,
  onApply,
  onCancel,
}: {
  file: File;
  busy: boolean;
  onApply: (file: Blob) => Promise<void>;
  onCancel: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bitmap = useRef<ImageBitmap | null>(null);
  const [ready, setReady] = useState(false);
  const [shape, setShape] = useState("wide");
  const [view, setView] = useState({ zoom: 1, x: 50, y: 50 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const ratioOf = (image: ImageBitmap) =>
    ratios[shape] ?? image.width / image.height;
  /** Drags and zooms add up between frames, so each starts from the last. */
  const move = (by: { right?: number; down?: number; scale?: number }) => {
    const image = bitmap.current;
    if (!image || locked) return;
    setView((current) => movedCrop(image, ratioOf(image), current, by));
  };
  const [error, setError] = useState("");
  const applying = useRef(false);
  const [encoding, setEncoding] = useState(false);
  const generation = useRef(0);
  const locked = busy || encoding;
  useEffect(() => {
    const current = ++generation.current;
    let active = true;
    setError("");
    setEncoding(false);
    setReady(false);
    void createImageBitmap(file)
      .then((value) => {
        if (!active) {
          value.close();
          return;
        }
        bitmap.current = value;
        setReady(true);
      })
      .catch(() => {
        if (active) setError("Couldn’t open this image for cropping.");
      });
    return () => {
      active = false;
      if (generation.current === current) generation.current++;
      bitmap.current?.close();
      bitmap.current = null;
    };
  }, [file]);
  useEffect(() => {
    const image = bitmap.current;
    const target = canvas.current;
    if (!ready || !image || !target) return;
    const crop = imageCrop(
      image.width,
      image.height,
      ratioOf(image),
      view.zoom,
      view.x,
      view.y,
    );
    const output = cropOutputSize(crop.width, crop.height);
    target.width = output.width;
    target.height = output.height;
    try {
      const context = target.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      context.imageSmoothingQuality = "high";
      context.drawImage(
        image,
        crop.x,
        crop.y,
        crop.width,
        crop.height,
        0,
        0,
        target.width,
        target.height,
      );
    } catch {
      setReady(false);
      setError("Couldn’t render this crop. Cancel and try again.");
    }
  }, [ready, shape, view]);
  // A page must not scroll or zoom under a wheel over the photo, which React's
  // passive listener cannot stop.
  const moveRef = useRef(move);
  moveRef.current = move;
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      moveRef.current({ scale: Math.exp(-event.deltaY / 400) });
    };
    target.addEventListener("wheel", onWheel, { passive: false });
    return () => target.removeEventListener("wheel", onWheel);
  }, []);
  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const held = pointers.current;
    const from = held.get(event.pointerId);
    if (!from) return;
    const to = { x: event.clientX, y: event.clientY };
    const other = [...held].find(([id]) => id !== event.pointerId)?.[1];
    held.set(event.pointerId, to);
    const { width, height } = shownSize(event.currentTarget);
    // Two fingers each carry half of the move.
    const share = other ? 2 : 1;
    const apart = (point: { x: number; y: number }) =>
      Math.max(1, Math.hypot(point.x - other!.x, point.y - other!.y));
    move({
      right: (to.x - from.x) / width / share,
      down: (to.y - from.y) / height / share,
      ...(other ? { scale: apart(to) / apart(from) } : {}),
    });
  };
  const release = (event: React.PointerEvent) =>
    pointers.current.delete(event.pointerId);
  async function apply() {
    if (!ready || busy || applying.current || !canvas.current) return;
    applying.current = true;
    const current = generation.current;
    setEncoding(true);
    setError("");
    try {
      // PNG preserves the selected pixels without introducing JPEG artifacts.
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.current!.toBlob(
          (value) =>
            value
              ? resolve(value)
              : reject(new Error("Couldn’t create this crop.")),
          "image/png",
        ),
      );
      if (generation.current !== current) return;
      await onApply(blob);
    } catch (error) {
      if (generation.current !== current) return;
      setError(
        error instanceof Error
          ? error.message
          : "Couldn’t save this crop. Try again.",
      );
    } finally {
      applying.current = false;
      if (generation.current === current) setEncoding(false);
    }
  }
  return (
    <VStack gap={3}>
      <VStack gap={2}>
        {/* The frame keeps its size, so nothing under it moves with a shape. */}
        <canvas
          ref={canvas}
          className="article-image-preview image-crop-frame"
          role="img"
          tabIndex={0}
          aria-label="Photo in its frame. Drag to move it, or use the arrow keys."
          onPointerDown={(event) => {
            if (locked) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            pointers.current.set(event.pointerId, {
              x: event.clientX,
              y: event.clientY,
            });
          }}
          onPointerMove={onPointerMove}
          onPointerUp={release}
          onPointerCancel={release}
          onKeyDown={(event) => {
            const step = steps[event.key];
            if (!step) return;
            event.preventDefault();
            move(step);
          }}
        />
        <Text color="secondary" type="supporting">
          Drag to move. Pinch or scroll to zoom.
        </Text>
      </VStack>
      <Slider
        label="Zoom"
        value={view.zoom}
        min={1}
        max={MAX_ZOOM}
        step={0.05}
        isDisabled={locked}
        onChange={(zoom: number) => move({ scale: zoom / view.zoom })}
        formatValue={(value) => `${value.toFixed(2)}×`}
      />
      <Selector
        label="Crop shape"
        value={shape}
        isDisabled={locked}
        onChange={setShape}
        options={shapes}
      />
      {error && (
        <Banner
          role="alert"
          status="error"
          title="Crop not saved"
          description={error}
        />
      )}
      <HStack gap={2}>
        <Button
          label="Apply crop"
          size="sm"
          variant="primary"
          isDisabled={!ready || locked}
          isLoading={locked}
          onClick={() => void apply()}
        />
        <Button
          label="Cancel crop"
          size="sm"
          variant="ghost"
          isDisabled={locked}
          onClick={onCancel}
        />
      </HStack>
    </VStack>
  );
}
