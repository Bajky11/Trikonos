import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MenuItem, TextField, Typography } from "@mui/material";
import { adminPrintAreasList, useCatalogOptionsRetrieve } from "../../api/generated/api";
import type { AdminProductType } from "../../api/generated/models";
import { allPages } from "./api";
import { lookupApis } from "../lookups/api";
import { GarmentMockupField } from "./GarmentMockupField";

const SHARED_CUT = "__shared__";

export function ProductTypeMockups({ productType }: { productType: AdminProductType }) {
  const [cutChoice, setCutChoice] = useState(SHARED_CUT);
  const cuts = useQuery({
    queryKey: ["/api/v1/admin/cuts", "all"],
    queryFn: () => allPages((page) => lookupApis.cuts.list({ page, pageSize: 100 })),
  });
  const printAreas = useQuery({
    queryKey: ["/api/v1/admin/print-areas", "all", productType.id],
    queryFn: ({ signal }) =>
      allPages((page) =>
        adminPrintAreasList({ page, pageSize: 100, productType: productType.id }, { signal }),
      ),
  });
  const options = useCatalogOptionsRetrieve();
  const mockups = options.data?.garmentMockups ?? [];
  const cutId = cutChoice === SHARED_CUT ? undefined : cutChoice;
  const urlFor = (printAreaId?: string) =>
    mockups.find(
      (item) =>
        item.productTypeId === productType.id &&
        (item.cutId ?? undefined) === cutId &&
        (item.printAreaId ?? undefined) === printAreaId,
    )?.url;
  return (
    <div className="product-type-mockups">
      <p>
        Podklad náhledu se používá pro vlastní potisk a náhled na stránce produktu. Podklad bez
        vybraného střihu platí pro všechny střihy a podklad bez vybrané strany platí pro všechny
        strany, dokud nemají vlastní.
      </p>
      <TextField
        select
        label="Střih"
        value={cutChoice}
        onChange={(event) => setCutChoice(event.target.value)}
      >
        <MenuItem value={SHARED_CUT}>Všechny střihy (sdílený)</MenuItem>
        {(cuts.data ?? []).map((cut) => (
          <MenuItem key={cut.id} value={cut.id}>
            {cut.name}
          </MenuItem>
        ))}
      </TextField>
      <div className="product-type-mockup-list">
        <Typography component="h4" variant="h6">
          Obecný (všechny strany)
        </Typography>
        <GarmentMockupField
          productTypeId={productType.id}
          cutId={cutId}
          url={urlFor(undefined)}
          disabled={false}
        />
        {printAreas.data?.map((area) => (
          <div key={area.id}>
            <Typography component="h4" variant="h6">
              {area.name}
            </Typography>
            <GarmentMockupField
              productTypeId={productType.id}
              cutId={cutId}
              printAreaId={area.id}
              url={urlFor(area.id)}
              disabled={false}
            />
          </div>
        ))}
        {printAreas.isSuccess && !printAreas.data.length && (
          <p className="muted">
            Tento typ oblečení zatím nemá žádné tiskové plochy (číselník „Tiskové plochy“).
          </p>
        )}
      </div>
    </div>
  );
}
