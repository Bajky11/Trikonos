import { useCatalogSeasonRetrieve } from "./generated/api";

export function useActiveSeason() {
  const season = useCatalogSeasonRetrieve({
    query: { retry: false, refetchOnWindowFocus: false },
  });
  return season.isSuccess ? season.data : null;
}
