import SellOutlined from "@mui/icons-material/SellOutlined";
import { PricingPage } from "../admin/PricingPage";
import CreditCardOutlined from "@mui/icons-material/CreditCardOutlined";
import { ComgatePage } from "../admin/ComgatePage";
import { useState } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  useLocation,
  useOutletContext,
  useParams,
} from "react-router-dom";
import { Alert, Avatar, Button, Dialog, IconButton, Paper, ThemeProvider } from "@mui/material";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { csCZ } from "@mui/x-date-pickers/locales";
import "dayjs/locale/cs";
import HomeOutlined from "@mui/icons-material/HomeOutlined";
import TurnedInNotOutlined from "@mui/icons-material/TurnedInNotOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import CheckroomOutlined from "@mui/icons-material/CheckroomOutlined";
import LocalShippingOutlined from "@mui/icons-material/LocalShippingOutlined";
import ArticleOutlined from "@mui/icons-material/ArticleOutlined";
import LockOutlined from "@mui/icons-material/LockOutlined";
import FilterListOutlined from "@mui/icons-material/FilterListOutlined";
import MoreHorizOutlined from "@mui/icons-material/MoreHorizOutlined";
import CloseIcon from "@mui/icons-material/Close";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { adminTheme } from "../theme";
import { useTitle } from "../useTitle";
import { useLogout } from "../auth/session";
import type { Me } from "../api/generated/models";
import { ProductsPanel } from "../admin/catalog/ProductsPanel";
import { GarmentOfferPanel } from "../admin/catalog/GarmentOfferPanel";
import { SeasonsPanel } from "../admin/catalog/SeasonsPanel";
import { DictionariesPanel } from "../admin/lookups/DictionariesPanel";
import { InvoicesPanel } from "../admin/orders/InvoicesPanel";
import { OrdersPanel } from "../admin/orders/OrdersPanel";
import { ProductionPanel } from "../admin/production/ProductionPanel";
import { CustomersPanel } from "../admin/customers/CustomersPanel";
import { UsersPanel } from "../admin/accounts/UsersPanel";
import { GlobalSearch } from "../admin/GlobalSearch";
import { Dashboard } from "../admin/Dashboard";
import { PacketaPage } from "../admin/shipping/PacketaPage";
import { AdminSectionHeader } from "../admin/AdminSectionHeader";

const sections = [
  ["prehled", "Přehled", HomeOutlined],
  ["objednavky", "Objednávky", TurnedInNotOutlined],
  ["faktury", "Faktury", DescriptionOutlined],
  ["vyroba", "Výroba", CheckroomOutlined],
  ["ceny", "Ceny a slevy", SellOutlined],
  ["comgate", "Comgate", CreditCardOutlined],
  ["svoz", "Zásilkovna", LocalShippingOutlined],
  ["produkty", "Motivy", ArticleOutlined],
  ["obleceni", "Oblečení", CheckroomOutlined],
  ["sezony", "Sezóny", HomeOutlined],
  ["klienti", "Klienti", TurnedInNotOutlined],
  ["uzivatele", "Účty", LockOutlined],
  ["ciselniky", "Číselníky", FilterListOutlined],
] as const;
// The bottom tab bar on mobile only has room for a handful of shortcuts;
// everything else (same full list as the desktop sidebar) lives behind "Více".
const tabBarSections = ["prehled", "objednavky", "vyroba", "faktury"];
export function AdminLayout() {
  const user = useOutletContext<Me>();
  const [appBarActions, setAppBarActions] = useState<HTMLDivElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const logout = useLogout();
  const { section: routeSection, orderId, customerId } = useParams();
  const location = useLocation();
  const manual = location.pathname === "/admin/objednavky/nova";
  const section =
    routeSection ?? (orderId || manual ? "objednavky" : customerId ? "klienti" : "prehled");
  const title = sections.find(([id]) => id === section)?.[1] || "Stránka nenalezena";
  const overview = section === "prehled";
  useTitle(`${title} — admin`);
  return (
    <ThemeProvider theme={adminTheme}>
      <LocalizationProvider
        dateAdapter={AdapterDayjs}
        adapterLocale="cs"
        localeText={csCZ.components.MuiLocalizationProvider.defaultProps.localeText}
      >
        <div className={overview ? "admin-app dashboard-page" : "admin-app"}>
          <aside className="admin-sidebar">
            <Link className="admin-brand" to="/admin">
              Trikonoš <span>admin</span>
            </Link>
            <nav aria-label="Administrace">
              {sections.map(([id, label]) => (
                <NavLink
                  key={id}
                  to={id === "prehled" ? "/admin" : `/admin/${id}`}
                  end={id === "prehled"}
                >
                  {label}
                </NavLink>
              ))}
            </nav>
            <Link className="admin-back" to="/">
              ← Zpět na web
            </Link>
          </aside>
          <nav className="admin-tab-bar" aria-label="Administrace">
            {tabBarSections.map((id) => {
              const [, label, Icon] = sections.find(([sectionId]) => sectionId === id)!;
              return (
                <NavLink
                  key={id}
                  to={id === "prehled" ? "/admin" : `/admin/${id}`}
                  end={id === "prehled"}
                >
                  <Icon fontSize="small" aria-hidden="true" />
                  {label}
                </NavLink>
              );
            })}
            <button
              type="button"
              className={section && !tabBarSections.includes(section) ? "active" : ""}
              onClick={() => setMoreOpen(true)}
            >
              <MoreHorizOutlined fontSize="small" aria-hidden="true" />
              Více
            </button>
          </nav>
          <Dialog
            open={moreOpen}
            onClose={() => setMoreOpen(false)}
            fullScreen
            className="admin-more-dialog"
          >
            <div className="admin-more-header">
              <Link className="admin-brand" to="/admin" onClick={() => setMoreOpen(false)}>
                Trikonoš <span>admin</span>
              </Link>
              <IconButton aria-label="Zavřít menu" onClick={() => setMoreOpen(false)}>
                <CloseIcon />
              </IconButton>
            </div>
            <div className="admin-more-account">
              <Avatar className="admin-avatar" variant="square" aria-hidden="true">
                {(user.name || user.email).slice(0, 2).toLocaleUpperCase("cs")}
              </Avatar>
              <div>
                <strong>{user.name || user.email}</strong>
                <span>{user.email}</span>
              </div>
              <Link to="/admin/uzivatele" onClick={() => setMoreOpen(false)}>
                Účet
              </Link>
            </div>
            <nav className="admin-more-links" aria-label="Administrace">
              {sections.map(([id, label, Icon]) => (
                <NavLink
                  key={id}
                  to={id === "prehled" ? "/admin" : `/admin/${id}`}
                  end={id === "prehled"}
                  onClick={() => setMoreOpen(false)}
                >
                  <span className="admin-more-link-icon">
                    <Icon fontSize="small" aria-hidden="true" />
                  </span>
                  {label}
                  <ChevronRightIcon aria-hidden="true" />
                </NavLink>
              ))}
            </nav>
            <div className="admin-more-actions">
              <Button component={Link} to="/" onClick={() => setMoreOpen(false)}>
                ← Zpět na web
              </Button>
              <Button
                variant="outlined"
                disabled={logout.isPending}
                onClick={() => {
                  setMoreOpen(false);
                  logout.mutate();
                }}
              >
                Odhlásit se
              </Button>
            </div>
          </Dialog>
          <div className="admin-workspace">
            <AdminSectionHeader
              className="admin-header"
              title={orderId || overview ? undefined : title}
              level={1}
              titleActions={
                <>
                  {orderId && (
                    <Button component={Link} to={`/admin/objednavky${location.search}`}>
                      ← Objednávky
                    </Button>
                  )}
                  <div className="admin-appbar-actions" ref={setAppBarActions} />
                </>
              }
              actions={
                <>
                  <GlobalSearch expanded={overview} />
                  <div className="admin-account">
                    <Avatar className="admin-avatar" variant="square" aria-hidden="true">
                      {(user.name || user.email).slice(0, 2).toLocaleUpperCase("cs")}
                    </Avatar>
                    <span>{user.name || user.email}</span>
                  </div>
                  <Button
                    variant="outlined"
                    disabled={logout.isPending}
                    onClick={() => logout.mutate()}
                  >
                    Odhlásit se
                  </Button>
                </>
              }
            />
            <main className="admin-content">
              {logout.isError && (
                <Alert severity="error">Odhlášení se nezdařilo. Zkuste to znovu.</Alert>
              )}
              <Outlet context={overview ? { name: user.name } : appBarActions} />
            </main>
          </div>
        </div>
      </LocalizationProvider>
    </ThemeProvider>
  );
}
export function AdminPage({ section: explicitSection }: { section?: string }) {
  const params = useParams();
  const section = explicitSection || params.section || "prehled";
  return (
    <>
      {section === "prehled" && <Dashboard />}
      {section === "objednavky" && <OrdersPanel />}
      {section === "faktury" && <InvoicesPanel />}
      {section === "ceny" && <PricingPage />}
      {section === "comgate" && <ComgatePage />}
      {section === "svoz" && <PacketaPage />}
      {section === "ciselniky" && <DictionariesPanel />}
      {section === "vyroba" && <ProductionPanel />}
      {section === "sezony" && <SeasonsPanel />}
      {section === "produkty" && <ProductsPanel />}
      {section === "obleceni" && <GarmentOfferPanel />}
      {section === "klienti" && <CustomersPanel />}
      {section === "uzivatele" && <UsersPanel />}
      {section === "heslo" && <Navigate to="/admin/uzivatele#heslo" replace />}
      {section !== "heslo" && !sections.some(([id]) => id === section) && (
        <Paper className="admin-panel" variant="outlined">
          <AdminSectionHeader title="Stránka nenalezena" />
          <p className="admin-empty">
            <Link to="/admin">Zpět na přehled →</Link>
          </p>
        </Paper>
      )}
    </>
  );
}
