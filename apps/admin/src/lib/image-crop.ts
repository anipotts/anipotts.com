/** Bound lossless RGBA output below the 10 MiB upload limit, even for noisy photos. */
export function cropOutputSize(width: number, height: number) {
  if (![width, height].every(Number.isFinite) || width <= 0 || height <= 0)
    throw new Error("Invalid crop dimensions");
  const scale = Math.min(
    1,
    2560 / Math.max(width, height),
    Math.sqrt(2_000_000 / (width * height)),
  );
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Pixel-only crop geometry. No resynthesis or changes to the source image. */
export function imageCrop(
  width: number,
  height: number,
  ratio: number,
  zoom: number,
  x: number,
  y: number,
) {
  if (
    ![width, height, ratio, zoom, x, y].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    ratio <= 0 ||
    zoom < 1
  )
    throw new Error("Invalid crop dimensions");
  const cropWidth = Math.min(width, height * ratio) / zoom;
  const cropHeight = cropWidth / ratio;
  return {
    x: ((width - cropWidth) * Math.min(100, Math.max(0, x))) / 100,
    y: ((height - cropHeight) * Math.min(100, Math.max(0, y))) / 100,
    width: cropWidth,
    height: cropHeight,
  };
}

export type CropView = { zoom: number; x: number; y: number };
export const MAX_ZOOM = 3;

/**
 * The view after the photo is dragged by some of the frame's own width and
 * height, and zoomed. The point in the middle of the frame stays there.
 */
export function movedCrop(
  image: { width: number; height: number },
  ratio: number,
  view: CropView,
  {
    right = 0,
    down = 0,
    scale = 1,
  }: Partial<Record<"right" | "down" | "scale", number>>,
): CropView {
  const before = imageCrop(
    image.width,
    image.height,
    ratio,
    view.zoom,
    view.x,
    view.y,
  );
  const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom * scale));
  const after = imageCrop(image.width, image.height, ratio, zoom, 0, 0);
  const share = (start: number, slack: number, fallback: number) =>
    slack > 0.5 ? Math.min(100, Math.max(0, (start / slack) * 100)) : fallback;
  return {
    zoom,
    x: share(
      before.x + before.width / 2 - right * before.width - after.width / 2,
      image.width - after.width,
      view.x,
    ),
    y: share(
      before.y + before.height / 2 - down * before.height - after.height / 2,
      image.height - after.height,
      view.y,
    ),
  };
}
