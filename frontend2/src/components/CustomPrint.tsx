import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import Close from "@mui/icons-material/Close";
import UploadOutlined from "@mui/icons-material/UploadOutlined";
import { uploadsDesignsCreate, useMotifsList } from "../api/generated/api";
import type { CatalogOptionsResponse } from "../api/generated/models";
import { ApiError, apiBaseUrl } from "../api/http";
import { withCsrf } from "../auth/csrf";
import { findGarmentMockup } from "../data/catalog";
import type { CustomPlacement } from "../cart/storage";
import { useShop } from "./ShopContext";
import { CatalogFeedback, VariantChoice } from "./Products";
import { GarmentLayer, garmentViewBox } from "./GarmentPreview";
import {
  fitDesign,
  moveDesign,
  placementInMm,
  placementToBox,
  previewArea,
  previewScale,
  resizeDesign,
} from "./designGeometry";
import type { DesignBox } from "./designGeometry";

const initialHint =
  "PNG nebo JPG do 20 MB. Podklad se nahraje na server, odkaz platí 7 dní. Cenu uvidíte v košíku.";
type Asset = CustomPlacement["upload"];

export function CustomEditor({ options }: { options: CatalogOptionsResponse }) {
  const { add } = useShop();
  const motifs = useMotifsList({ pageSize: 24 });
  const galleryItems = (motifs.data?.results ?? [])
    .filter((motif) => motif.mainImage)
    .map((motif) => ({
      id: motif.id,
      name: motif.name,
      src: new URL(motif.mainImage!, `${apiBaseUrl}/`).href,
    }));
  const types = options.productTypes
    .map((type) => ({
      ...type,
      printAreas: type.printAreas.filter((area) => area.widthMm > 0 && area.heightMm > 0),
    }))
    .filter(
      (type) =>
        type.printAreas.length &&
        options.garmentVariants.some((variant) => variant.productTypeId === type.id),
    );
  const [typeId, setTypeId] = useState("");
  const [cutId, setCutId] = useState("");
  const [colorId, setColorId] = useState("");
  const [sizeValue, setSizeValue] = useState("");
  const [areaId, setAreaId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [asset, setAsset] = useState<Asset | null>(null);
  const [position, setPosition] = useState<{ areaKey: string; box: DesignBox } | null>(null);
  // Placements already set aside for this garment (e.g. front done, now adding back).
  // The design currently being positioned (asset/position above) joins this list
  // either when the user adds another one or when the whole item is added to cart.
  const [placements, setPlacements] = useState<CustomPlacement[]>([]);
  const [controls, setControls] = useState(true);
  const [snap, setSnap] = useState(true);
  const [gallery, setGallery] = useState(false);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(initialHint);
  const filterId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const sequence = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const drag = useRef<{ mode: "move" | "resize"; x: number; y: number; box: DesignBox } | null>(
    null,
  );
  const type = types.find((type) => type.id === typeId) ?? types[0];
  const forType = options.garmentVariants.filter((variant) => variant.productTypeId === type?.id);
  const cuts = options.cuts.filter((cut) => forType.some((variant) => variant.cutId === cut.id));
  const cut = cuts.find((cut) => cut.id === cutId) ?? cuts[0];
  const forCut = forType.filter((variant) => variant.cutId === cut?.id);
  const colors = options.colors.filter((color) =>
    forCut.some((variant) => variant.colorId === color.id),
  );
  const color = colors.find((color) => color.id === colorId) ?? colors[0];
  const sizes = options.sizes.filter((size) =>
    forCut.some((variant) => variant.colorId === color?.id && variant.size === size.value),
  );
  const size = sizes.find((size) => size.value === sizeValue)?.value ?? sizes[0]?.value;
  const areas = type?.printAreas ?? [];
  const area = areas.find((area) => area.id === areaId) ?? areas[0];
  const background = findGarmentMockup(options.garmentMockups, type?.id, cut?.id, area?.id);
  const scale = previewScale(types.flatMap((type) => type.printAreas));
  const bounds = previewArea(
    area?.widthMm ?? 300,
    area?.heightMm ?? 400,
    scale,
    area?.xMm,
    area?.yMm,
  );
  const areaKey = `${type?.id}:${area?.id}:${area?.widthMm}:${area?.heightMm}:${scale}`;
  const box =
    asset && area
      ? position?.areaKey === areaKey
        ? position.box
        : fitDesign(asset.widthPx, asset.heightPx, bounds)
      : null;
  const mm = box && area ? placementInMm(box, bounds, area.widthMm, area.heightMm) : null;
  const draftPlacement: CustomPlacement | null =
    asset && mm && area
      ? {
          printAreaId: area.id,
          areaWidthMm: area.widthMm,
          areaHeightMm: area.heightMm,
          upload: asset,
          ...mm,
        }
      : null;
  const allPlacements = draftPlacement ? [...placements, draftPlacement] : placements;
  // Several motifs can share one print area (e.g. two logos on the front); a
  // different area is a different side of the garment and gets its own view.
  const placementsOnArea = area ? placements.filter((item) => item.printAreaId === area.id) : [];
  const ready = !!(type && cut && color && size && area);
  const count = Number(quantity);
  const validQuantity = Number.isInteger(count) && count >= 1 && count <= 99;
  const resetPosition = () => {
    drag.current = null;
    setPosition(null);
  };
  const upload = useMutation({
    gcTime: 0,
    mutationFn: ({ file, signal }: { file: File; signal: AbortSignal }) =>
      withCsrf(() => uploadsDesignsCreate({ file }, { signal })),
  });
  const busy = upload.isPending || loadingGallery;
  useEffect(
    () => () => {
      sequence.current++;
      controller.current?.abort();
    },
    [],
  );
  const selectFile = async (file: File) => {
    setError("");
    if (
      !["image/png", "image/jpeg"].includes(file.type) ||
      !file.size ||
      file.size > 20 * 1024 * 1024
    ) {
      setError("Vyberte PNG nebo JPG do 20 MB.");
      return;
    }
    const request = ++sequence.current;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setStatus("Nahrávání podkladu…");
    try {
      const result = await upload.mutateAsync({ file, signal: abort.signal });
      if (request !== sequence.current) return;
      if (
        !result.widthPx ||
        !result.heightPx ||
        !["image/png", "image/jpeg"].includes(result.mimeType)
      )
        throw new Error("Invalid upload response");
      setAsset({
        fileToken: result.fileToken,
        url: result.url,
        fileName: file.name,
        mimeType: result.mimeType,
        widthPx: result.widthPx,
        heightPx: result.heightPx,
        uploadedAt: Date.now(),
      });
      resetPosition();
      setStatus(
        "Podklad je nahraný. Umístěte jej do zvolené tiskové plochy; po změně plochy se umístění nastaví znovu.",
      );
    } catch (error) {
      if (request !== sequence.current || abort.signal.aborted) return;
      setError(
        error instanceof ApiError && error.status === 413
          ? "Podklad je příliš velký. Vyberte soubor do 20 MB."
          : error instanceof ApiError && error.status === 429
            ? "Příliš mnoho požadavků. Chvíli počkejte a nahrajte soubor znovu."
            : error instanceof ApiError
              ? error.message
              : "Podklad se nepodařilo nahrát. Zkuste to znovu.",
      );
      setStatus(initialHint);
    } finally {
      if (request === sequence.current) upload.reset();
    }
  };
  const point = (event: PointerEvent<SVGElement>) => {
    const matrix = svg.current?.getScreenCTM();
    return matrix
      ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
      : { x: 0, y: 0 };
  };
  const startDrag = (event: PointerEvent<SVGRectElement>, mode: "move" | "resize") => {
    if (!box || !event.isPrimary || event.button !== 0) return;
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
    const ratio = start.box.height / start.box.width;
    setPosition({
      areaKey,
      box:
        start.mode === "move"
          ? moveDesign(start.box, dx, dy, snap, bounds)
          : resizeDesign(start.box, (dx + dy * ratio) / (1 + ratio ** 2), bounds),
    });
  };
  const keyMove = (event: KeyboardEvent<SVGRectElement>, mode: "move" | "resize") => {
    if (!box || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const step = event.shiftKey ? 20 : 5;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    setPosition({
      areaKey,
      box:
        mode === "move"
          ? moveDesign(box, dx, dy, false, bounds)
          : resizeDesign(box, dx || -dy, bounds),
    });
  };
  return (
    <>
      {!ready && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Vlastní potisk zatím není dostupný. Chybí aktivní typ oblečení s tiskovou plochou, střih,
          barva nebo velikost.
        </Alert>
      )}
      <div className="custom-body">
        <div
          className="shirt-preview"
          role="group"
          aria-label={`Schematický náhled tiskové plochy – ${color?.name ?? "bez barvy"}`}
        >
          <div className="shirt-preview-sticky">
            <div className="preview-toolbar">
              <Button
                variant={controls ? "contained" : "outlined"}
                aria-pressed={controls}
                onClick={() => setControls((value) => !value)}
              >
                {controls ? "Skrýt" : "Zobrazit"} ovládací prvky
              </Button>
              {controls && (
                <Button
                  variant={snap ? "contained" : "outlined"}
                  aria-pressed={snap}
                  onClick={() => setSnap((value) => !value)}
                >
                  {snap ? "Vypnout" : "Zapnout"} centrování
                </Button>
              )}
            </div>
            <svg
              ref={svg}
              className="shirt-art"
              viewBox={garmentViewBox}
              aria-label="Editor umístění potisku"
            >
              <GarmentLayer color={color?.hexValue} background={background} />
              {controls && area && (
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
              )}
              {area &&
                placementsOnArea.map((item, index) => (
                  <image
                    key={index}
                    href={new URL(item.upload.url, `${apiBaseUrl}/`).href}
                    {...placementToBox(item, bounds, item.areaWidthMm, item.areaHeightMm)}
                    preserveAspectRatio="xMidYMid meet"
                  />
                ))}
              {asset && box && (
                <g>
                  <image
                    href={new URL(asset.url, `${apiBaseUrl}/`).href}
                    {...box}
                    preserveAspectRatio="xMidYMid meet"
                  />
                  {controls && (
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
                  )}
                </g>
              )}
            </svg>
            <Typography className="preview-note" variant="caption" color="text.secondary">
              Oděv je ilustrační. Rozměry a pozice motivu se měří od zvolené tiskové plochy.
            </Typography>
          </div>
        </div>
        <Stack
          component="form"
          className="custom-panel"
          spacing={2}
          onSubmit={(event) => {
            event.preventDefault();
            if (!validQuantity) return;
            if (!ready || !allPlacements.length || busy) {
              setError("Nejprve vyberte variantu, tiskovou plochu a nahrajte podklad.");
              return;
            }
            if (allPlacements.some((item) => Date.now() - item.upload.uploadedAt >= 7 * 86400000)) {
              setError("Platnost podkladu vypršela. Nahrajte jej znovu.");
              return;
            }
            const added = add({
              kind: "custom",
              name:
                allPlacements.length === 1
                  ? `Vlastní potisk – ${allPlacements[0]!.upload.fileName}`
                  : `Vlastní potisk – ${allPlacements.length} motivy`,
              productTypeId: type.id,
              cutId: cut.id,
              colorId: color.id,
              size,
              quantity: count,
              placements: allPlacements,
            });
            if (added) {
              setPlacements([]);
              setAsset(null);
              resetPosition();
            }
          }}
        >
          <Typography component="h3" variant="h6">
            Nastavení potisku
          </Typography>
          <TextField
            select
            fullWidth
            id={`${filterId}-type`}
            label="Typ oblečení"
            value={type?.id ?? ""}
            onChange={(event) => {
              setTypeId(event.target.value);
              setAreaId("");
              setAsset(null);
              setPlacements([]);
              resetPosition();
            }}
            disabled={!types.length}
          >
            {types.map((type) => (
              <MenuItem key={type.id} value={type.id}>
                {type.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            fullWidth
            id={`${filterId}-cut`}
            label="Střih"
            value={cut?.id ?? ""}
            onChange={(event) => setCutId(event.target.value)}
            disabled={!cuts.length}
          >
            {cuts.map((cut) => (
              <MenuItem key={cut.id} value={cut.id}>
                {cut.name}
              </MenuItem>
            ))}
          </TextField>
          <VariantChoice
            label="Barva"
            name="color"
            value={color?.id ?? ""}
            options={colors.map((item) => ({
              value: item.id,
              label: item.name,
              color: item.hexValue,
            }))}
            onChange={setColorId}
          />
          <TextField
            select
            fullWidth
            id={`${filterId}-area`}
            label="Tisková plocha"
            value={area?.id ?? ""}
            onChange={(event) => {
              setAreaId(event.target.value);
              resetPosition();
            }}
            disabled={!areas.length}
          >
            {areas.map((area) => (
              <MenuItem key={area.id} value={area.id} sx={{ whiteSpace: "normal" }}>
                {area.name} ({area.widthMm} × {area.heightMm} mm)
              </MenuItem>
            ))}
          </TextField>
          <Box className="custom-fields-pair">
            <Button variant="outlined" onClick={() => setGallery(true)} disabled={!ready || busy}>
              Naše potisky
            </Button>
            <Button
              variant="outlined"
              onClick={() => fileInput.current?.click()}
              disabled={!ready || busy}
            >
              Vlastní potisk
            </Button>
          </Box>
          <input
            ref={fileInput}
            type="file"
            aria-label="Nahrát vlastní potisk"
            accept="image/png,image/jpeg"
            hidden
            disabled={!ready || busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void selectFile(file);
            }}
          />
          <button
            type="button"
            className="custom-dropzone"
            onClick={() => fileInput.current?.click()}
            disabled={!ready || busy}
          >
            <UploadOutlined aria-hidden="true" /> Nahrát obrázek
          </button>
          {asset && mm && (
            <>
              <div className="design-dimensions">
                <span>
                  Vybraný potisk: <b>{asset.fileName}</b>
                </span>
                <strong>
                  {mm.width} × {mm.height} mm
                </strong>
                <span>
                  Pozice: {mm.x} × {mm.y} mm od levého horního rohu plochy.
                </span>
              </div>
              <Box className="custom-fields-pair">
                <Button
                  onClick={resetPosition}
                  disabled={!position || position.areaKey !== areaKey}
                >
                  Obnovit umístění
                </Button>
                <Button
                  color="error"
                  onClick={() => {
                    sequence.current++;
                    controller.current?.abort();
                    upload.reset();
                    setLoadingGallery(false);
                    setAsset(null);
                    resetPosition();
                    setError("");
                    setStatus(initialHint);
                  }}
                >
                  Odebrat potisk
                </Button>
              </Box>
              <Typography variant="body2" color="text.secondary">
                Chcete potisk i na další straně (např. na záda nebo rukáv) nebo víc motivů na jedné
                ploše? Klikněte na tlačítko níže – jinak se tento potisk uloží automaticky při
                přidání do košíku.
              </Typography>
              <Button
                variant="outlined"
                disabled={!draftPlacement}
                onClick={() => {
                  if (!draftPlacement) return;
                  setPlacements((current) => [...current, draftPlacement]);
                  setAsset(null);
                  resetPosition();
                  setStatus(
                    "Potisk byl uložen na oblečení. Vyberte další tiskovou plochu nebo nahrajte další motiv.",
                  );
                }}
              >
                Uložit potisk a přidat další
              </Button>
            </>
          )}
          {placements.length > 0 && (
            <Stack className="custom-placement-list" spacing={1}>
              <Typography variant="body2">Přidané potisky na tomto oblečení:</Typography>
              {placements.map((item, index) => {
                const placementArea = areas.find((candidate) => candidate.id === item.printAreaId);
                return (
                  <Box key={`${item.printAreaId}-${index}`} className="custom-placement-row">
                    <span>
                      {placementArea?.name ?? "Tisková plocha"} – {item.upload.fileName} (
                      {item.width} × {item.height} mm)
                    </span>
                    <Button
                      color="error"
                      size="small"
                      aria-label={`Odebrat potisk ${item.upload.fileName} z plochy ${placementArea?.name ?? ""}`}
                      onClick={() =>
                        setPlacements((current) => current.filter((_, i) => i !== index))
                      }
                    >
                      Odebrat
                    </Button>
                  </Box>
                );
              })}
            </Stack>
          )}
          <Typography variant="body2" color="text.secondary" role="status">
            {status}
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          <Box className="custom-fields-pair">
            <TextField
              select
              fullWidth
              id={`${filterId}-size`}
              label="Velikost"
              value={size ?? ""}
              onChange={(event) => setSizeValue(event.target.value)}
              disabled={!sizes.length}
            >
              {sizes.map((size) => (
                <MenuItem key={size.value} value={size.value}>
                  {size.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              fullWidth
              id={`${filterId}-quantity`}
              label="Počet kusů"
              type="number"
              slotProps={{ htmlInput: { min: 1, max: 99, step: 1 } }}
              required
              error={!validQuantity}
              helperText={!validQuantity ? "Zadejte 1 až 99 kusů." : undefined}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </Box>
          <Typography variant="body2" color="text.secondary">
            Cenu potisku spočítáme automaticky a zobrazíme v košíku.
          </Typography>
          <Button
            type="submit"
            variant="contained"
            disabled={!ready || !allPlacements.length || busy || !validQuantity}
          >
            Přidat návrh do košíku
          </Button>
        </Stack>
      </div>
      <Dialog open={gallery} onClose={() => setGallery(false)} maxWidth="md" fullWidth>
        <DialogTitle>
          Vyberte potisk
          <IconButton
            className="dialog-close"
            aria-label="Zavřít galerii potisků"
            onClick={() => setGallery(false)}
          >
            <Close />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <CatalogFeedback query={motifs} label="Potisky" />
          {motifs.isSuccess && !galleryItems.length && (
            <p role="status">Zatím zde nejsou žádné motivy.</p>
          )}
          <div className="design-grid">
            {galleryItems.map((item) => (
              <button
                key={item.id}
                disabled={busy}
                aria-label={item.name}
                onClick={() => {
                  setGallery(false);
                  setError("");
                  const request = ++sequence.current;
                  controller.current?.abort();
                  const abort = new AbortController();
                  controller.current = abort;
                  setLoadingGallery(true);
                  void fetch(item.src, { signal: abort.signal })
                    .then(async (response) => {
                      if (!response.ok) throw new Error("Image fetch failed");
                      const blob = await response.blob();
                      const type = ["image/png", "image/jpeg"].includes(blob.type)
                        ? blob.type
                        : "image/png";
                      const ext = type === "image/jpeg" ? "jpg" : "png";
                      return new File([blob], `${item.name}.${ext}`, { type });
                    })
                    .then(async (file) => {
                      if (request === sequence.current) {
                        setLoadingGallery(false);
                        await selectFile(file);
                      }
                    })
                    .catch(() => {
                      if (request === sequence.current && !abort.signal.aborted) {
                        setLoadingGallery(false);
                        setError("Potisk se nepodařilo načíst. Zkuste jiný nebo nahrajte vlastní.");
                      }
                    });
                }}
              >
                <img src={item.src} alt={item.name} />
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
