import { Link } from "react-router-dom";
import { Button } from "@mui/material";
import { useCatalogSeasonRetrieve } from "../api/generated/api";
import { ProductStrip } from "./Products";

export function Seasonal() {
  const season = useCatalogSeasonRetrieve({
    query: { retry: false, refetchOnWindowFocus: false },
  });
  // No active season (admin hasn't set one, or the request failed) - this is
  // a promotional homepage extra, not core content, so just render nothing
  // rather than showing an error or a stale hardcoded banner.
  if (!season.isSuccess || !season.data) return null;
  const { id, name, tagline, ctaLabel, backgroundColor, motifs } = season.data;
  // Only the motifs the admin picked for this season, not the whole catalog -
  // linked by the season's own id, not a long list of motif UUIDs in the URL.
  const catalogLink = motifs.length
    ? `/tricka?${new URLSearchParams({ sezona: id, nazev: name })}`
    : "/tricka";
  return (
    <section
      id="sezona"
      className="season-banner"
      aria-label="Sezonní kolekce"
      style={backgroundColor ? { background: backgroundColor } : undefined}
    >
      <div className="shell season-banner-inner">
        <div>
          <p className="season-banner-eyebrow">Právě teď · sezóna</p>
          <h2>{name}</h2>
          {tagline && <p className="season-banner-tagline">{tagline}</p>}
        </div>
        <Button component={Link} to={catalogLink} variant="contained" className="season-banner-cta">
          <span className="season-banner-cta-full">{ctaLabel || "Zobrazit motivy"}</span>
          <span className="season-banner-cta-short">Motivy</span> <span>→</span>
        </Button>
      </div>
      {motifs.length > 0 && (
        <div className="shell season-banner-gallery">
          <ProductStrip products={motifs} label={`Motivy sezóny ${name}`} />
        </div>
      )}
    </section>
  );
}
