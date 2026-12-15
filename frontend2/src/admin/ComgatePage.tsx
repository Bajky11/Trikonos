import { useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
} from "@mui/material";
import { useQueryClient } from "@tanstack/react-query";
import {
  adminComgateConfigUpdate,
  getAdminComgateConfigRetrieveQueryKey,
  getConfigRetrieveQueryKey,
  useAdminComgateConfigRetrieve,
} from "../api/generated/api";
import type { ComgateSettings, ModeEnum } from "../api/generated/models";
import { withCsrf } from "../auth/csrf";
import { CatalogFeedback } from "../components/Products";
import { AdminSectionHeader } from "./AdminSectionHeader";

function SettingsForm({ config }: { config: ComgateSettings }) {
  const client = useQueryClient();
  const [mode, setMode] = useState(config.mode);
  const [merchant, setMerchant] = useState(config.merchant);
  const [status, setStatus] = useState<"saving" | "saved" | "error" | "idle">("idle");
  const savedSecret = config.secretSet && merchant === config.merchant;
  const live = mode === "LIVE";
  const needsCredentials = live || mode === "TEST";
  const busy = status === "saving";
  return (
    <Stack
      component="form"
      spacing={3}
      sx={{ maxWidth: 620 }}
      onChange={() => setStatus("idle")}
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const secret = form.querySelector<HTMLInputElement>('input[name="secret"]')!;
        const data = { mode, merchant, secret: secret.value };
        setStatus("saving");
        try {
          const updated = await withCsrf(() => adminComgateConfigUpdate(data));
          secret.value = "";
          client.setQueryData(getAdminComgateConfigRetrieveQueryKey(), updated);
          await client.invalidateQueries({ queryKey: getConfigRetrieveQueryKey() });
          setStatus("saved");
        } catch {
          setStatus("error");
        }
      }}
    >
      <TextField
        select
        label="Platba kartou v košíku"
        value={mode}
        disabled={busy}
        onChange={(event) => {
          setMode(event.target.value as ModeEnum);
          setStatus("idle");
        }}
      >
        <MenuItem value="OFF">Vypnuto</MenuItem>
        {config.demoAvailable && <MenuItem value="DEMO">Místní simulace bez přístupů</MenuItem>}
        <MenuItem value="TEST">Testovací brána Comgate</MenuItem>
        <MenuItem value="LIVE">Ostrá brána Comgate</MenuItem>
      </TextField>
      {live && (
        <Alert severity="warning">
          Zákazníci budou za katalogové zboží platit skutečnými penězi. Ověřte, že Comgate schválila
          ostrý provoz a předává výsledky na /api/v1/payments/comgate/push.
          {config.mode !== "LIVE" && (
            <FormControlLabel
              control={<Checkbox required disabled={busy} />}
              label="Chci zapnout skutečné platby kartou"
            />
          )}
        </Alert>
      )}
      {!live && mode !== "OFF" && (
        <Alert severity="info">
          {mode === "DEMO"
            ? "Výsledek platby zvolíte po objednání. Simulace nekomunikuje s Comgate. Přístupy můžete nechat prázdné."
            : "Karta se zobrazí u katalogových motivů. Propojení ověříte testovací objednávkou."}{" "}
          Peníze se nestrhnou. Objednávka se uloží a může se odeslat e-mail.
        </Alert>
      )}
      <TextField
        label="ID obchodu (Merchant ID)"
        value={merchant}
        disabled={busy}
        required={needsCredentials}
        onChange={(event) => setMerchant(event.target.value)}
        slotProps={{ htmlInput: { pattern: "[0-9]+", maxLength: 64, inputMode: "numeric" } }}
      />
      <TextField
        label="Heslo pro komunikaci na pozadí"
        name="secret"
        type="password"
        autoComplete="new-password"
        disabled={busy}
        required={needsCredentials && !savedSecret}
        slotProps={{ htmlInput: { maxLength: 512 } }}
        helperText={
          savedSecret
            ? "Heslo je uložené. Prázdné pole ponechá stávající heslo."
            : "Použijte heslo z nastavení propojení obchodu v Comgate."
        }
      />
      {status === "saved" && <Alert severity="success">Nastavení je uložené.</Alert>}
      {status === "error" && (
        <Alert severity="error">
          Nastavení se nepodařilo uložit. Zkontrolujte ID obchodu a heslo.
        </Alert>
      )}
      <Button type="submit" variant="contained" disabled={busy} sx={{ alignSelf: "flex-start" }}>
        {busy ? "Ukládám…" : "Uložit nastavení"}
      </Button>
    </Stack>
  );
}

export function ComgatePage() {
  const settings = useAdminComgateConfigRetrieve({
    query: { retry: false, refetchOnWindowFocus: false },
    request: { cache: "no-store" },
  });
  return (
    <Paper className="admin-panel admin-section" variant="outlined">
      <AdminSectionHeader title="Nastavení platební brány Comgate" />
      <div className="admin-panel-body">
        <CatalogFeedback query={settings} label="Nastavení Comgate" />
        {settings.data && <SettingsForm config={settings.data} />}
      </div>
    </Paper>
  );
}
