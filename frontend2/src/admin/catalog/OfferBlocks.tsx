import { Button, IconButton, MenuItem, TextField } from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import { SizeEnum } from "../../api/generated/models";
import type { MotifVariantRef, SizeEnum as Size } from "../../api/generated/models";
import { GarmentMockupField } from "./GarmentMockupField";
import type { useVariantLookups } from "./api";

export type Lookups = NonNullable<ReturnType<typeof useVariantLookups>["data"]>;
export const sizeLabel = (size: string, lookups: Lookups) =>
  lookups.sizes.find((item) => item.value === size)?.label ?? size;
type Garment = Pick<MotifVariantRef, "productTypeId" | "cutId">;
type OfferBlock = Garment & { key: string; colors: string[]; sizes: Size[]; gaps: Set<string> };
export const garmentKey = (row: Garment) => `${row.productTypeId}:${row.cutId}`;
export const newOfferBlock = (): OfferBlock => ({
  key: crypto.randomUUID(),
  productTypeId: "",
  cutId: "",
  colors: [],
  sizes: [],
  gaps: new Set(),
});
export const variantKey = (row: MotifVariantRef) => `${garmentKey(row)}:${row.colorId}:${row.size}`;
export const garmentName = (row: Garment, lookups: Lookups) =>
  `${lookups.productTypes.find((item) => item.id === row.productTypeId)?.name ?? "Neznámý typ"} · ${lookups.cuts.find((item) => item.id === row.cutId)?.name ?? "Neznámý střih"}`;
const pair = (color: string, size: string) => `${color}:${size}`;
const sizes = Object.values(SizeEnum);

export function groupGarments(rows: MotifVariantRef[]) {
  const groups = new Map<string, MotifVariantRef[]>();
  for (const row of rows) {
    const key = garmentKey(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return [...groups.values()];
}

export function blocksFromVariants(rows: MotifVariantRef[]): OfferBlock[] {
  return groupGarments(rows).map((group) => {
    const { productTypeId, cutId } = group[0];
    const colors = [...new Set(group.map((row) => row.colorId))];
    const selectedSizes = sizes.filter((size) => group.some((row) => row.size === size));
    const existing = new Set(group.map((row) => pair(row.colorId, row.size)));
    const gaps = new Set(
      colors
        .flatMap((color) => selectedSizes.map((size) => pair(color, size)))
        .filter((key) => !existing.has(key)),
    );
    return { key: crypto.randomUUID(), productTypeId, cutId, colors, sizes: selectedSizes, gaps };
  });
}

export function validateBlocks(blocks: OfferBlock[]) {
  const keys = new Set<string>();
  for (const block of blocks) {
    if (!block.productTypeId || !block.cutId) return "U každého oblečení vyberte typ a střih.";
    if (!variantsFromBlocks([block]).size) return "Vyberte barvy a velikosti, nebo kartu odeberte.";
    const key = garmentKey(block);
    if (keys.has(key)) return "Stejný typ a střih může být v nabídce pouze jednou.";
    keys.add(key);
  }
  return "";
}

export function variantsFromBlocks(blocks: OfferBlock[]) {
  const desired = new Map<string, MotifVariantRef>();
  for (const { productTypeId, cutId, colors, sizes, gaps } of blocks)
    for (const colorId of colors)
      for (const size of sizes) {
        if (gaps.has(pair(colorId, size))) continue;
        const row = { productTypeId, cutId, colorId, size };
        desired.set(variantKey(row), row);
      }
  return desired;
}

const toggle = <T,>(values: T[], item: T, checked: boolean) =>
  checked ? [...values, item] : values.filter((value) => value !== item);

const isChildSize = (value: string) => /^\d+$/.test(value);
const isUniversalSize = (value: string) => value === SizeEnum.UNI;
const sizeGroupDefs: [string, (value: string) => boolean][] = [
  ["Dospělí", (value) => !isChildSize(value) && !isUniversalSize(value)],
  ["Dětské", isChildSize],
  ["Ostatní", isUniversalSize],
];

// Child size labels come from the backend as "4 roky – 110 cm" - split onto
// two lines (age / height) to match the compact button design.
const splitSizeLabel = (label: string) => label.split(" – ");

const czechPlural = (count: number, one: string, few: string, many: string) =>
  count === 1 ? one : count >= 2 && count <= 4 ? few : many;

function AxisHeader({
  id,
  title,
  selectedCount,
  totalCount,
  allSelected,
  noneSelected,
  onSelectAll,
  onClear,
}: {
  id: string;
  title: string;
  selectedCount: number;
  totalCount: number;
  allSelected: boolean;
  noneSelected: boolean;
  onSelectAll: () => void;
  onClear: () => void;
}) {
  return (
    <div className="garment-axis-header">
      <h4 id={id}>{title}</h4>
      <span className="garment-axis-count" aria-hidden="true">
        {selectedCount} / {totalCount}
      </span>
      <div className="garment-axis-actions">
        <Button
          type="button"
          size="small"
          variant="text"
          color="primary"
          disabled={allSelected}
          onClick={onSelectAll}
        >
          Vybrat vše
        </Button>
        <Button
          type="button"
          size="small"
          variant="text"
          color="primary"
          disabled={noneSelected}
          onClick={onClear}
        >
          Zrušit
        </Button>
      </div>
    </div>
  );
}

export function OfferBlocks({
  blocks,
  onChange,
  lookups,
  disabled,
}: {
  blocks: OfferBlock[];
  onChange: (blocks: OfferBlock[]) => void;
  lookups: Lookups;
  disabled: boolean;
}) {
  const update = (key: string, patch: Partial<OfferBlock>) =>
    onChange(blocks.map((block) => (block.key === key ? { ...block, ...patch } : block)));
  return (
    <section className="garment-cards" aria-label="Nabídka oblečení">
      {blocks.map((block, blockIndex) => {
        const complete = !!(block.productTypeId && block.cutId);
        const name = complete ? garmentName(block, lookups) : "Nové oblečení";
        const colors = lookups.colors.filter(
          (color) => color.isActive || block.colors.includes(color.id),
        );
        const combinationCount = variantsFromBlocks([block]).size;
        return (
          <article className="garment-card" key={block.key} aria-label={name}>
            <header className="garment-card-header">
              <div>
                <p className="garment-card-eyebrow">PRODUKT {blockIndex + 1}</p>
                <h3>{name}</h3>
              </div>
              <IconButton
                aria-label={`Odebrat: ${name}`}
                disabled={disabled}
                onClick={() => onChange(blocks.filter((item) => item.key !== block.key))}
              >
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </header>
            <div className="garment-card-fields">
              {(
                [
                  ["productTypeId", "Typ oblečení", lookups.productTypes],
                  ["cutId", "Střih", lookups.cuts],
                ] as const
              ).map(([key, label, choices]) => (
                <TextField
                  key={key}
                  select
                  size="small"
                  label={label}
                  value={block[key]}
                  disabled={disabled}
                  onChange={(event) => update(block.key, { [key]: event.target.value })}
                >
                  <MenuItem value="">Vyberte</MenuItem>
                  {choices
                    .filter((item) => item.isActive || item.id === block[key])
                    .map((item) => (
                      <MenuItem key={item.id} value={item.id}>
                        {item.name}
                        {!item.isActive && " (neaktivní)"}
                      </MenuItem>
                    ))}
                </TextField>
              ))}
            </div>
            {complete && (
              <>
                <fieldset
                  className="garment-axis garment-axis-colors"
                  aria-labelledby={`${block.key}-colors`}
                  disabled={disabled}
                >
                  <AxisHeader
                    id={`${block.key}-colors`}
                    title="Barvy"
                    selectedCount={block.colors.length}
                    totalCount={colors.length}
                    allSelected={colors.every((color) => block.colors.includes(color.id))}
                    noneSelected={!block.colors.length}
                    onSelectAll={() =>
                      update(block.key, { colors: colors.map((color) => color.id) })
                    }
                    onClear={() => update(block.key, { colors: [] })}
                  />
                  {!!block.colors.length && (
                    <div className="garment-color-chips">
                      {block.colors.map((colorId) => {
                        const index = colors.findIndex((color) => color.id === colorId);
                        const color = colors[index];
                        if (!color) return null;
                        return (
                          <span className="garment-color-chip" key={colorId}>
                            <i
                              className="garment-color-chip-swatch"
                              style={{ background: color.hexValue }}
                              aria-hidden="true"
                            />
                            <span aria-hidden="true">{index + 1}</span>
                            <button
                              type="button"
                              aria-label={`Odebrat barvu: ${color.name}`}
                              disabled={disabled}
                              onClick={() =>
                                update(block.key, { colors: toggle(block.colors, colorId, false) })
                              }
                            >
                              <CloseIcon fontSize="inherit" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                  <div className="garment-color-grid">
                    {colors.map((color, index) => {
                      const selected = block.colors.includes(color.id);
                      const colorLabel = `${color.name}${color.isActive ? "" : " (neaktivní)"}`;
                      return (
                        <button
                          type="button"
                          key={color.id}
                          className="garment-color-swatch-btn"
                          aria-pressed={selected}
                          aria-label={colorLabel}
                          title={colorLabel}
                          disabled={disabled}
                          onClick={() =>
                            update(block.key, { colors: toggle(block.colors, color.id, !selected) })
                          }
                        >
                          <span
                            className="garment-color-swatch"
                            style={{ background: color.hexValue }}
                          >
                            {selected && <CheckIcon fontSize="inherit" aria-hidden="true" />}
                          </span>
                          <span className="garment-color-index" aria-hidden="true">
                            {index + 1}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <fieldset
                  className="garment-axis garment-axis-sizes"
                  aria-labelledby={`${block.key}-sizes`}
                  disabled={disabled}
                >
                  <AxisHeader
                    id={`${block.key}-sizes`}
                    title="Velikosti"
                    selectedCount={block.sizes.length}
                    totalCount={sizes.length}
                    allSelected={block.sizes.length === sizes.length}
                    noneSelected={!block.sizes.length}
                    onSelectAll={() => update(block.key, { sizes })}
                    onClear={() => update(block.key, { sizes: [] })}
                  />
                  {sizeGroupDefs.map(([groupTitle, matches]) => {
                    const groupSizes = sizes.filter(matches);
                    if (!groupSizes.length) return null;
                    return (
                      <div className="garment-size-group" key={groupTitle}>
                        <h5>{groupTitle.toUpperCase()}</h5>
                        <div className="garment-size-buttons">
                          {groupSizes.map((size) => {
                            const selected = block.sizes.includes(size);
                            const label = sizeLabel(size, lookups);
                            const lines = splitSizeLabel(label);
                            return (
                              <button
                                type="button"
                                key={size}
                                className="garment-size-btn"
                                aria-pressed={selected}
                                aria-label={label}
                                disabled={disabled}
                                onClick={() =>
                                  update(block.key, { sizes: toggle(block.sizes, size, !selected) })
                                }
                              >
                                {lines.length === 2 ? (
                                  <>
                                    <span>{lines[0]}</span>
                                    <small>{lines[1]}</small>
                                  </>
                                ) : (
                                  label
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </fieldset>
                {!!block.gaps.size && (
                  <div className="motif-offer-note">
                    <p>
                      Některé dvojice barvy a velikosti ve starší nabídce chybí. Zůstanou vypnuté,
                      dokud nabídku nesjednotíte.
                    </p>
                    <Button
                      type="button"
                      size="small"
                      disabled={disabled}
                      onClick={() => update(block.key, { gaps: new Set() })}
                    >
                      Použít velikosti pro všechny barvy
                    </Button>
                  </div>
                )}
                <GarmentMockupField
                  key={garmentKey(block)}
                  productTypeId={block.productTypeId}
                  cutId={block.cutId}
                  disabled={disabled}
                  url={lookups.mockups.find((item) => garmentKey(item) === garmentKey(block))?.url}
                />
                <footer className="garment-card-summary">
                  <p>
                    {block.colors.length}{" "}
                    {czechPlural(block.colors.length, "barva", "barvy", "barev")} ×{" "}
                    {block.sizes.length}{" "}
                    {czechPlural(block.sizes.length, "velikost", "velikosti", "velikostí")}
                  </p>
                  <p className="garment-card-summary-total">
                    {combinationCount}{" "}
                    {czechPlural(combinationCount, "varianta", "varianty", "variant")}
                  </p>
                </footer>
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}
