import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
} from "@mui/material";
import MailOutlined from "@mui/icons-material/MailOutlined";
import { adminOrdersMessageCreate } from "../../api/generated/api";
import type { AdminOrderDetail } from "../../api/generated/models";
import { ApiError } from "../../api/http";
import { withCsrf } from "../../auth/csrf";

export function OrderMessage({ order, disabled }: { order: AdminOrderDetail; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const defaultSubject = `Objednávka ${order.orderNumber}`;
  const [subject, setSubject] = useState(defaultSubject);
  const [message, setMessage] = useState("");
  const email = order.customer.email;
  const send = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: () =>
      withCsrf(() =>
        adminOrdersMessageCreate(order.id, {
          expectedEmail: email,
          subject: subject.trim(),
          message: message.trim(),
        }),
      ),
    onSuccess: () => {
      setOpen(false);
      setMessage("");
      setSubject(defaultSubject);
    },
  });
  const busy = send.isPending;
  return (
    <>
      <Button
        fullWidth
        variant="outlined"
        startIcon={<MailOutlined />}
        disabled={disabled || !email || busy}
        onClick={() => {
          send.reset();
          setOpen(true);
        }}
      >
        Napsat zákazníkovi
      </Button>
      {send.isSuccess && (
        <Alert severity="success" role="status">
          E-mail pro {email} byl předán k odeslání.
        </Alert>
      )}
      <Dialog
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        fullWidth
        maxWidth="sm"
        aria-labelledby="order-message-title"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && !disabled && subject.trim() && message.trim()) send.mutate();
          }}
        >
          <DialogTitle id="order-message-title">Napsat zákazníkovi</DialogTitle>
          <DialogContent sx={{ display: "grid", gap: 2 }}>
            <div>
              Komu <strong>{email}</strong>
            </div>
            <TextField
              label="Předmět"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              required
              disabled={busy}
              slotProps={{ htmlInput: { maxLength: 180 } }}
            />
            <TextField
              label="Zpráva"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              multiline
              minRows={6}
              autoFocus
              required
              disabled={busy}
              slotProps={{ htmlInput: { maxLength: 10000 } }}
              helperText={`Číslo objednávky ${order.orderNumber} se přidá automaticky. Stav objednávky se nezmění.`}
            />
            {send.isError && (
              <Alert severity="error">
                {send.error instanceof ApiError && send.error.status === 400
                  ? "Zkontrolujte předmět, text a aktuální e-mail zákazníka."
                  : "Odeslání se nepodařilo potvrdit. Před opakováním zkontrolujte odeslanou poštu."}
              </Alert>
            )}
          </DialogContent>
          <DialogActions>
            <Button disabled={busy} onClick={() => setOpen(false)}>
              Zavřít
            </Button>
            <Button
              variant="contained"
              type="submit"
              disabled={busy || disabled || !subject.trim() || !message.trim()}
            >
              {busy ? "Odesílám…" : "Odeslat zprávu"}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}
