import { Link } from "react-router-dom";
import { Typography } from "@mui/material";
import { useCatalogOptionsRetrieve } from "../api/generated/api";
import { CatalogFeedback } from "../components/Products";
import { CustomEditor } from "../components/CustomPrint";
import { CustomPrintGallery } from "../components/CustomPrintGallery";
import { useTitle } from "../useTitle";

export function CustomPrintPage() {
  useTitle("Vlastní potisk — Trikonoš");
  const options = useCatalogOptionsRetrieve();
  return (
    <main className="page-main custom-page" id="vlastni-potisk">
      <div className="shell">
        <nav className="breadcrumbs" aria-label="Drobečková navigace">
          <Link to="/">Domů</Link>
          <span>/</span>
          <span>Vlastní potisk</span>
        </nav>
        <div className="custom-heading">
          <span className="section-label">02 / Na zakázku</span>
          <h1>Vlastní potisk</h1>
        </div>
        <CatalogFeedback query={options} label="Možnosti vlastního potisku" />
        {options.data && <CustomEditor options={options.data} />}
        <div className="collection-heading">
          <Typography component="h2" variant="h3">
            Některá trička s vlastním potiskem
          </Typography>
        </div>
        <CustomPrintGallery />
      </div>
    </main>
  );
}
