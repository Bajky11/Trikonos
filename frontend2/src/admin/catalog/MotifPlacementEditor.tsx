import { useState } from "react";
import { Button, MenuItem, TextField } from "@mui/material";
import { useCatalogOptionsRetrieve } from "../../api/generated/api";
import type { MotifPreviewPlacement } from "../../api/generated/models";
import { GarmentPreview } from "../../components/GarmentPreview";
import { garmentCanvas } from "../../components/designGeometry";
import { DesignToolbar, PrintGuides, DesignHandles } from "../../components/DesignControls";
import {
  defaultPlacement,
  motifPlacement,
  placementFromBox,
} from "../../components/motifPlacement";
import { findGarmentMockup } from "../../data/catalog";

export function MotifPlacementEditor({
  design,
  defaultColor,
  placements,
  disabled,
  onChange,
}: {
  design?: string | null;
  defaultColor: string;
  placements: readonly MotifPreviewPlacement[];
  disabled: boolean;
  onChange: (placements: MotifPreviewPlacement[]) => void;
}) {
  const [controls, setControls] = useState(true);
  const [snap, setSnap] = useState(true);
  const options = useCatalogOptionsRetrieve();
  const [typeId, setTypeId] = useState("");
  const [cutId, setCutId] = useState("");
  const [colorId, setColorId] = useState("");
  const data = options.data;
  if (!data)
    return (
      <p>{options.isError ? "Nepodařilo se načíst tiskové plochy." : "Načítám tiskové plochy…"}</p>
    );
  const product = data.productTypes.find((type) => type.id === typeId) ?? data.productTypes[0];
  if (!product) return <p>Nejdříve přidejte typ oblečení.</p>;
  const variants = data.garmentVariants.filter((variant) => variant.productTypeId === product.id);
  const cuts = data.cuts.filter((cut) => variants.some((variant) => variant.cutId === cut.id));
  const cut = cuts.find((option) => option.id === cutId) ?? cuts[0];
  const colors = data.colors.filter((color) =>
    variants.some((variant) => variant.cutId === cut?.id && variant.colorId === color.id),
  );
  const color =
    colors.find((option) => option.id === colorId) ??
    colors.find((option) => option.id === defaultColor) ??
    colors[0];
  const saved = placements.find((placement) => placement.productTypeId === product.id);
  const others = placements.filter((placement) => placement.productTypeId !== product.id);
  const missing =
    saved?.printAreaId && !product.printAreas.some((area) => area.id === saved.printAreaId);
  const current = saved && !missing ? saved : { ...defaultPlacement, productTypeId: product.id };
  const change = (patch: Partial<MotifPreviewPlacement>) =>
    onChange([...others, { ...current, ...patch }]);
  const { area, side, box } = motifPlacement(product, current);
  const background = findGarmentMockup(data.garmentMockups, product.id, cut?.id, side?.id);
  return (
    <>
      <h3>Umístění motivu na oděvu</h3>
      <p>
        Nastavení se ukládá zvlášť pro každý typ oděvu. Střih a barva slouží jen pro kontrolu
        náhledu.
      </p>
      <div className="motif-placement">
        <div>
          <DesignToolbar
            controls={controls}
            setControls={setControls}
            snap={snap}
            setSnap={setSnap}
          />
          <GarmentPreview
            label="Náhled umístění motivu"
            color={color?.hexValue}
            background={background}
            design={design || undefined}
            box={box}
          >
            {controls && (
              <>
                <PrintGuides bounds={area} snap={snap} />
                {!disabled && (
                  <DesignHandles
                    key={product.id + side?.id}
                    bounds={area}
                    limit={garmentCanvas}
                    minimumWidth={area.width * 0.05}
                    box={box}
                    snap={snap}
                    onChange={(next) => change(placementFromBox(next, area))}
                  />
                )}
              </>
            )}
          </GarmentPreview>
          <small>
            {design
              ? "Přetáhněte motiv na požadované místo."
              : "Přetažením rámečku nastavíte polohu i před nahráním PNG."}{" "}
            Velikost změníte tažením za pravý dolní roh. V náhledu může motiv přesahovat
            přerušovanou čáru tiskové plochy.
          </small>
        </div>
        <div>
          <TextField
            select
            size="small"
            label="Oděv pro umístění"
            value={product.id}
            disabled={disabled}
            onChange={(event) => setTypeId(event.target.value)}
          >
            {data.productTypes.map((type) => (
              <MenuItem key={type.id} value={type.id}>
                {type.name}
                {placements.some((placement) => placement.productTypeId === type.id)
                  ? " · nastaveno"
                  : ""}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Tisková plocha motivu"
            value={current.printAreaId ?? "auto"}
            disabled={disabled}
            onChange={(event) =>
              change({ printAreaId: event.target.value === "auto" ? null : event.target.value })
            }
          >
            <MenuItem value="auto">Automaticky · přední strana</MenuItem>
            {product.printAreas.map((option) => (
              <MenuItem key={option.id} value={option.id}>
                {option.name} · {option.widthMm} × {option.heightMm} mm
              </MenuItem>
            ))}
          </TextField>
          {missing && (
            <small role="alert">
              Uložená plocha už není dostupná. Vyberte novou nebo obnovte výchozí nastavení.
            </small>
          )}
          {cuts.length > 0 && (
            <TextField
              select
              size="small"
              label="Střih pro náhled"
              value={cut?.id}
              disabled={disabled}
              onChange={(event) => setCutId(event.target.value)}
            >
              {cuts.map((option) => (
                <MenuItem key={option.id} value={option.id}>
                  {option.name}
                </MenuItem>
              ))}
            </TextField>
          )}
          {colors.length > 0 && (
            <TextField
              select
              size="small"
              label="Barva pro náhled"
              value={color?.id}
              disabled={disabled}
              onChange={(event) => setColorId(event.target.value)}
            >
              {colors.map((option) => (
                <MenuItem key={option.id} value={option.id}>
                  {option.name}
                </MenuItem>
              ))}
            </TextField>
          )}

          <Button type="button" disabled={disabled || !saved} onClick={() => onChange(others)}>
            Obnovit výchozí umístění
          </Button>
        </div>
      </div>
    </>
  );
}
