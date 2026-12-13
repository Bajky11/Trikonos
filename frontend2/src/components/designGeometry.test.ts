import { describe, expect, it } from "vite-plus/test";
import { motifPlacement, placementFromBox } from "./motifPlacement";
import {
  fitDesign,
  moveDesign,
  resizeDesign,
  previewArea,
  previewScale,
  placementInMm,
} from "./designGeometry";

describe("print editor geometry", () => {
  it("round-trips catalog artwork across the guide at and above full size", () => {
    const { area } = motifPlacement();
    for (const factor of [1, 1.25]) {
      const box = {
        x: area.x - area.width / 10,
        y: area.y - area.height / 5,
        width: area.width * factor,
        height: area.height * factor,
      };
      const saved = { productTypeId: "shirt", printAreaId: null, ...placementFromBox(box, area) };
      expect(motifPlacement(undefined, saved).box).toEqual(box);
    }
  });
  it("keeps the original alignment of previously saved catalog designs", () => {
    const { area, box } = motifPlacement(undefined, {
      productTypeId: "shirt",
      printAreaId: null,
      scale: 60,
      horizontal: 100,
      vertical: 0,
    });
    expect(box.x + box.width).toBe(area.x + area.width);
    expect(box.y).toBe(area.y);
  });
  it("fits portrait and landscape images inside the print area", () => {
    for (const [width, height] of [
      [200, 2000],
      [2000, 200],
      [100, 100],
    ]) {
      const box = fitDesign(width!, height!);
      expect(box.x).toBeGreaterThanOrEqual(330);
      expect(box.x + box.width).toBeLessThanOrEqual(800);
      expect(box.y + box.height).toBeLessThanOrEqual(980);
    }
  });
  it("clamps dragging and optionally snaps to the center", () => {
    const box = fitDesign(100, 100);
    expect(moveDesign(box, -1000, -1000)).toMatchObject({ x: 330, y: 330 });
    expect(moveDesign(box, 1000, 1000)).toMatchObject({ x: 460, y: 640 });
    expect(moveDesign(box, 10, 0).x).toBe(box.x);
    expect(moveDesign(box, 10, 0, false).x).toBe(box.x + 10);
  });
  it("keeps aspect ratio and bounds when resizing", () => {
    const box = fitDesign(100, 200);
    const large = resizeDesign(box, 2000);
    expect(large.x + large.width).toBeLessThanOrEqual(800);
    expect(large.y + large.height).toBeLessThanOrEqual(980);
    expect(large.height / large.width).toBe(2);
    expect(resizeDesign(box, -1000).width).toBeGreaterThan(0);
  });
  it("preserves physical aspect ratio and rounds placements inside differently sized backend areas", () => {
    const dimensions = [
      { widthMm: 300, heightMm: 400 },
      { widthMm: 100, heightMm: 100 },
      { widthMm: 120, heightMm: 200 },
      { widthMm: 1, heightMm: 1 },
      { widthMm: 700, heightMm: 400 },
      { widthMm: 100, heightMm: 800 },
    ];
    const scale = previewScale(dimensions);
    for (const { widthMm: width, heightMm: height } of dimensions) {
      const area = previewArea(width, height, scale);
      expect(area.width / area.height).toBeCloseTo(width / height);
      expect(area.width).toBeCloseTo(width * scale);
      expect(area.height).toBeCloseTo(height * scale);
      expect(area.x).toBeGreaterThanOrEqual(330);
      expect(area.y).toBeGreaterThanOrEqual(330);
      expect(area.x + area.width).toBeLessThanOrEqual(800);
      expect(area.y + area.height).toBeLessThanOrEqual(980);
      const box = fitDesign(1200, 700, area);
      const moved = moveDesign(box, 100000, 100000, false, area);
      const scaled = resizeDesign(moved, 100000, area);
      const mm = placementInMm(scaled, area, width, height);
      expect(mm.x).toBeGreaterThanOrEqual(0);
      expect(mm.y).toBeGreaterThanOrEqual(0);
      expect(mm.width).toBeGreaterThan(0);
      expect(mm.height).toBeGreaterThan(0);
      expect(mm.x + mm.width).toBeLessThanOrEqual(width);
      expect(mm.y + mm.height).toBeLessThanOrEqual(height);
    }
  });
});
