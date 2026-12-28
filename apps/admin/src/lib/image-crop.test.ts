import { describe, expect, it } from "vitest";
import { cropOutputSize, imageCrop, movedCrop } from "./image-crop";

describe("photographic crops", () => {
  it("bounds large phone photos while preserving smaller original pixels", () => {
    expect(cropOutputSize(1179, 663)).toEqual({ width: 1179, height: 663 });
    for (const [width, height] of [
      [8064, 6048],
      [4032, 3024],
      [12000, 1000],
      [1000, 12000],
    ]) {
      const result = cropOutputSize(width!, height!);
      expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(2560);
      // Includes scanline filter bytes and ample deflate/PNG overhead headroom.
      expect((result.width * 4 + 1) * result.height + 65536).toBeLessThan(
        10 * 1024 * 1024,
      );
      expect(result.width / result.height).toBeCloseTo(width! / height!, 1);
    }
  });
  it("keeps every crop inside portrait and landscape originals at every edge", () => {
    for (const [width, height] of [
      [1179, 2091],
      [2400, 1600],
    ])
      for (const ratio of [1, 1.5, 16 / 9, 2.4])
        for (const zoom of [1, 2, 3])
          for (const x of [0, 50, 100])
            for (const y of [0, 50, 100]) {
              const crop = imageCrop(width!, height!, ratio, zoom, x, y);
              expect(crop.x).toBeGreaterThanOrEqual(0);
              expect(crop.y).toBeGreaterThanOrEqual(0);
              expect(crop.x + crop.width).toBeLessThanOrEqual(width! + 1e-8);
              expect(crop.y + crop.height).toBeLessThanOrEqual(height! + 1e-8);
              expect(crop.width / crop.height).toBeCloseTo(ratio);
            }
  });
  it("rejects invalid geometry instead of producing a blank image", () => {
    expect(() => imageCrop(0, 200, 1, 1, 50, 50)).toThrow();
    expect(() => imageCrop(200, 200, 1, 0, 50, 50)).toThrow();
    expect(() => imageCrop(200, 200, NaN, 1, 50, 50)).toThrow();
  });
});

describe("moving the photo in its frame", () => {
  const image = { width: 2000, height: 1000 };
  const middle = { zoom: 1, x: 50, y: 50 };
  it("follows a drag and stops at the photo's edge", () => {
    // A square frame shows 1000 of 2000, so half a frame is half the slack.
    expect(movedCrop(image, 1, middle, { right: 0.25 })).toEqual({
      zoom: 1,
      x: 25,
      y: 50,
    });
    expect(movedCrop(image, 1, middle, { right: 5 }).x).toBe(0);
  });
  it("zooms around what is in the middle, within its limits", () => {
    const left = { zoom: 1, x: 25, y: 50 };
    const zoomed = movedCrop(image, 1, left, { scale: 2 });
    const frame = imageCrop(2000, 1000, 1, zoomed.zoom, zoomed.x, zoomed.y);
    expect(frame.x + frame.width / 2).toBeCloseTo(750);
    expect(movedCrop(image, 1, middle, { scale: 90 }).zoom).toBe(3);
    expect(movedCrop(image, 1, middle, { scale: 0.1 }).zoom).toBe(1);
  });
});
