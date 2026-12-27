// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { webPhoto } from "./web-photo";

const close = vi.fn();
const drawn: { type: string; width: number; height: number }[] = [];
const picture = (width: number, height: number) =>
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width, height, close })),
  );
beforeEach(() => {
  close.mockClear();
  drawn.length = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage() {},
  } as unknown as null);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    done,
    type = "image/png",
  ) {
    drawn.push({ type, width: this.width, height: this.height });
    done(new Blob(["drawn"], { type }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const file = (type: string) => new File(["original"], "photo", { type });

it("shrinks a phone photo and leaves its camera data behind", async () => {
  picture(5712, 4284);
  const photo = file("image/jpeg");
  expect(await webPhoto(photo)).not.toBe(photo);
  expect(drawn).toEqual([{ type: "image/jpeg", width: 2560, height: 1920 }]);
  expect(close).toHaveBeenCalledOnce();
});

it("draws a small JPEG again at its own size", async () => {
  picture(800, 600);
  await webPhoto(file("image/jpeg"));
  expect(drawn).toEqual([{ type: "image/jpeg", width: 800, height: 600 }]);
});

it("keeps graphics that fit and animations exactly as they are", async () => {
  picture(2400, 1600);
  const graphic = file("image/png");
  expect(await webPhoto(graphic)).toBe(graphic);
  picture(9000, 9000);
  const animation = file("image/gif");
  expect(await webPhoto(animation)).toBe(animation);
  expect(drawn).toEqual([]);
});

it("leaves a file it cannot read for the store to judge", async () => {
  vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error()));
  const unknown = file("image/webp");
  expect(await webPhoto(unknown)).toBe(unknown);
});
