/** Longest side the site needs, on the widest and sharpest screen. */
const LONGEST_SIDE = 2560;

/**
 * A photo as the website should hold it. Phones take pictures larger than the
 * store accepts, and a camera's JPEG can say where it was taken; drawing it
 * again fixes both. Animations, and graphics that already fit, stay exact.
 */
export async function webPhoto(file: Blob): Promise<Blob> {
  if (file.type === "image/gif") return file;
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return file;
  try {
    const scale = Math.min(
      1,
      LONGEST_SIDE / Math.max(picture.width, picture.height),
    );
    if (scale === 1 && file.type !== "image/jpeg") return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.imageSmoothingQuality = "high";
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const drawn = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, file.type, 0.9),
    );
    return drawn ?? file;
  } finally {
    picture.close();
  }
}
