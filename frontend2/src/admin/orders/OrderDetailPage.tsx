import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import RefreshIcon from "@mui/icons-material/Refresh";
import LocationOnOutlined from "@mui/icons-material/LocationOnOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import { Button, Paper } from "@mui/material";
import {
  adminOrdersStatusCreate,
  getAdminAuthMeRetrieveQueryKey,
  getAdminOrdersRetrieveQueryKey,
  useAdminOrdersRetrieve,
} from "../../api/generated/api";
import type { AdminOrderDetail } from "../../api/generated/models";
import { ApiError } from "../../api/http";
import { withCsrf } from "../../auth/csrf";
import { CatalogFeedback } from "../../components/Products";
import { catalogError } from "../catalog/forms";
import { OrderCommunicationCard } from "./OrderCommunicationCard";
import { OrderCustomerCard } from "./OrderCustomerCard";
import { OrderEditor } from "./OrderEditor";
import { OrderInvoiceCard } from "./OrderInvoiceCard";
import { OrderPaymentCard } from "./OrderPaymentCard";
import { OrderPricing } from "./OrderPricing";
import { OrderShipping } from "./OrderShipping";
import { OrderStatusTimeline } from "./OrderStatusTimeline";
import { ShipmentBadge, StatusBadge } from "./OrderStatusBadge";
import {
  dateTime,
  deliveryTypes,
  orderStatuses,
  paymentMethods,
  paymentStatusLabels,
} from "./labels";

const needsSession = (error: unknown) =>
  error instanceof ApiError &&
  (error.status === 401 || (error.status === 403 && error.code === "AUTHENTICATION_REQUIRED"));

export function OrderDetailPage() {
  const { orderId = "" } = useParams();
  return <OrderDetail key={orderId} orderId={orderId} />;
}

function OrderDetail({ orderId }: { orderId: string }) {
  const location = useLocation();
  const client = useQueryClient();
  const active = useRef(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const detail = useAdminOrdersRetrieve(orderId, {
    query: { retry: false, staleTime: 0, refetchOnWindowFocus: false },
    request: { cache: "no-store" },
  });
  useEffect(() => {
    if (needsSession(detail.error))
      void client.invalidateQueries({ queryKey: getAdminAuthMeRetrieveQueryKey() });
  }, [client, detail.error]);
  const writing = useIsMutating({ mutationKey: ["admin-orders-write", orderId] }) > 0;
  const write = useMutation({
    mutationKey: ["admin-orders-write", orderId],
    mutationFn: (request: () => Promise<AdminOrderDetail>) => withCsrf(request),
    retry: false,
    gcTime: 0,
  });
  const save = (request: () => Promise<AdminOrderDetail>, success: string) => {
    if (active.current || writing || uncertain || detail.isFetching) return;
    active.current = true;
    setError("");
    setMessage("");
    void write
      .mutateAsync(request)
      .then(async (updated) => {
        if (!client.getQueryData(getAdminAuthMeRetrieveQueryKey())) return;
        await client.cancelQueries({
          queryKey: getAdminOrdersRetrieveQueryKey(orderId),
          exact: true,
        });
        client.setQueryData(getAdminOrdersRetrieveQueryKey(orderId), updated);
        setMessage(success);
        await client.invalidateQueries({
          predicate: (query) =>
            query.queryKey[0] === "/api/v1/admin/orders" ||
            query.queryKey[0] === "order-receipt" ||
            (typeof query.queryKey[0] === "string" &&
              query.queryKey[0].startsWith("/api/v1/admin/production/")),
        });
      })
      .catch((error: unknown) => {
        if (needsSession(error))
          void client.invalidateQueries({ queryKey: getAdminAuthMeRetrieveQueryKey() });
        const unknownResult = !(error instanceof ApiError) || error.status >= 500;
        setUncertain(unknownResult);
        setError(
          unknownResult
            ? `Výsledek změny není potvrzený. Akce už mohla proběhnout. Neopakujte ji naslepo; nejprve načtěte aktuální stav.${error instanceof ApiError && error.code === "CARRIER_API_ERROR" ? ` ${error.message}` : ""}`
            : catalogError(error),
        );
        if (!unknownResult) void detail.refetch();
      })
      .finally(() => {
        active.current = false;
        write.reset();
      });
  };
  if (!detail.isSuccess)
    return (
      <>
        <Button component={Link} to={`/admin/objednavky${location.search}`}>
          Zpět na objednávky
        </Button>
        <CatalogFeedback query={detail} label="Detail objednávky" />
      </>
    );
  const order = detail.data;
  const disabled = writing || uncertain || detail.isFetching;
  const confirmedLabel = order.confirmedAt ? " · potvrzená" : "";
  const statusTone: Record<string, string> = {
    NEW: "info",
    PAID: "success",
    PROCESSING: "info",
    SHIPPED: "info",
    DELIVERED: "success",
    CANCELLED: "danger",
    REFUNDED: "warning",
  };
  const cancelAllowed = order.allowedTransitions.includes("CANCELLED");
  const otherTransitions = order.allowedTransitions.filter((status) => status !== "CANCELLED");
  const transitionLabel = (status: string) =>
    status === "PAID" && order.paymentMethod === "CASH_ON_DELIVERY"
      ? "Předat do výroby (dobírka)"
      : (orderStatuses[status] ?? status);
  const changeStatus = (status: string) => {
    const label = transitionLabel(status);
    if (
      window.confirm(
        `Změnit stav objednávky na „${label}“?${status === "REFUNDED" ? " Tato akce pouze eviduje vrácení, neprovádí bankovní refundaci." : ""}`,
      )
    )
      save(() => adminOrdersStatusCreate(order.id, { status }), "Stav objednávky byl změněný.");
  };
  return (
    <div className="admin-detail order-detail">
      <Paper className="admin-panel order-head" variant="outlined">
        <div className="order-detail-header">
          <div>
            <div className="order-detail-title">
              <h1>Objednávka {order.orderNumber}</h1>
              <span className="orders-status" data-tone={statusTone[order.status ?? ""]}>
                {(orderStatuses[order.status ?? ""] ?? order.status) + confirmedLabel}
              </span>
              <StatusBadge
                value={order.paymentStatus ?? ""}
                labels={paymentStatusLabels(order.paymentMethod)}
              />
              <span
                className="orders-status"
                data-tone={order.deliveryType === "PICKUP_POINT" ? "info" : undefined}
              >
                {deliveryTypes[order.deliveryType ?? ""] ?? "Doručení neurčeno"}
              </span>
              <ShipmentBadge order={order} showLabel />
            </div>
            {order.isLocked && (
              <p role="status">
                Objednávka je uzamčená. Ceny, množství, adresy a dopravu nelze měnit; sledovací
                číslo lze opravit.
              </p>
            )}
          </div>
          <div className="order-detail-header-actions">
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              disabled={writing || detail.isFetching}
              onClick={() => {
                if (!window.confirm("Načíst aktuální stav? Neuložené úpravy mohou být ztraceny."))
                  return;
                void detail.refetch().then((result) => {
                  if (result.isSuccess) {
                    setUncertain(false);
                    setError("");
                    setMessage("Aktuální stav byl načtený.");
                  }
                });
              }}
            >
              Načíst aktuální stav
            </Button>
            <Button
              variant="outlined"
              startIcon={<DescriptionOutlined />}
              component={Link}
              to={`/admin/objednavky/${order.id}/tisk`}
            >
              Výrobní list
            </Button>
          </div>
        </div>
        {order.deliveryType === "PICKUP_POINT" && (
          <div className="order-pickup-destination">
            <LocationOnOutlined aria-hidden="true" />
            <div>
              <span>Výdejní místo{order.carrier?.name && ` · ${order.carrier.name}`}</span>
              <strong>{order.pickupPointName || "Název místa není uveden"}</strong>
            </div>
            {order.pickupPointId && <span>ID místa: {order.pickupPointId}</span>}
          </div>
        )}
        <OrderStatusTimeline status={order.status} confirmedAt={order.confirmedAt} />
        {!!(otherTransitions.length || cancelAllowed) && (
          <div className="order-status-actions">
            <span>Změnit stav:</span>
            <div className="order-status-buttons">
              {otherTransitions.map((status, index) => (
                <Button
                  key={status}
                  variant={index === 0 ? "contained" : "outlined"}
                  disabled={disabled}
                  onClick={() => changeStatus(status)}
                >
                  {transitionLabel(status)}
                </Button>
              ))}
            </div>
            <small>Zrušení a odeslání mohou odeslat e-mail zákazníkovi.</small>
            {cancelAllowed && (
              <Button
                variant="outlined"
                color="error"
                className="order-cancel-button"
                disabled={disabled}
                onClick={() => changeStatus("CANCELLED")}
              >
                Zrušit objednávku
              </Button>
            )}
          </div>
        )}
      </Paper>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="order-detail-grid">
        <div className="order-detail-main">
          <OrderPricing order={order} disabled={disabled} save={save} />
          <details className="order-data">
            <summary>
              <strong>Údaje objednávky</strong>
              <span>
                {order.customer.firstName} {order.customer.lastName} ·{" "}
                {deliveryTypes[order.deliveryType ?? ""]} ·{" "}
                {paymentMethods[order.paymentMethod ?? ""]}
              </span>
            </summary>
            <p className="data-table-secondary">
              Vytvořeno {dateTime(order.createdAt)}
              {order.confirmedAt && <> · Potvrzeno {dateTime(order.confirmedAt)}</>}
              {" · "}
              {paymentMethods[order.paymentMethod ?? ""] ?? "Platba neurčena"}
              {" · "}
              {deliveryTypes[order.deliveryType ?? ""] ?? "Doručení neurčeno"}
            </p>
            <OrderCustomerCard customer={order.customer} />
            <OrderEditor
              key={`${order.id}-${order.updatedAt}`}
              order={order}
              disabled={disabled}
              save={save}
            />
          </details>
        </div>
        <div className="order-detail-side">
          <OrderPaymentCard order={order} disabled={disabled} save={save} />
          <OrderInvoiceCard order={order} disabled={disabled} save={save} />
          <OrderShipping order={order} disabled={disabled} save={save} />
          <OrderCommunicationCard order={order} disabled={disabled} save={save} />
        </div>
      </div>
    </div>
  );
}
