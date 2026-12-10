import { useState } from "react";
import { Link } from "react-router-dom";
import { useMotifsList } from "../api/generated/api";
import { CatalogFeedback, CatalogLink, ProductFilters, ProductStrip } from "./Products";

export function HomeCatalog() {
  const [category, setCategory] = useState("");
  const selection = useMotifsList({ category: category || undefined, pageSize: 8 });
  return (
    <section id="potisky" className="collection-section home-catalog">
      <div className="shell">
        <div className="section-heading">
          <div>
            <span className="section-label">01 / Kolekce</span>
            <h2>Vyber si svůj motiv</h2>
          </div>
          <div className="home-catalog-cta-desktop">
            <CatalogLink />
          </div>
        </div>
        <div className="home-catalog-filters">
          <ProductFilters value={category} onChange={setCategory} />
          <Link to="/tricka" className="home-catalog-more">
            Další kategorie <span>→</span>
          </Link>
        </div>
        <CatalogFeedback query={selection} />
        {selection.isSuccess && (
          <ProductStrip products={selection.data.results} label="Vyber si svůj motiv" />
        )}
        <div className="home-catalog-cta-mobile">
          <CatalogLink />
        </div>
      </div>
    </section>
  );
}
