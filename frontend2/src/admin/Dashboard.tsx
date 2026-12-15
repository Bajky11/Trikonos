import { DataTable } from "../components/DataTable";
import dayjs from "dayjs";
import Add from "@mui/icons-material/Add";
import Print from "@mui/icons-material/PrintOutlined";
import Receipt from "@mui/icons-material/ReceiptLongOutlined";
import Invoice from "@mui/icons-material/DescriptionOutlined";
import Shirt from "@mui/icons-material/CheckroomOutlined";
import Chevron from "@mui/icons-material/ChevronRight";
import "./Dashboard.css";
import { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Button, TableCell, TableRow, Tooltip } from "@mui/material";
import { AdminDateFilter } from "./AdminDateFilter";
import {
  useAdminDashboardRetrieve,
  useAdminStatsRevenueList,
  useAdminStatsTopMotifsList,
} from "../api/generated/api";
import {
  type AdminRevenuePeriod,
  AdminStatsRevenueListInterval,
  AdminStatsTopMotifsListMetric,
} from "../api/generated/models";
import { CatalogFeedback } from "../components/Products";
import { money } from "../data/catalog";
import { orderStatuses } from "./orders/labels";

const options = { query: { retry: false }, request: { cache: "no-store" as const } };

export function Dashboard() {
  const { name } = useOutletContext<{ name: string }>();
  const dashboard = useAdminDashboardRetrieve(options);
  const first = name?.trim().split(/\s|(?=[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ])/)[0];
  const today = dayjs(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Prague" }));
  const [range, setRange] = useState("30 dní");
  const [createdFrom, setFrom] = useState("");
  const [createdTo, setTo] = useState("");
  const [interval, setInterval] = useState<AdminStatsRevenueListInterval>("DAY");
  const [metric, setMetric] = useState<AdminStatsTopMotifsListMetric>("QUANTITY");
  const dates = { createdFrom: createdFrom || undefined, createdTo: createdTo || undefined };
  const valid = !createdFrom || !createdTo || createdFrom <= createdTo;
  const statsOptions = { ...options, query: { ...options.query, enabled: valid } };
  const revenue = useAdminStatsRevenueList({ ...dates, interval }, statsOptions);
  const motifs = useAdminStatsTopMotifsList({ ...dates, metric }, statsOptions);
  const data = dashboard.data;
  const start = createdFrom ? dayjs(createdFrom) : today.subtract(29, "day");
  const end = createdTo ? dayjs(createdTo) : today;
  const total = revenue.data?.reduce((sum, r) => sum + r.revenue, 0) ?? 0;
  const count = revenue.data?.reduce((sum, r) => sum + r.ordersCount, 0) ?? 0;
  const cards = data && [
    ["Objednávky dnes", data.ordersToday, `Včera: ${data.ordersYesterday}`],
    [
      "Hodnota objednávek dnes",
      money(data.revenueToday / 100),
      `Včera: ${money(data.revenueYesterday / 100)}`,
    ],
    [
      range === "30 dní" ? "Hodnota za 30 dní" : "Hodnota za období",
      valid && revenue.data ? money(total / 100) : "—",
      count && valid
        ? `Objednávky: ${count} · průměr ${money(Math.round(total / count) / 100)}`
        : "",
    ],
    ["Noví klienti", data.newCustomers7d, "Za posledních 7 dní"],
  ];
  const statuses = new Map<string, number>();
  data?.recentOrders.forEach(({ status }) => statuses.set(status, (statuses.get(status) ?? 0) + 1));
  const tasks =
    data &&
    ([
      [Receipt, "objednavky", data.ordersToProcess, "k vyřízení", "Dosud neodeslané objednávky"],
      [
        Invoice,
        "objednavky?paymentStatus=PENDING",
        data.unpaidInvoices,
        "čekající na platbu",
        "Bez dobírek, storen a refundací",
      ],
      [Shirt, "vyroba", statuses.get("PROCESSING") ?? 0, "ve výrobě", "Z posledních objednávek"],
    ] as const);
  const motifValue = (row: { quantity: number; revenue: number }) =>
    metric === "QUANTITY" ? row.quantity : row.revenue;
  const maxMotif = Math.max(1, ...(motifs.data?.map(motifValue) ?? []));
  return (
    <div className="dashboard">
      <header className="dash-row">
        <div>
          <time>{today.locale("cs").format("dddd D. M. YYYY")}</time>
          <h1>Dobrý den{first ? `, ${first}` : ""}</h1>
        </div>
        <div className="dash-controls">
          <Button component={Link} to="/admin/vyroba" variant="outlined" startIcon={<Print />}>
            Tisk výroby
          </Button>
          <Button
            component={Link}
            to="/admin/objednavky/nova"
            variant="contained"
            startIcon={<Add />}
          >
            Nová objednávka
          </Button>
        </div>
      </header>
      <CatalogFeedback query={dashboard} label="Přehled" />
      {tasks && (
        <section>
          <h2 className="dash-label">Čeká na vás</h2>
          <div className="dash-tasks">
            {tasks.map(([Icon, url, value, label, hint]) => (
              <Link key={url} className="dash-card" to={`/admin/${url}`}>
                <i>
                  <Icon />
                </i>
                <div>
                  <b>{value}</b>{" "}
                  {value === 1
                    ? "objednávka"
                    : value >= 2 && value <= 4
                      ? "objednávky"
                      : "objednávek"}{" "}
                  {label}
                  <small>{hint}</small>
                </div>
                <Chevron />
              </Link>
            ))}
          </div>
        </section>
      )}
      {cards && (
        <section className="dash-stats" aria-label="Souhrn obchodu">
          {cards.map(([label, value, hint]) => (
            <article className="dash-card" key={label}>
              <small>{label}</small>
              <strong>{value}</strong>
              <small>{hint}</small>
            </article>
          ))}
        </section>
      )}
      <section className="dash-card dash-chart">
        <div className="dash-row">
          <div>
            <h2>Hodnota objednávek v čase</h2>
            <small>
              {start.format("D. M. YYYY")} – {end.format("D. M. YYYY")} ·{" "}
              {intervals[interval].toLowerCase()} · český čas
            </small>
          </div>
          <div className="dash-controls">
            <div className="dash-period">
              {["7 dní", "30 dní", "Tento rok", "Vlastní…"].map((label) => (
                <button
                  key={label}
                  aria-pressed={range === label}
                  onClick={() => {
                    setRange(label);
                    if (label === "Vlastní…") return;
                    setFrom(
                      label === "7 dní"
                        ? today.subtract(6, "day").format(iso)
                        : label === "Tento rok"
                          ? today.startOf("year").format(iso)
                          : "",
                    );
                    setTo("");
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <select
              aria-label="Seskupit podle"
              value={interval}
              onChange={(e) => setInterval(e.target.value as AdminStatsRevenueListInterval)}
            >
              {Object.entries(intervals).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {range === "Vlastní…" && (
          <div className="dash-controls dash-custom">
            <AdminDateFilter label="Statistiky od" value={createdFrom} onChange={setFrom} />
            <AdminDateFilter label="Statistiky do" value={createdTo} onChange={setTo} />
          </div>
        )}
        {!valid ? (
          <p role="alert">Počáteční datum musí být nejpozději v koncový den.</p>
        ) : (
          <>
            <CatalogFeedback query={revenue} label="Hodnota objednávek" />
            {revenue.data &&
              (revenue.data.length ? (
                <Chart rows={revenue.data} start={start} end={end} interval={interval} />
              ) : (
                <p>Ve zvoleném období nejsou žádné výsledky.</p>
              ))}
          </>
        )}
        <small>Částky nezahrnují storna a refundace a nepředstavují přijaté platby.</small>
      </section>
      <div className="dash-bottom">
        {data && (
          <section className="dash-card dash-orders">
            <div className="dash-row">
              <h2>Poslední objednávky</h2>
              <Link to="/admin/objednavky">Všechny objednávky →</Link>
            </div>
            <DataTable
              label="Poslední objednávky"
              columns={[
                { label: "Číslo", compact: true },
                { label: "Zákazník", minWidth: 128 },
                { label: "Datum", compact: true },
                { label: "Částka", align: "right", compact: true },
                { label: "Stav", compact: true },
              ]}
              empty={!data.recentOrders.length ? "Zatím žádné objednávky." : undefined}
            >
              {data.recentOrders.map((order) => (
                <TableRow key={order.id}>
                  <TableCell component="th" scope="row" className="data-table-nowrap">
                    <Link to={`/admin/objednavky/${order.id}`}>{order.orderNumber}</Link>
                  </TableCell>
                  <TableCell className="data-table-wrap">{order.customerName || "—"}</TableCell>
                  <TableCell className="data-table-nowrap">
                    {dateTime.format(new Date(order.createdAt))}
                  </TableCell>
                  <TableCell align="right" className="data-table-nowrap">
                    {order.total === null ? "K nacenění" : money(order.total / 100)}
                  </TableCell>
                  <TableCell>
                    <Status value={order.status} />
                  </TableCell>
                </TableRow>
              ))}
            </DataTable>{" "}
          </section>
        )}
        <aside>
          {!!statuses.size && (
            <section className="dash-card">
              <h3>Stav posledních objednávek</h3>
              <div className="dash-stack">
                {Array.from(statuses, ([status, n]) => (
                  <i key={status} data-status={status} style={{ flex: n }} />
                ))}
              </div>
              {Array.from(statuses, ([status, n]) => (
                <div className="dash-row" key={status}>
                  <Status value={status} />
                  <b>{n}</b>
                </div>
              ))}
            </section>
          )}
          <section className="dash-card">
            <div className="dash-row">
              <h3>Nejprodávanější motivy</h3>
              <select
                aria-label="Řadit motivy podle"
                value={metric}
                onChange={(e) => setMetric(e.target.value as AdminStatsTopMotifsListMetric)}
              >
                <option value="QUANTITY">Počet kusů</option>
                <option value="REVENUE">Hodnota položek</option>
              </select>
            </div>
            {valid && (
              <>
                <CatalogFeedback query={motifs} label="Motivy" />
                {motifs.data?.map((row, i) => (
                  <div className="dash-motif" key={row.motifId}>
                    <b>{i + 1}.</b>
                    <i>
                      <Shirt />
                    </i>
                    <div>
                      <div className="dash-row">
                        <b>{row.motifName}</b>
                        {money(row.revenue / 100)}
                      </div>
                      <div className="dash-row">
                        <progress value={motifValue(row)} max={maxMotif} />
                        <small>{row.quantity} ks</small>
                      </div>
                    </div>
                  </div>
                ))}
                {motifs.data?.length === 0 && <p>Ve zvoleném období nejsou žádné výsledky.</p>}
              </>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

const iso = "YYYY-MM-DD";
const intervals = { DAY: "Po dnech", WEEK: "Po týdnech", MONTH: "Po měsících" };
const dateTime = new Intl.DateTimeFormat("cs-CZ", {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
function Status({ value }: { value: string }) {
  return (
    <span className="dash-status" data-status={value}>
      {orderStatuses[value] ?? value}
    </span>
  );
}
function Chart({
  rows,
  start,
  end,
  interval,
}: {
  rows: AdminRevenuePeriod[];
  start: dayjs.Dayjs;
  end: dayjs.Dayjs;
  interval: AdminStatsRevenueListInterval;
}) {
  const unit = interval === "DAY" ? "day" : interval === "WEEK" ? "week" : "month";
  const first = start.locale("cs").startOf(unit);
  const length = end.diff(first, unit) + 1;
  const values = new Map(rows.map((row) => [row.period, row]));
  const peak = Math.max(1, ...rows.map((row) => row.revenue));
  const periods =
    length > 730
      ? rows.map((row) => row.period)
      : Array.from({ length }, (_, i) => first.add(i, unit).format(iso));
  const step = Math.ceil(periods.length / 6);
  return (
    <div className="dash-plot">
      {periods.map((period, i) => {
        const row = values.get(period);
        const title = `${dayjs(period).format("D. M. YYYY")} · ${money((row?.revenue ?? 0) / 100)} · Objednávky: ${row?.ordersCount ?? 0}`;
        return (
          <Tooltip title={title} key={period}>
            <div tabIndex={row ? 0 : undefined} aria-label={title}>
              <div style={{ height: `${((row?.revenue ?? 0) / peak) * 100}%` }}>
                {row && periods.length <= 31 && (
                  <b>{(row.revenue / 100).toLocaleString("cs-CZ")}</b>
                )}
              </div>
              <span>
                {(i === periods.length - 1 || (i % step === 0 && periods.length - i > step / 2)) &&
                  dayjs(period).format("D. M.")}
              </span>
            </div>
          </Tooltip>
        );
      })}
    </div>
  );
}
