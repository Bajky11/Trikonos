import { Link } from "react-router-dom";
import { Button } from "@mui/material";

export function Seasonal() {
  return (
    <section id="sezona" className="season-banner" aria-label="Sezonní kolekce">
      <div className="shell season-banner-inner">
        <div>
          <p className="season-banner-eyebrow">Právě teď · sezóna</p>
          <h2>Vánoce</h2>
          <p className="season-banner-tagline">Trocha hor. Trocha kouzla. Radost pod stromeček.</p>
        </div>
        <Button component={Link} to="/tricka" variant="contained" className="season-banner-cta">
          <span className="season-banner-cta-full">Vánoční motivy</span>
          <span className="season-banner-cta-short">Motivy</span> <span>→</span>
        </Button>
      </div>
    </section>
  );
}
