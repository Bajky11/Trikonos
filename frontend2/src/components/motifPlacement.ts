import type { CatalogOptionProductType, MotifPreviewPlacement } from "../api/generated/models";
import { previewArea, previewScale, printArea, type DesignBox } from "./designGeometry";

export const defaultPlacement = {
  printAreaId: null,
  scale: 80,
  horizontal: 50,
  vertical: 50,
  relativeToArea: false,
};

export function motifPlacement(
  product?: CatalogOptionProductType,
  placement?: MotifPreviewPlacement | null,
) {
  const areas = product?.printAreas ?? [];
  const selected = areas.find((area) => area.id === placement?.printAreaId);
  const side = selected ?? areas.find((area) => /přední|předek|front|hruď/i.test(area.name));
  const settings =
    placement?.printAreaId && !selected ? defaultPlacement : (placement ?? defaultPlacement);
  const area = side
    ? previewArea(side.widthMm, side.heightMm, previewScale([side]), side.xMm, side.yMm)
    : printArea;
  const width = (area.width * settings.scale) / 100;
  const height = (area.height * settings.scale) / 100;
  return {
    side,
    area,
    box: {
      width,
      height,
      x:
        area.x +
        ((settings.relativeToArea ? area.width : area.width - width) * settings.horizontal) / 100,
      y:
        area.y +
        ((settings.relativeToArea ? area.height : area.height - height) * settings.vertical) / 100,
    },
  };
}

export function placementFromBox(box: DesignBox, area: DesignBox) {
  const percent = (value: number, length: number) => Number(((100 * value) / length).toFixed(4));
  return {
    relativeToArea: true,
    scale: Math.max(5, percent(box.width, area.width)),
    horizontal: percent(box.x - area.x, area.width),
    vertical: percent(box.y - area.y, area.height),
  };
}
