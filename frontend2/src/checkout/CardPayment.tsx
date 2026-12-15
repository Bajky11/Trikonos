import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button } from "@mui/material";
import {
  ordersAccessCardPaymentCreate,
  ordersAccessCardPaymentDemoCreate,
  ordersAccessCardPaymentRetrieve,
} from "../api/generated/api";
import { withCsrf } from "../auth/csrf";

const requestOptions = { cache: "no-store", referrerPolicy: "no-referrer" } as const;

export function CardPayment({ token }: { token: string }) {
  const client = useQueryClient();
  const key = ["comgate-card-payment", token];
  const encodedToken = encodeURIComponent(token);
  const payment = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      ordersAccessCardPaymentRetrieve(encodedToken, { ...requestOptions, signal }),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const start = useMutation({
    mutationFn: () => withCsrf(() => ordersAccessCardPaymentCreate(encodedToken, requestOptions)),
    retry: false,
    onSuccess: (result) => {
      client.setQueryData(key, result);
      if (result.redirectUrl) window.location.assign(result.redirectUrl);
    },
    onError: () => void payment.refetch(),
  });
  const simulate = useMutation({
    mutationFn: (result: "PAID" | "CANCELLED") =>
      withCsrf(() => ordersAccessCardPaymentDemoCreate(encodedToken, { result }, requestOptions)),
    retry: false,
    onSuccess: (result) => {
      client.setQueryData(key, result);
    },
    onError: () => void payment.refetch(),
  });
  const live = payment.data?.live;
  const demo = payment.data?.demo;
  const state = payment.data?.state;
  const redirect = payment.data?.redirectUrl;

  return (
    <section aria-label={live ? "Platba Comgate" : "Testovací platba Comgate"}>
      {payment.data && !live && (
        <Alert severity="info">Testovací platba. Skutečná částka se nestrhne.</Alert>
      )}
      {state === "NOT_STARTED" && !payment.isError && (
        <Button
          variant="contained"
          disabled={start.isPending || payment.isFetching}
          onClick={() => start.mutate()}
        >
          {demo
            ? "Spustit simulaci platby"
            : start.isPending
              ? "Připojujeme se k Comgate…"
              : live
                ? "Zaplatit kartou přes Comgate"
                : "Přejít na testovací platbu Comgate"}
        </Button>
      )}
      {demo && state === "PENDING" && (
        <div>
          <p>Jak má testovací platba dopadnout?</p>
          <Button
            variant="contained"
            disabled={simulate.isPending || payment.isFetching}
            onClick={() => simulate.mutate("PAID")}
          >
            Simulovat úspěšnou platbu
          </Button>
          <Button
            disabled={simulate.isPending || payment.isFetching}
            onClick={() => simulate.mutate("CANCELLED")}
          >
            Zrušit testovací platbu
          </Button>
        </div>
      )}
      {!demo && state === "PENDING" && <p>Comgate zatím nepotvrdila výsledek platby.</p>}
      {state === "PENDING" && redirect && !payment.isError && (
        <Button href={redirect} rel="noreferrer">
          Pokračovat na existující platbu
        </Button>
      )}
      {state === "PAID" && (
        <Alert severity="success">
          {live
            ? "Comgate potvrdila úhradu."
            : "Testovací platba se zdařila. Objednávka nebyla skutečně uhrazena."}
        </Alert>
      )}
      {state === "CANCELLED" && (
        <Alert severity="warning">
          {live
            ? "Platba nebyla dokončena. Kontaktujte nás s číslem objednávky."
            : "Testovací platba nebyla dokončena."}
        </Alert>
      )}
      {state === "UNKNOWN" && (
        <Alert severity="warning">
          Založení platby zatím není potvrzené. Objednávku neposílejte znovu; pokud se stav nezmění,
          kontaktujte obchod.
        </Alert>
      )}
      {(payment.isError || start.isError || simulate.isError) && (
        <Alert severity="warning">
          Platbu se nepodařilo ověřit. Objednávka už byla přijata, neposílejte ji znovu.
        </Alert>
      )}
      {payment.isFetching && <p role="status">Ověřujeme stav platby…</p>}
      {(payment.isError || (!demo && state === "PENDING") || state === "UNKNOWN") && (
        <Button
          disabled={payment.isFetching || start.isPending}
          onClick={() => void payment.refetch()}
        >
          Ověřit stav platby
        </Button>
      )}
    </section>
  );
}
