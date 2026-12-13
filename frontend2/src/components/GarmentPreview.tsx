import { useId, type ReactNode } from "react";
import { apiBaseUrl } from "../api/http";
import type { DesignBox } from "./designGeometry";
import { motifPlacement } from "./motifPlacement";

export const garmentViewBox = "0 0 1131 1390";
const mediaUrl = (src: string) => new URL(src, `${apiBaseUrl}/`).href;

export function GarmentLayer({ color, background }: { color?: string; background?: string }) {
  const id = useId();
  return (
    <>
      <defs>
        <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feFlood floodColor={color ?? "#ffffff"} result="color" />
          <feBlend in="SourceGraphic" in2="color" mode="multiply" result="tinted" />
          <feComposite in="tinted" in2="SourceAlpha" operator="in" />
        </filter>
      </defs>
      <image
        href={background ? mediaUrl(background) : "/assets/tshirt.png"}
        width="1131"
        height="1390"
        filter={`url(#${id})`}
      />
    </>
  );
}

export function GarmentPreview({
  design,
  box = motifPlacement().box,
  children,
  color,
  background,
  label,
}: {
  design?: string;
  box?: DesignBox;
  children?: ReactNode;
  color?: string;
  background?: string;
  label: string;
}) {
  return (
    <svg
      className="catalog-garment-preview"
      viewBox={garmentViewBox}
      role={children ? "group" : "img"}
      aria-label={label}
    >
      <GarmentLayer color={color} background={background} />
      {design && <image href={mediaUrl(design)} {...box} preserveAspectRatio="xMidYMid meet" />}
      {children}
    </svg>
  );
}
