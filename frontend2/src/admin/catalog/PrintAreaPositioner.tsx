import { useRef, useState } from "react";
import type { PointerEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, Button } from "@mui/material";
import { useSnackbar } from "notistack";
import { adminPrintAreasPartialUpdate, useCatalogOptionsRetrieve } from "../../api/generated/api";
import type { AdminPrintArea } from "../../api/generated/models";
import { withCsrf } from "../../auth/csrf";
import { catalogMutationKey } from "./api";
import { catalogError } from "./forms";
import { GarmentLayer, garmentViewBox } from "../../components/GarmentPreview";
import { findGarmentMockup } from "../../data/catalog";

const CANVAS_WIDTH_MM = 600;
const CANVAS_HEIGHT_MM = (1390 / 1131) * CANVAS_WIDTH_MM;
const canvasScale = 1131 / CANVAS_WIDTH_MM;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

type Box = { x: number; y: number; width: number; height: number };

export function PrintAreaPositioner({ printArea }: { printArea: AdminPrintArea }) {
  const options = useCatalogOptionsRetrieve();
  const background = findGarmentMockup(
    options.data?.garmentMockups,
    printArea.productType,
    undefined,
    printArea.id,
  );
  const [box, setBox] = useState<Box>(() =>
    printArea.xMm != null && printArea.yMm != null
      ? {
          x: printArea.xMm * canvasScale,
          y: printArea.yMm * canvasScale,
          width: printArea.widthMm * canvasScale,
          height: printArea.heightMm * canvasScale,
        }
      : {
          x: (1131 - printArea.widthMm * canvasScale) / 2,
          y: (1390 - printArea.heightMm * canvasScale) / 2,
          width: printArea.widthMm * canvasScale,
          height: printArea.heightMm * canvasScale,
        },
  );
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ mode: "move" | "resize"; x: number; y: number; box: Box } | null>(null);
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  const save = useMutation({
    mutationKey: catalogMutationKey,
    mutationFn: () =>
      withCsrf(() =>
        adminPrintAreasPartialUpdate(printArea.id, {
          xMm: Math.round(box.x / canvasScale),
          yMm: Math.round(box.y / canvasScale),
          widthMm: Math.round(box.width / canvasScale),
          heightMm: Math.round(box.height / canvasScale),
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/v1/admin/print-areas"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/v1/catalog/options"] });
      enqueueSnackbar("Poloha tiskové plochy byla uložena.", { variant: "success" });
    },
  });
  const point = (event: PointerEvent<SVGElement>) => {
    const matrix = svg.current?.getScreenCTM();
    return matrix
      ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
      : { x: 0, y: 0 };
  };
  const startDrag = (event: PointerEvent<SVGRectElement>, mode: "move" | "resize") => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    const p = point(event);
    drag.current = { mode, x: p.x, y: p.y, box };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: PointerEvent<SVGRectElement>) => {
    const start = drag.current;
    if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const p = point(event);
    const dx = p.x - start.x;
    const dy = p.y - start.y;
    if (start.mode === "move") {
      setBox({
        ...start.box,
        x: clamp(start.box.x + dx, 0, 1131 - start.box.width),
        y: clamp(start.box.y + dy, 0, 1390 - start.box.height),
      });
    } else {
      setBox({
        ...start.box,
        width: clamp(start.box.width + dx, 40, 1131 - start.box.x),
        height: clamp(start.box.height + dy, 40, 1390 - start.box.y),
      });
    }
  };
  const endDrag = () => {
    drag.current = null;
  };
  return (
    <div className="print-area-positioner">
      <p>
        Přetažením přesuňte tiskovou plochu, úchytem vpravo dole změňte velikost. Plátno odpovídá
        oděvu širokému přibližně {CANVAS_WIDTH_MM} × {Math.round(CANVAS_HEIGHT_MM)} mm.
      </p>
      <svg
        ref={svg}
        className="print-area-canvas"
        viewBox={garmentViewBox}
        role="img"
        aria-label={`Poloha tiskové plochy – ${printArea.name}`}
      >
        <GarmentLayer background={background} />
        <rect
          className="print-area-box"
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          tabIndex={0}
          role="button"
          aria-label="Přesunout tiskovou plochu"
          onPointerDown={(event) => startDrag(event, "move")}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onLostPointerCapture={endDrag}
        />
        <rect
          className="print-area-resize"
          x={box.x + box.width - 28}
          y={box.y + box.height - 28}
          width="28"
          height="28"
          tabIndex={0}
          role="button"
          aria-label="Změnit velikost tiskové plochy"
          onPointerDown={(event) => startDrag(event, "resize")}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onLostPointerCapture={endDrag}
        />
      </svg>
      <p className="print-area-dimensions">
        {Math.round(box.width / canvasScale)} × {Math.round(box.height / canvasScale)} mm, pozice{" "}
        {Math.round(box.x / canvasScale)} × {Math.round(box.y / canvasScale)} mm
      </p>
      {save.isError && <Alert severity="error">{catalogError(save.error)}</Alert>}
      <Button variant="contained" disabled={save.isPending} onClick={() => save.mutate()}>
        {save.isPending ? "Ukládání…" : "Uložit polohu"}
      </Button>
    </div>
  );
}
