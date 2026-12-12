import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { useQuery, useQueryClient, useIsMutating } from "@tanstack/react-query";
import {
  Autocomplete,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  Paper,
  TableCell,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import CloseIcon from "@mui/icons-material/Close";
import {
  adminMotifsList,
  adminSeasonsCreate,
  adminSeasonsDestroy,
  adminSeasonsPartialUpdate,
  useAdminSeasonsList,
  useAdminSeasonsRetrieve,
} from "../../api/generated/api";
import type { AdminSeasonList } from "../../api/generated/models";
import { CatalogFeedback, ProductArt } from "../../components/Products";
import { DataTable } from "../../components/DataTable";
import { AdminSectionHeader } from "../AdminSectionHeader";
import { allPages, catalogMutationKey, useCatalogMutation } from "./api";
import { catalogError } from "./forms";

function useAllMotifs() {
  return useQuery({
    queryKey: ["/api/v1/admin/motifs", "season-picker"],
    queryFn: ({ signal }) =>
      allPages((page) => adminMotifsList({ page, pageSize: 100 }, { signal })),
  });
}

function SeasonForm({
  id,
  busy,
  onClose,
  onSaved,
}: {
  id?: string;
  busy: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const formId = useId();
  const detail = useAdminSeasonsRetrieve(id ?? "", {
    query: { enabled: !!id, refetchOnWindowFocus: false },
  });
  const motifs = useAllMotifs();
  const [isActive, setIsActive] = useState(detail.data?.isActive ?? false);
  const [backgroundColor, setBackgroundColor] = useState(detail.data?.backgroundColor || "#B92D25");
  const [selected, setSelected] = useState<string[]>(
    () => detail.data?.motifs.map((m) => m.id) ?? [],
  );
  const [error, setError] = useState("");
  useEffect(() => {
    if (detail.data) {
      setIsActive(detail.data.isActive ?? false);
      setBackgroundColor(detail.data.backgroundColor || "#B92D25");
      setSelected(detail.data.motifs.map((m) => m.id));
    }
  }, [detail.data]);
  const create = useCatalogMutation("seasons", adminSeasonsCreate);
  const update = useCatalogMutation(
    "seasons",
    (data: Parameters<typeof adminSeasonsPartialUpdate>[1]) => adminSeasonsPartialUpdate(id!, data),
  );
  const saving = create.isPending || update.isPending;
  if (id && !detail.data) {
    return (
      <>
        <DialogContent>
          <CatalogFeedback query={detail} label="Detail sezóny" />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Zavřít</Button>
        </DialogActions>
      </>
    );
  }
  const motifById = new Map((motifs.data ?? []).map((motif) => [motif.id, motif]));
  const move = (index: number, offset: number) =>
    setSelected((current) => {
      const next = [...current];
      const target = index + offset;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    if (!name) {
      setError("Zadejte název sezóny.");
      return;
    }
    setError("");
    const body = {
      name,
      tagline: String(data.get("tagline") ?? ""),
      ctaLabel: String(data.get("ctaLabel") ?? ""),
      backgroundColor,
      isActive,
      motifIds: selected,
    };
    const mutation = id ? update : create;
    mutation.mutate(body, {
      onSuccess: () => onSaved(id ? "Sezóna byla uložená." : "Sezóna byla vytvořená."),
    });
  };
  return (
    <form id={formId} onSubmit={submit}>
      <DialogContent>
        <Typography component="h3" variant="h6" sx={{ mb: 2 }}>
          {id ? "Upravit sezónu" : "Nová sezóna"}
        </Typography>
        <TextField
          name="name"
          label="Název"
          required
          fullWidth
          defaultValue={detail.data?.name}
          disabled={saving}
          sx={{ mb: 2 }}
        />
        <TextField
          name="tagline"
          label="Podtitulek"
          fullWidth
          defaultValue={detail.data?.tagline}
          disabled={saving}
          sx={{ mb: 2 }}
        />
        <TextField
          name="ctaLabel"
          label="Text tlačítka (např. „Vánoční motivy“)"
          fullWidth
          defaultValue={detail.data?.ctaLabel}
          disabled={saving}
          sx={{ mb: 2 }}
        />
        <FormControlLabel
          sx={{ mb: 2, display: "block" }}
          control={
            <Checkbox
              checked={isActive}
              disabled={saving}
              onChange={(event) => setIsActive(event.target.checked)}
            />
          }
          label="Zobrazit na webu nyní (zruší aktivitu jiné aktuálně aktivní sezóny)"
        />
        <div className="season-color-field">
          <TextField
            type="color"
            label="Barva podkladu banneru"
            value={backgroundColor}
            disabled={saving}
            onChange={(event) => setBackgroundColor(event.target.value.toUpperCase())}
            sx={{ mb: 2 }}
          />
          <TextField
            label="Hex kód"
            value={backgroundColor}
            disabled={saving}
            onChange={(event) => setBackgroundColor(event.target.value.toUpperCase())}
            sx={{ mb: 2 }}
          />
        </div>
        <Autocomplete
          options={(motifs.data ?? []).filter((motif) => !selected.includes(motif.id))}
          getOptionLabel={(motif) => motif.name}
          getOptionKey={(motif) => motif.id}
          value={null}
          disabled={saving}
          loading={motifs.isLoading}
          loadingText="Načítám motivy…"
          noOptionsText="Žádný odpovídající motiv"
          onChange={(_, motif) => {
            if (motif) setSelected((current) => [...current, motif.id]);
          }}
          renderOption={(props, motif) => (
            <li {...props} key={motif.id} className="season-motif-option">
              <ProductArt
                src={motif.designImageUrl}
                name={motif.name}
                className="season-motif-thumb"
              />
              {motif.name}
              {!motif.isActive && " (neaktivní)"}
            </li>
          )}
          renderInput={(params) => (
            <TextField {...params} label="Přidat motiv do sezóny" placeholder="Hledat motiv…" />
          )}
        />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1, mb: 1 }}>
          Vybrané motivy se na banneru zobrazí v tomto pořadí - šipkami jej upravíte.
        </Typography>
        {selected.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            Zatím žádné motivy. Sezóna bude na webu bez galerie motivů.
          </Typography>
        )}
        <div className="season-motif-list">
          {selected.map((motifId, index) => {
            const motif = motifById.get(motifId);
            return (
              <div key={motifId} className="season-motif-row">
                <span className="season-motif-row-label">
                  <ProductArt
                    src={motif?.designImageUrl}
                    name={motif?.name}
                    className="season-motif-thumb"
                  />
                  {index + 1}. {motif?.name ?? "Motiv se nepodařilo načíst"}
                  {motif && !motif.isActive && " (neaktivní)"}
                </span>
                <div>
                  <IconButton
                    size="small"
                    aria-label={`Posunout nahoru: ${motif?.name ?? motifId}`}
                    disabled={saving || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUpwardIcon fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    aria-label={`Posunout dolů: ${motif?.name ?? motifId}`}
                    disabled={saving || index === selected.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDownwardIcon fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    aria-label={`Odebrat ze sezóny: ${motif?.name ?? motifId}`}
                    disabled={saving}
                    onClick={() => setSelected((current) => current.filter((v) => v !== motifId))}
                  >
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </div>
              </div>
            );
          })}
        </div>
        {error && (
          <Typography color="error" role="alert" sx={{ mt: 2 }}>
            {error}
          </Typography>
        )}
        {(create.isError || update.isError) && (
          <Typography color="error" role="alert" sx={{ mt: 2 }}>
            {catalogError((create.error ?? update.error)!)}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Zavřít
        </Button>
        <Button type="submit" variant="contained" disabled={busy}>
          {saving ? "Ukládání…" : "Uložit sezónu"}
        </Button>
      </DialogActions>
    </form>
  );
}

export function SeasonsPanel() {
  const client = useQueryClient();
  const seasons = useAdminSeasonsList();
  const busy = useIsMutating({ mutationKey: catalogMutationKey }) > 0;
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const [deleting, setDeleting] = useState<AdminSeasonList | null>(null);
  const [message, setMessage] = useState("");
  const remove = useCatalogMutation("seasons", (id: string) => adminSeasonsDestroy(id));
  const activate = useCatalogMutation("seasons", (id: string) =>
    adminSeasonsPartialUpdate(id, { isActive: true }),
  );
  const deactivate = useCatalogMutation("seasons", (id: string) =>
    adminSeasonsPartialUpdate(id, { isActive: false }),
  );
  return (
    <>
      <Paper className="admin-panel" variant="outlined">
        <AdminSectionHeader
          title="Sezóny"
          actions={
            <Button variant="contained" onClick={() => setEditor({})}>
              Nová sezóna
            </Button>
          }
        />
        <p className="admin-empty">
          Sezónní banner na homepage se zobrazuje ze specifických motivů, které sem vyberete - ne z
          celé kategorie, aby výběr nezasahoval do navigační struktury katalogu. Na webu je vždy
          nejvýš jedna aktivní sezóna.
        </p>
        <CatalogFeedback query={seasons} label="Sezóny" />
        {message && <p role="status">{message}</p>}
        {(activate.isError || deactivate.isError || remove.isError) && (
          <p role="alert">{catalogError((activate.error ?? deactivate.error ?? remove.error)!)}</p>
        )}
        {seasons.isSuccess && (
          <DataTable
            label="Sezóny"
            columns={[
              { label: "Název", minWidth: 140 },
              { label: "Podtitulek", minWidth: 160 },
              { label: "Motivů", width: 90, compact: true },
              { label: "Stav", width: 120, compact: true },
              { label: "Akce", align: "right", compact: true },
            ]}
            empty={!seasons.data.length ? "Zatím žádné sezóny." : undefined}
          >
            {seasons.data.map((season) => (
              <TableRow key={season.id}>
                <TableCell component="th" scope="row">
                  {season.name}
                </TableCell>
                <TableCell className="data-table-wrap">{season.tagline || "—"}</TableCell>
                <TableCell>{season.motifCount}</TableCell>
                <TableCell>{season.isActive ? "Aktivní na webu" : "Skrytá"}</TableCell>
                <TableCell align="right">
                  <div className="data-table-actions data-table-actions-nowrap">
                    <Button variant="text" onClick={() => setEditor({ id: season.id })}>
                      Upravit
                    </Button>
                    {season.isActive ? (
                      <Button
                        variant="text"
                        disabled={busy}
                        onClick={() => deactivate.mutate(season.id)}
                      >
                        Skrýt z webu
                      </Button>
                    ) : (
                      <Button
                        variant="text"
                        disabled={busy}
                        onClick={() => activate.mutate(season.id)}
                      >
                        Zobrazit na webu
                      </Button>
                    )}
                    <Button
                      variant="text"
                      color="error"
                      disabled={busy}
                      onClick={() => setDeleting(season)}
                    >
                      Smazat
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </DataTable>
        )}
      </Paper>
      <Dialog open={!!editor} onClose={() => setEditor(null)} maxWidth="sm" fullWidth>
        {editor && (
          <SeasonForm
            id={editor.id}
            busy={busy}
            onClose={() => setEditor(null)}
            onSaved={(text) => {
              setEditor(null);
              setMessage(text);
            }}
          />
        )}
      </Dialog>
      <Dialog open={!!deleting} onClose={() => setDeleting(null)}>
        <DialogTitle>Smazat sezónu „{deleting?.name}“?</DialogTitle>
        <DialogActions>
          <Button onClick={() => setDeleting(null)}>Zrušit</Button>
          <Button
            color="error"
            disabled={busy}
            onClick={() => {
              if (!deleting) return;
              const id = deleting.id;
              remove.mutate(id, {
                onSuccess: () => {
                  setDeleting(null);
                  setMessage("Sezóna byla smazaná.");
                  void client.invalidateQueries({ queryKey: ["/api/v1/catalog/season"] });
                },
              });
            }}
          >
            Smazat
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
