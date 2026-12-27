import { jsonResponse } from "../../lib/test-json-response";
// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ArticleImageUpload } from "./ArticleImageUpload";
import {
  editorialImages,
  uploadEditorialImage,
} from "../../lib/editorial-images";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement;
let root: Root;
let mounted: boolean;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  mounted = true;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media: string) => ({
      matches: false,
      media,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return true;
      },
    })),
  );
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ close() {} }));
});
afterEach(() => {
  if (mounted) act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
/** Picks a file, as the person does. */
async function pick(file: File) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(
    async () =>
      void input.dispatchEvent(new Event("change", { bubbles: true })),
  );
}
it.each([
  ["image_too_large", "Choose a smaller crop or image."],
  ["unsupported_image", "Choose a valid JPEG, PNG, WebP or GIF image."],
  ["unknown_provider_error", "Couldn’t save the image. Try again."],
])(
  "explains server image refusal %s without displaying provider details",
  async (error, message) => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(JSON.stringify({ csrf: "test-only" })),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          JSON.stringify({ error, detail: "private provider details" }),
          { status: 400 },
        ),
      );
    vi.stubGlobal("fetch", fetcher);
    const file = new File([new Uint8Array([1])], "synthetic.png", {
      type: "image/png",
    });
    await expect(uploadEditorialImage(file)).rejects.toThrow(message);
    expect(fetcher).toHaveBeenCalledTimes(2);
  },
);
it.each([false, true])(
  "upload completion after unmount=%s cannot alter a closed inspector",
  async (unmount) => {
    let finish!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(JSON.stringify({ csrf: "test-only" })),
      )
      .mockReturnValueOnce(response);
    vi.stubGlobal("fetch", fetcher);
    const uploaded = vi.fn();
    const pending = vi.fn();
    const file = new File([new Uint8Array([1])], "test.png", {
      type: "image/png",
    });
    await act(async () => {
      root.render(
        <ArticleImageUpload
          name="logo"
          images={editorialImages}
          onUploaded={uploaded}
          onPendingChange={pending}
        />,
      );
    });
    await pick(file);
    await act(async () => {
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    });
    if (unmount) {
      act(() => root.unmount());
      mounted = false;
      expect(fetcher.mock.calls[1]?.[1].signal.aborted).toBe(true);
    }
    await act(async () => {
      finish(
        jsonResponse(
          JSON.stringify({ ok: true, media: { id: `${"a".repeat(64)}.png` } }),
        ),
      );
      await response;
    });
    if (unmount) expect(uploaded).not.toHaveBeenCalled();
    else
      expect(uploaded).toHaveBeenCalledExactlyOnceWith(
        `/images/editorial/${"a".repeat(64)}.png`,
      );
  },
);

it("canceling while decoding prevents any network request", async () => {
  let finish!: (bitmap: ImageBitmap) => void;
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(
      () =>
        new Promise<ImageBitmap>((resolve) => {
          finish = resolve;
        }),
    ),
  );
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const uploaded = vi.fn();
  await act(async () =>
    root.render(
      <ArticleImageUpload
        name="logo"
        images={editorialImages}
        onUploaded={uploaded}
        onPendingChange={() => {}}
      />,
    ),
  );
  await pick(new File(["x"], "test.png", { type: "image/png" }));
  act(() => root.unmount());
  mounted = false;
  const close = vi.fn();
  await act(async () => finish({ close } as unknown as ImageBitmap));
  expect(close).toHaveBeenCalledOnce();
  expect(fetcher).not.toHaveBeenCalled();
  expect(uploaded).not.toHaveBeenCalled();
});

it("canceling during session preparation never starts media upload", async () => {
  let finish!: (response: Response) => void;
  const fetcher = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  const controller = new AbortController();
  const result = uploadEditorialImage(new Blob(["x"]), controller.signal);
  const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  controller.abort();
  finish(jsonResponse(JSON.stringify({ csrf: "test-only" })));
  await rejected;
  expect(fetcher).toHaveBeenCalledOnce();
});

it("canceling while reading aborts FileReader before media upload", async () => {
  const abort = vi.spyOn(FileReader.prototype, "abort");
  const read = vi
    .spyOn(FileReader.prototype, "readAsDataURL")
    .mockImplementation(() => {});
  const fetcher = vi
    .fn()
    .mockResolvedValue(jsonResponse(JSON.stringify({ csrf: "test-only" })));
  vi.stubGlobal("fetch", fetcher);
  const controller = new AbortController();
  const result = uploadEditorialImage(new Blob(["x"]), controller.signal);
  const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
  controller.abort();
  await rejected;
  expect(abort).toHaveBeenCalledOnce();
  expect(fetcher).toHaveBeenCalledOnce();
});

it("opens the stored picture to crop without exposing transport errors", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("PRIVATE provider response");
    }),
  );
  const pending = vi.fn();
  await act(async () =>
    root.render(
      <ArticleImageUpload
        name="logo"
        images={editorialImages}
        existingSrc={`/images/editorial/${"a".repeat(64)}.png`}
        onUploaded={() => {}}
        onPendingChange={pending}
      />,
    ),
  );
  await act(async () =>
    host.querySelector<HTMLElement>('[aria-label="Crop logo"]')!.click(),
  );
  expect(pending).toHaveBeenLastCalledWith(true);
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("Couldn’t open this photo"),
  );
  expect(document.body.textContent).not.toContain("PRIVATE");
});

it("saves through the images it is given and never calls the server itself", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const src = `/images/editorial/${"a".repeat(64)}.png`;
  const images = { upload: vi.fn(async () => src), load: vi.fn() };
  const uploaded = vi.fn();
  const file = new File(["x"], "test.png", { type: "image/png" });
  await act(async () =>
    root.render(
      <ArticleImageUpload
        name="logo"
        images={images}
        onUploaded={uploaded}
        onPendingChange={() => {}}
      />,
    ),
  );
  await pick(file);
  expect(images.upload).toHaveBeenCalledExactlyOnceWith(
    file,
    expect.any(AbortSignal),
  );
  expect(uploaded).toHaveBeenCalledExactlyOnceWith(src);
  expect(fetcher).not.toHaveBeenCalled();
});
