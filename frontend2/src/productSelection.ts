import type { CatalogOptionsResponse, MotifDetail } from "./api/generated/models";

export function productSelection(product: MotifDetail, options: CatalogOptionsResponse, type = "") {
  const variants = product.variants.filter(
    (variant) =>
      options.productTypes.some((item) => item.id === variant.productTypeId) &&
      options.cuts.some((item) => item.id === variant.cutId) &&
      options.colors.some((item) => item.id === variant.colorId) &&
      options.sizes.some((item) => item.value === variant.size),
  );
  const types = options.productTypes.filter((item) =>
    variants.some((variant) => variant.productTypeId === item.id),
  );
  const defaultVariants = variants.filter((variant) => variant.colorId === product.defaultColorId);
  const productType =
    types.find((item) => item.id === type) ??
    types.find((item) => defaultVariants.some((variant) => variant.productTypeId === item.id)) ??
    types[0];
  return { variants, types, defaultVariants, productType };
}
