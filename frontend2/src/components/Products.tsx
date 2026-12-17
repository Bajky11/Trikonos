import { Button, Typography } from "@mui/material";
import { Link } from "react-router-dom";
import { useState } from "react";
import { money } from "../data/catalog";
import type { MotifList } from "../api/generated/models";
import { useCategoriesList } from "../api/generated/api";
import { apiBaseUrl } from "../api/http";

export function ProductArt({
  src,
  priority = false,
  name = "",
  className = "",
}: {
  priority?: boolean;
  src?: string | null;
  name?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState<string>();
  const url = src ? new URL(src, `${apiBaseUrl}/`).href : undefined;
  return url && failed !== url ? (
    <div className={`product-art product-art-photo ${className}`}>
      <img
        src={url}
        alt={name}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        onError={() => setFailed(url)}
      />
    </div>
  ) : (
    <div
      role={name ? "img" : undefined}
      aria-label={name || undefined}
      className={`product-art product-art-placeholder ${className}`}
    >
      Náhled není k dispozici
    </div>
  );
}
export function ProductCard({ product }: { product: MotifList }) {
  return (
    <article className="product-card">
      <Link to={`/produkt/${encodeURIComponent(product.slug)}`} className="product-card-link">
        <ProductArt src={product.mainImage} name={product.name} />
        <div className="product-card-details">
          <Typography component="h3" variant="h4">
            {product.name}
          </Typography>
          <p>{product.category.name}</p>
          <strong>Motiv {money(product.price / 100)}</strong>
        </div>
      </Link>
    </article>
  );
}
export function ProductStrip({
  products,
  label,
}: {
  products: readonly MotifList[];
  label: string;
}) {
  if (!products.length) return <p role="status">Zatím zde nejsou žádné motivy.</p>;
  return (
    <div className="product-strip" role="region" aria-label={label} tabIndex={0}>
      <div className="product-strip-group">
        {products.map((product) => (
          <ProductCard product={product} key={product.id} />
        ))}
      </div>
    </div>
  );
}
export function ProductFilters({
  value,
  onChange,
  href,
}: {
  href?: (value: string) => string;
  value: string;
  onChange: (value: string) => void;
}) {
  const categories = useCategoriesList();
  const filters: [string, string][] = [
    ["", "Všechna trička"],
    ...(categories.data ?? []).map((category): [string, string] => [category.slug, category.name]),
  ];
  return (
    <>
      <CatalogFeedback query={categories} label="Kategorie" />
      <div className="product-filters" role="group" aria-label="Filtrovat produkty">
        {filters.map(([id, label]) =>
          href ? (
            <Button
              component={Link}
              to={href(id)}
              key={id}
              className={`filter-button ${value === id ? "active" : ""}`}
              aria-current={value === id ? "page" : undefined}
            >
              {label}
            </Button>
          ) : (
            <Button
              className={`filter-button ${value === id ? "active" : ""}`}
              key={id}
              aria-pressed={value === id}
              onClick={() => onChange(id)}
            >
              {label}
            </Button>
          ),
        )}
      </div>
    </>
  );
}
export function CatalogFeedback({
  query,
  label = "Produkty",
}: {
  query: { isPending: boolean; isError: boolean; refetch: () => unknown };
  label?: string;
}) {
  if (query.isPending) return <p role="status">Načítání…</p>;
  if (!query.isError) return null;
  return (
    <div role="alert">
      <p>{label} se nepodařilo načíst.</p>
      <Button onClick={() => void query.refetch()}>Zkusit znovu</Button>
    </div>
  );
}
export function VariantChoice({
  label,
  name,
  value,
  options,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  options: { value: string; label: string; color?: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className={`choice-field ${name === "color" ? "color-field" : ""}`}>
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <label key={option.value}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              required
            />
            <span>
              {option.color ? (
                <>
                  <i style={{ background: option.color }} />
                  <span className="sr-only">{option.label}</span>
                </>
              ) : (
                option.label
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export function CatalogLink() {
  return (
    <Button variant="contained" component={Link} to="/tricka" endIcon={<span>→</span>}>
      Všechna trička
    </Button>
  );
}
