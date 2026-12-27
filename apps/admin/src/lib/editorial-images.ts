import { readEditorialCsrf } from "./editorial-client";
import {
  editorialImagePreview,
  editorialMediaId,
  editorialMediaPrefix,
} from "./editorial-media";
import { protectedAdminJson } from "./protected-admin-json";
import { webPhoto } from "./web-photo";

/** How the form saves and reopens images. The editor passes it down, so the
 * fields never call the server themselves. */
export interface EditorialImages {
  /** Saves an image and returns the address the source should use. */
  upload(file: Blob, signal: AbortSignal): Promise<string>;
  /** Reads a saved image back, so it can be cropped again. */
  load(src: string, signal: AbortSignal): Promise<Blob>;
}

/** A message the author can act on. Other failures stay generic. */
export class ImageInputError extends Error {}

/** Resolves once the browser can draw this image, so placing it moves the text
 * once instead of again when it loads. A failure shows where it is placed. */
export async function imageShown(src: string): Promise<void> {
  const image = new Image();
  image.src = editorialImagePreview(src);
  await image.decode?.().catch(() => undefined);
}

function fileBase64(file: Blob, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => signal.removeEventListener("abort", abort);
    const abort = () => {
      reader.abort();
      cleanup();
      reject(signal.reason);
    };
    reader.onload = () => {
      cleanup();
      resolve(String(reader.result).split(",")[1] ?? "");
    };
    reader.onerror = () => {
      cleanup();
      reject(new ImageInputError("Couldn’t read this image."));
    };
    signal.addEventListener("abort", abort, { once: true });
    reader.readAsDataURL(file);
  });
}

export async function uploadEditorialImage(
  picked: Blob,
  signal: AbortSignal = new AbortController().signal,
): Promise<string> {
  signal.throwIfAborted();
  const file = await webPhoto(picked);
  signal.throwIfAborted();
  if (file.size > 10 * 1024 * 1024)
    throw new ImageInputError(
      "This image exceeds 10 MB. Choose a smaller crop or image.",
    );
  const csrf = await readEditorialCsrf(
    AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  ).catch(() => {
    signal.throwIfAborted();
    throw new ImageInputError(
      "Your session needs refreshing. Your selected image is retained.",
    );
  });
  signal.throwIfAborted();
  const base64 = await fileBase64(file, signal);
  signal.throwIfAborted();
  const response = await protectedAdminJson("/api/editorial/media", {
    method: "POST",
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
    headers: { "Content-Type": "application/json", "X-Editorial-CSRF": csrf },
    body: JSON.stringify({ base64 }),
  });
  const result = await response.json();
  signal.throwIfAborted();
  if (!response.ok) {
    if (result.error === "image_too_large")
      throw new ImageInputError(
        "This image exceeds the upload size or pixel limit. Choose a smaller crop or image.",
      );
    if (result.error === "unsupported_image")
      throw new ImageInputError(
        "This image could not be read. Choose a valid JPEG, PNG, WebP or GIF image.",
      );
    throw new ImageInputError("Couldn’t save the image. Try again.");
  }
  if (!result.ok || !editorialMediaId.test(result.media?.id))
    throw new ImageInputError("Couldn’t save the image. Try again.");
  return editorialMediaPrefix + result.media.id;
}

async function loadEditorialImage(
  src: string,
  signal: AbortSignal,
): Promise<Blob> {
  const response = await fetch(editorialImagePreview(src), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!response.ok)
    throw new ImageInputError(
      "Couldn’t load this image. Choose its original file to crop it.",
    );
  const blob = await response.blob();
  if (blob.size > 10 * 1024 * 1024)
    throw new ImageInputError("Choose an image smaller than 10 MB.");
  return blob;
}

export const editorialImages: EditorialImages = {
  upload: uploadEditorialImage,
  load: loadEditorialImage,
};
