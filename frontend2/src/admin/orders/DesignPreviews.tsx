import { useState, type ReactNode } from "react";
import { Dialog, IconButton } from "@mui/material";
import { Link } from "react-router-dom";
import { motifPlacement } from "../../components/motifPlacement";
import Fullscreen from "@mui/icons-material/Fullscreen";
import Close from "@mui/icons-material/Close";
import { useCatalogOptionsRetrieve, useAdminMotifsRetrieve } from "../../api/generated/api";
import type { AdminOrderItem, AdminPlacement } from "../../api/generated/models";
import { findGarmentMockup } from "../../data/catalog";
import { GarmentPreview, GarmentLayer, garmentViewBox } from "../../components/GarmentPreview";
import { previewArea, previewScale } from "../../components/designGeometry";
import { orderAssetUrl as assetUrl } from "./files";

function PlacementGroupPreview({
  item,
  placements,
  background,
}: {
  item: AdminOrderItem;
  placements: AdminPlacement[];
  background?: string;
}) {
  const { widthMm, heightMm, xMm, yMm } = placements[0]!.printArea;
  const scale = previewScale([{ widthMm, heightMm }]);
  const area = previewArea(widthMm, heightMm, scale, xMm, yMm);
  return (
    <svg
      className="order-placement-canvas"
      viewBox={garmentViewBox}
      role="img"
      aria-label={`${item.itemLabel} – ${placements[0]!.printArea.name}`}
    >
      <GarmentLayer color={item.color?.hexValue} background={background} />
      {placements.map(
        (placement) =>
          assetUrl(placement.url) && (
            <image
              key={placement.id}
              href={assetUrl(placement.url)}
              x={area.x + ((placement.x ?? 0) / widthMm) * area.width}
              y={area.y + ((placement.y ?? 0) / heightMm) * area.height}
              width={(placement.width / widthMm) * area.width}
              height={(placement.height / heightMm) * area.height}
              transform={`rotate(${placement.rotationDeg ?? 0} ${area.x + (((placement.x ?? 0) + placement.width / 2) * area.width) / widthMm} ${area.y + (((placement.y ?? 0) + placement.height / 2) * area.height) / heightMm})`}
              preserveAspectRatio="xMidYMid meet"
            />
          ),
      )}
    </svg>
  );
}

function CatalogPhoto({ item }: { item: AdminOrderItem }) {
  const motif = useAdminMotifsRetrieve(item.motif!.id, {
    query: { retry: false, staleTime: 60000 },
  });
  const photos = motif.data?.images ?? [];
  const photo =
    photos.find(
      (image) =>
        image.colorId === item.color.id &&
        image.cutId === item.cut.id &&
        image.productTypeId === item.productType.id,
    ) ??
    photos.find((image) => image.colorId === item.color.id) ??
    photos[0];
  return photo ? (
    <img src={assetUrl(photo.url)} alt={photo.altText || item.itemLabel} />
  ) : (
    <span>{motif.isLoading ? "Načítám…" : "Náhled není k dispozici"}</span>
  );
}
function Preview({ item, placements }: { item: AdminOrderItem; placements?: AdminPlacement[] }) {
  const options = useCatalogOptionsRetrieve();
  const { side, box } = motifPlacement(
    options.data?.productTypes.find((product) => product.id === item.productType.id),
    item.previewPlacement,
  );
  const background = findGarmentMockup(
    options.data?.garmentMockups,
    item.productType.id,
    item.cut.id,
    placements?.[0]?.printArea.id ?? side?.id,
  );
  if (placements)
    return <PlacementGroupPreview item={item} placements={placements} background={background} />;
  if (item.motif && !item.designImageUrl) return <CatalogPhoto item={item} />;
  return (
    <GarmentPreview
      box={box}
      design={item.designImageUrl ? assetUrl(item.designImageUrl) : undefined}
      background={background}
      color={item.color.hexValue}
      label={item.itemLabel}
    />
  );
}
function Frame({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="design-frame"
        aria-label={"Zvětšit náhled – " + label}
        onClick={() => setOpen(true)}
      >
        {children}
        <b>{label}</b>
        <Fullscreen />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} aria-label={label} maxWidth="md">
        <div className="design-zoom">
          {children}
          <IconButton aria-label="Zavřít" onClick={() => setOpen(false)}>
            <Close />
          </IconButton>
        </div>
      </Dialog>
    </>
  );
}
function sidesOf(item: AdminOrderItem) {
  const sides = new Map<string, AdminPlacement[]>();
  for (const placement of item.placements) {
    const side = sides.get(placement.printArea.id);
    if (side) side.push(placement);
    else sides.set(placement.printArea.id, [placement]);
  }
  return [...sides.values()];
}
export function DesignThumbnail({ item }: { item: AdminOrderItem }) {
  return (
    <span aria-hidden="true" className="design-mini">
      <Preview item={item} placements={sidesOf(item)[0]} />
    </span>
  );
}
function useSideName() {
  const options = useCatalogOptionsRetrieve();
  return (row: AdminOrderItem) =>
    motifPlacement(
      options.data?.productTypes.find((product) => product.id === row.productType.id),
      row.previewPlacement,
    ).side?.name ?? "Přední strana";
}

function PrintSource({ url, label }: { url: string; label: string }) {
  const src = url && assetUrl(url);
  return src ? (
    <a href={src} target="_blank" rel="noreferrer">
      <img src={src} alt={label} />
      <span className="print-controls">Originální podklad</span>
    </a>
  ) : (
    <strong>Podklad není dostupný.</strong>
  );
}

export function PrintDesignPreviews({ item }: { item: AdminOrderItem }) {
  const sideName = useSideName();
  return (
    <>
      {item.motif && (
        <div className="print-artwork">
          <figure>
            <Preview item={item} />
            <figcaption>
              {item.designImageUrl ? sideName(item) : "Katalogová fotografie"}
            </figcaption>
          </figure>
          {item.designImageUrl ? (
            <div className="print-source">
              <PrintSource url={item.designImageUrl} label={item.motif.name} />
              <div>
                <strong>Katalogový motiv</strong>
                <div>{item.motif.name}</div>
                <div>{sideName(item)}</div>
              </div>
            </div>
          ) : (
            <div>
              <strong>{item.motif.name}</strong>
              <div>Samostatný podklad není k dispozici.</div>
            </div>
          )}
        </div>
      )}
      {sidesOf(item).map((group) => {
        const area = group[0]!.printArea;
        return (
          <div key={area.id} className="print-artwork">
            <figure>
              <Preview item={item} placements={group} />
              <figcaption>
                {area.name} ({area.widthMm} × {area.heightMm} mm)
              </figcaption>
            </figure>
            <div>
              {group.map((placement) => (
                <div key={placement.id} className="print-source">
                  <PrintSource
                    url={placement.url}
                    label={`Podklad: ${item.itemLabel}, ${area.name}`}
                  />
                  <div>
                    <strong>Motiv {item.placements.indexOf(placement) + 1}</strong>
                    <div>
                      {placement.width} × {placement.height} mm
                    </div>
                    <div>
                      x={placement.x ?? 0}, y={placement.y ?? 0} mm
                    </div>
                    <div>Rotace {placement.rotationDeg ?? 0}°</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {!item.motif && !item.placements.length && <p>Obrázek motivu není k dispozici.</p>}
    </>
  );
}

export function DesignPreviews({ items }: { items: AdminOrderItem[] }) {
  const item = items[0]!;
  const sideName = useSideName();
  const sides = sidesOf(item);
  if (!item.motif && !sides.length) return null;
  return (
    <div className="order-design-grid design-previews">
      {sides.map((group) => {
        const area = group[0]!.printArea;
        return (
          <div key={area.id}>
            <Frame label={area.name}>
              <Preview item={item} placements={group} />
            </Frame>
            <small>
              {area.name} – {group.length}{" "}
              {group.length === 1 ? "motiv" : group.length < 5 ? "motivy" : "motivů"}
            </small>
            {group.map((placement) => {
              const url = placement.url && assetUrl(placement.url);
              const dimensions = placement.width + " × " + placement.height + " mm";
              return (
                <div key={placement.id} className="design-source">
                  {url && <img src={url} alt="" />}
                  <div>
                    <strong>Motiv {item.placements.indexOf(placement) + 1}</strong>
                    <small>
                      {area.name} · {dimensions} · x {placement.x ?? 0}, y {placement.y ?? 0} mm ·{" "}
                      {placement.rotationDeg ?? 0}°
                    </small>
                  </div>
                  {url && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={
                        "Zobrazit podklad" + (group.length > 1 ? " (" + dimensions + ")" : "")
                      }
                    >
                      Podklad
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
      {item.motif && (
        <div>
          <Frame label={item.designImageUrl ? sideName(item) : "Katalogová fotografie"}>
            <Preview item={item} />
          </Frame>
          <small>
            {item.designImageUrl
              ? item.productType.name + " · " + item.cut.name + " · " + item.color.name
              : "Pro náhled na oděvu nahrajte průhledné PNG motivu."}
          </small>
          <Link to={"/admin/produkty?motiv=" + item.motif.id}>
            {item.designImageUrl ? "Upravit umístění motivu" : "Nahrát PNG motivu"}
          </Link>
        </div>
      )}
      {item.motif && items.length > 1 && (
        <div>
          <strong>Stejný motiv ve více variantách oděvu</strong>
          <div className="design-options">
            {items.map((row) => (
              <div key={row.id}>
                <Frame label={row.productType.name + " · " + row.cut.name + " · " + row.color.name}>
                  <Preview item={row} />
                </Frame>
                <strong>{row.size}</strong> · {row.quantity} ks
                {row.designImageUrl && <small>{sideName(row)}</small>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
