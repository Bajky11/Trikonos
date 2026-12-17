import { phoneHref, pickup } from "../data/storeInfo";
import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Button, Dialog, DialogContent, DialogTitle, IconButton } from "@mui/material";
import Close from "@mui/icons-material/Close";
import LocalShippingOutlined from "@mui/icons-material/LocalShippingOutlined";
import Undo from "@mui/icons-material/Undo";
import VerifiedUserOutlined from "@mui/icons-material/VerifiedUserOutlined";
import Checkroom from "@mui/icons-material/Checkroom";
import { useShop } from "./ShopContext";
import { useCategoriesList, useConfigRetrieve } from "../api/generated/api";
import { useActiveSeason } from "../api/useActiveSeason";
import { useStoreData } from "../api/useStoreData";
import { LoginForm } from "../auth/LoginForm";

const navigation = [
  ["nase-prace", "Naše práce"],
  ["sezona", "Sezóna"],
  ["potisky", "Naše potisky"],
  ["vlastni-potisk", "Vlastní potisk"],
  ["faq", "FAQ"],
  ["kontakt", "Kontakty"],
  ["obchodni-podminky", "Obchodní podmínky"],
];
// Nav items that leave the homepage entirely instead of anchor-scrolling to a section.
const navPageRoutes: Record<string, string> = {
  potisky: "/tricka",
  "vlastni-potisk": "/vlastni-potisk",
  kontakt: "/kontakt",
  "obchodni-podminky": "/obchodni-podminky",
};
const navHref = (id: string) => navPageRoutes[id] ?? `/#${id}`;
// Standalone routes reachable other than through the nav above still highlight their nav item.
const routePages: Record<string, string> = {
  "/kontakt": "kontakt",
  "/obchodni-podminky": "obchodni-podminky",
  "/vlastni-potisk": "vlastni-potisk",
};
const routeActive = (pathname: string) =>
  pathname === "/tricka" || pathname.startsWith("/produkt/")
    ? "potisky"
    : (routePages[pathname] ?? "");
function Header() {
  const { data: config } = useConfigRetrieve();
  const shopName = config?.shopName || "Trikonoš";
  const categories = useCategoriesList();
  const season = useActiveSeason();
  const visibleNavigation = season ? navigation : navigation.filter(([id]) => id !== "sezona");
  const location = useLocation();
  const home = location.pathname === "/";
  const [position, setPosition] = useState({ solid: !home, ribbon: !home, active: "" });
  const [menu, setMenu] = useState(false);
  const { count } = useShop();
  const navigate = useNavigate();
  useEffect(() => {
    let frame = 0;
    const update = () => {
      const hero = document.getElementById("domu");
      const inQuietSection = ["nase-prace", "sezona"].some((id) => {
        const bounds = document.getElementById(id)?.getBoundingClientRect();
        return bounds && bounds.top <= 145 && bounds.bottom > 145;
      });
      let active = home ? "" : routeActive(location.pathname);
      if (home) {
        const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
        // The menu order differs from the order of sections on the homepage.
        let closestTop = -Infinity;
        for (const [id] of navigation) {
          const section = document.getElementById(id);
          if (!section) continue;
          const top = section.getBoundingClientRect().top;
          // On tall screens the last section cannot scroll up to the header.
          if (id === "faq" && atBottom) {
            active = id;
            break;
          }
          if (top <= 192 && top > closestTop) {
            closestTop = top;
            active = id;
          }
        }
      }
      setPosition({
        solid: !home || window.scrollY > 64,
        ribbon: !home || (!inQuietSection && !!hero && hero.getBoundingClientRect().bottom <= 145),
        active,
      });
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [home, location.pathname]);
  const notices = [
    [Checkroom, "Kvalitní bavlněná trička"],
    [LocalShippingOutlined, "Cenu dopravy uvidíte v objednávce"],
    [Undo, "Možnost vrácení do 14 dní"],
    [VerifiedUserOutlined, "Odolný potisk"],
  ] as const;
  return (
    <header
      className={`site-header ${position.solid ? "solid" : ""} ${position.ribbon ? "has-ribbon" : ""}`}
    >
      <nav className="nav shell" aria-label="Hlavní navigace">
        <Link className="brand" to="/#domu" aria-label={`${shopName}, úvodní stránka`}>
          <img src="/assets/logo-main.png" alt={shopName} />
        </Link>
        <div className="nav-links">
          {visibleNavigation.map(([id, label]) =>
            id === "potisky" ? (
              <div className="nav-dropdown" key={id}>
                <Link className={position.active === id ? "active" : ""} to={navHref(id)}>
                  {label}
                </Link>
                <ul className="nav-dropdown-menu">
                  <li>
                    <Link to="/tricka">Všechna trička</Link>
                  </li>
                  {(categories.data ?? []).map((category) => (
                    <li key={category.id}>
                      <Link to={`/tricka?kategorie=${category.slug}`}>{category.name}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <Link key={id} className={position.active === id ? "active" : ""} to={navHref(id)}>
                {label}
              </Link>
            ),
          )}
        </div>
        <IconButton
          className="cart-button"
          aria-label={`Košík, počet položek: ${count}`}
          onClick={() => navigate("/kosik")}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 8h14l1 13H4L5 8Z" />
            <path d="M8 9V6a4 4 0 0 1 8 0v3" />
          </svg>
          {!!count && <span className="cart-count">{count}</span>}
        </IconButton>
        <IconButton
          className="mobile-nav-button"
          aria-label="Otevřít navigaci"
          onClick={() => setMenu(true)}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </IconButton>
      </nav>
      <Dialog open={menu} onClose={() => setMenu(false)} fullScreen className="mobile-nav-dialog">
        <div className="mobile-nav-header">
          <Link
            className="brand"
            to="/#domu"
            onClick={() => setMenu(false)}
            aria-label={`${shopName}, úvodní stránka`}
          >
            <img src="/assets/logo-main.png" alt={shopName} />
          </Link>
          <IconButton aria-label="Zavřít navigaci" onClick={() => setMenu(false)}>
            <Close />
          </IconButton>
        </div>
        <nav className="mobile-nav-links" aria-label="Mobilní navigace">
          {visibleNavigation.map(([id, label]) => (
            <Link
              key={id}
              className={`mobile-nav-link ${id === "obchodni-podminky" ? "secondary" : ""} ${position.active === id ? "active" : ""}`}
              onClick={() => setMenu(false)}
              to={navHref(id)}
            >
              {label}
              {id !== "obchodni-podminky" && <span aria-hidden="true">→</span>}
            </Link>
          ))}
        </nav>
        <div className="mobile-nav-actions">
          <Button
            component={Link}
            to="/kosik"
            onClick={() => setMenu(false)}
            variant="contained"
            className="mobile-nav-cart"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 8h14l1 13H4L5 8Z" />
              <path d="M8 9V6a4 4 0 0 1 8 0v3" />
            </svg>
            Košík
          </Button>
          <Button component="a" href={phoneHref} variant="outlined">
            Zavolat {pickup.phone}
          </Button>
          <p className="mobile-nav-hours">Voláme Po–Ne, 6:00–21:00</p>
        </div>
      </Dialog>
      <div className="ribbon" aria-label={notices.map(([, text]) => text).join(". ")}>
        <div className="ribbon-track" aria-hidden="true">
          {[0, 1].map((group) => (
            <div key={group}>
              {notices.map(([Icon, text]) => (
                <span key={text}>
                  <Icon />
                  {text}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </header>
  );
}
function Footer() {
  const { config, options } = useStoreData();
  const shopName = config.data?.shopName || "Trikonoš";
  const [login, setLogin] = useState(false);
  return (
    <>
      <footer className="store-footer" id="kontakt">
        <div className="shell">
          <div className="footer-grid">
            <div>
              <Link to="/#domu" className="footer-logo">
                <img src="/assets/logo-main.png" alt={shopName} />
              </Link>
              <p>Triko z hor, které má duši.</p>
            </div>
            <div>
              <h3>Najdi svou cestu</h3>
              <Link to="/tricka">Kolekce triček</Link>
              <Link to="/vlastni-potisk">Vlastní motiv</Link>
              <Link to="/#faq">Časté dotazy</Link>
              <Link to="/stav-objednavky">Stav objednávky</Link>
            </div>
            <div>
              <h3>Ozvi se</h3>
              <Link to="/kontakt">Napsat zprávu / poptat tým</Link>
              {config.isPending && <p aria-live="polite">Načítání kontaktních údajů…</p>}
              {config.data?.contactEmail && (
                <a href={`mailto:${config.data.contactEmail}`}>{config.data.contactEmail}</a>
              )}
              {config.data?.contactPhone && (
                <a href={`tel:${config.data.contactPhone}`}>{config.data.contactPhone}</a>
              )}
              {config.data?.instagramUrl && (
                <a href={config.data.instagramUrl} target="_blank" rel="noreferrer">
                  Instagram
                </a>
              )}
              {config.isSuccess && !config.data.contactEmail && !config.data.contactPhone && (
                <p>Kontaktní údaje zatím nejsou vyplněné.</p>
              )}
              <Link to="/obchodni-podminky">Obchodní podmínky</Link>
              <a
                href="#"
                onClick={(event) => {
                  event.preventDefault();
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                Zpět nahoru ↑
              </a>
            </div>
          </div>
          {(config.isError || options.isError) && (
            <div role="alert">
              <p>
                {config.isError
                  ? "Konfiguraci obchodu se nepodařilo načíst."
                  : "Katalogové číselníky se nepodařilo načíst."}
              </p>
              <Button
                onClick={() => {
                  if (config.isError) void config.refetch();
                  if (options.isError) void options.refetch();
                }}
              >
                Zkusit načíst znovu
              </Button>
            </div>
          )}
          <div className="footer-bottom">
            <span>
              © {new Date().getFullYear()} {shopName}
            </span>
            <button onClick={() => setLogin(true)} className="plain-button">
              Login
            </button>
          </div>
        </div>
      </footer>
      <Dialog open={login} onClose={() => setLogin(false)} maxWidth="xs" fullWidth>
        <DialogTitle>
          Přihlášení
          <IconButton
            className="dialog-close"
            onClick={() => setLogin(false)}
            aria-label="Zavřít přihlášení"
          >
            <Close />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <p className="section-label">Trikonoš admin</p>
          <LoginForm />
        </DialogContent>
      </Dialog>
    </>
  );
}
export function StoreLayout() {
  return (
    <>
      <Header />
      <Outlet />
      <Footer />
    </>
  );
}
