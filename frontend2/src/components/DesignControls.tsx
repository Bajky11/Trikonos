import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { Button } from "@mui/material";
import { moveDesign, resizeDesign, type DesignBox } from "./designGeometry";

export function DesignToolbar({
  controls,
  setControls,
  snap,
  setSnap,
}: {
  controls: boolean;
  setControls: (visible: boolean) => void;
  snap: boolean;
  setSnap: (value: boolean) => void;
}) {
  return (
    <div className="preview-toolbar">
      <Button
        type="button"
        variant={controls ? "contained" : "outlined"}
        aria-pressed={controls}
        onClick={() => setControls(!controls)}
      >
        {controls ? "Skrýt" : "Zobrazit"} ovládací prvky
      </Button>
      {controls && (
        <Button
          type="button"
          variant={snap ? "contained" : "outlined"}
          aria-pressed={snap}
          onClick={() => setSnap(!snap)}
        >
          {snap ? "Vypnout" : "Zapnout"} centrování
        </Button>
      )}
    </div>
  );
}

export function PrintGuides({ bounds, snap }: { bounds: DesignBox; snap: boolean }) {
  return (
    <>
      <rect className="print-area" {...bounds} />
      {snap && (
        <line
          className="print-center"
          x1={bounds.x + bounds.width / 2}
          x2={bounds.x + bounds.width / 2}
          y1={bounds.y}
          y2={bounds.y + bounds.height}
        />
      )}
    </>
  );
}

export function DesignHandles({
  box,
  bounds,
  limit = bounds,
  minimumWidth,
  snap,
  onChange,
}: {
  box: DesignBox;
  bounds: DesignBox;
  limit?: DesignBox;
  minimumWidth?: number;
  snap: boolean;
  onChange: (box: DesignBox) => void;
}) {
  const drag = useRef<{ mode: "move" | "resize"; x: number; y: number; box: DesignBox } | null>(
    null,
  );

  const point = (event: PointerEvent<SVGElement>) => {
    const matrix = event.currentTarget.ownerSVGElement?.getScreenCTM();
    return matrix
      ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
      : { x: 0, y: 0 };
  };
  const startDrag = (event: PointerEvent<SVGRectElement>, mode: "move" | "resize") => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    const pointOnCanvas = point(event);
    drag.current = { mode, x: pointOnCanvas.x, y: pointOnCanvas.y, box };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: PointerEvent<SVGRectElement>) => {
    const start = drag.current;
    if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const pointOnCanvas = point(event);
    const dx = pointOnCanvas.x - start.x;
    const dy = pointOnCanvas.y - start.y;
    const ratio = start.box.height / start.box.width;
    onChange(
      start.mode === "move"
        ? moveDesign(start.box, dx, dy, snap, bounds, limit)
        : resizeDesign(start.box, (dx + dy * ratio) / (1 + ratio ** 2), limit, minimumWidth),
    );
  };
  const keyMove = (event: KeyboardEvent<SVGRectElement>, mode: "move" | "resize") => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const step = event.shiftKey ? 20 : 5;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    onChange(
      mode === "move"
        ? moveDesign(box, dx, dy, false, bounds, limit)
        : resizeDesign(box, dx || -dy, limit, minimumWidth),
    );
  };

  return (
    <>
      <rect
        className="design-move"
        {...box}
        tabIndex={0}
        role="button"
        aria-label="Posunout potisk. Táhněte nebo použijte šipky."
        onPointerDown={(event) => startDrag(event, "move")}
        onPointerMove={moveDrag}
        onPointerUp={() => {
          drag.current = null;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onKeyDown={(event) => keyMove(event, "move")}
      />
      <rect
        className="design-resize"
        x={box.x + box.width - Math.min(22, box.width / 4)}
        y={box.y + box.height - Math.min(22, box.height / 4)}
        width="44"
        height="44"
        tabIndex={0}
        role="button"
        aria-label="Změnit velikost potisku. Táhněte nebo použijte šipky."
        onPointerDown={(event) => startDrag(event, "resize")}
        onPointerMove={moveDrag}
        onPointerUp={() => {
          drag.current = null;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onKeyDown={(event) => keyMove(event, "resize")}
      />
    </>
  );
}
