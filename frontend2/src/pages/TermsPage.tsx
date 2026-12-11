import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, Typography } from "@mui/material";
import PlaceOutlined from "@mui/icons-material/PlaceOutlined";
import Close from "@mui/icons-material/Close";
import Replay from "@mui/icons-material/Replay";
import { useTitle } from "../useTitle";

const summary = [
  [
    "Doprava",
    "90 Kč",
    "Zdarma při objednávce 2 a více triček v rámci ČR. Na Slovensko zdarma od 3 kusů, platba předem převodem.",
  ],
  [
    "Dodání",
    "obvykle 2 dny",
    "Pracovní dny. Nejpozději do 10 pracovních dnů od potvrzení objednávky nebo přijetí platby.",
  ],
  [
    "Výměna a vrácení",
    "do 14 dnů",
    "Od převzetí. Zboží kompletní, nepoužité, nepoškozené a v původním obalu.",
  ],
  [
    "Poškození při přepravě",
    "do 24 hodin",
    "Zásilku zkontrolujte hned po dodání. Převzetím bez výhrad zaniká možnost pozdější reklamace poškození.",
    "warning",
  ],
] as const;

const toc = [
  ["objednani", "Objednání zboží"],
  ["doprava", "Doprava a platby"],
  ["vymena", "Výměna a vrácení zboží"],
  ["reklamace", "Reklamace"],
  ["pece", "Péče o tričko"],
  ["ochrana", "Ochrana osobních údajů"],
  ["provozovatel", "Provozovatel internetového obchodu"],
] as const;

const care = [
  ["40°", "Perte na maximálně 40 °C"],
  ["replay", "Perte vždy naruby"],
  ["x", "Nepoužívejte agresivní prací prostředky ani bělidlo"],
  ["x", "Nesušte v sušičce"],
  ["x", "Nežehlete přímo na potisk"],
  ["replay", "Potisk při žehlení přikryjte pečicím papírem nebo žehlete naruby"],
] as const;

function Address({ label, lines }: { label: string; lines: string[] }) {
  return (
    <div className="terms-callout">
      <PlaceOutlined fontSize="small" aria-hidden="true" />
      <div>
        <p className="muted">{label}</p>
        {lines.map((line) => (
          <strong key={line}>{line}</strong>
        ))}
      </div>
    </div>
  );
}

export function TermsPage() {
  useTitle("Obchodní podmínky — Trikonoš");
  const [tocOpen, setTocOpen] = useState(false);
  return (
    <main className="shell page-main terms-page">
      <nav className="breadcrumbs" aria-label="Drobečková navigace">
        <Link to="/">Domů</Link>
        <span>/</span>
        <span>Obchodní podmínky</span>
      </nav>
      <Typography variant="h1">Obchodní podmínky</Typography>
      <p className="terms-lead">
        Tyto obchodní podmínky jsou platné od 10. 5. 2019 do doby vydání nových obchodních podmínek.
        Podmínky jsou k dispozici na www.trikonos.cz. Zasláním objednávky kupující akceptuje
        obchodní podmínky pro dodávku zboží vyhlášené prodávajícím.
      </p>
      <div className="terms-summary">
        {summary.map(([label, value, text, variant]) => (
          <div key={label} className={`terms-summary-card ${variant ?? ""}`}>
            <span className="section-label">{label}</span>
            <strong>{value}</strong>
            <p>{text}</p>
          </div>
        ))}
      </div>
      <div className={`terms-layout ${tocOpen ? "toc-open" : ""}`}>
        <aside>
          <Button
            className="terms-toc-toggle"
            onClick={() => setTocOpen((value) => !value)}
            aria-expanded={tocOpen}
          >
            Obsah podmínek
          </Button>
          <nav className="terms-toc" aria-label="Obsah podmínek">
            <span className="section-label">Obsah</span>
            {toc.map(([id, label], index) => (
              <a key={id} href={`#${id}`} onClick={() => setTocOpen(false)}>
                <span>{String(index + 1).padStart(2, "0")}</span> {label}
              </a>
            ))}
          </nav>
        </aside>
        <div className="terms-sections">
          <section id="objednani" className="terms-section">
            <h2>
              <span>01</span> Objednání zboží
            </h2>
            <p>
              Objednávky zboží vyřizujeme ve všedních dnech od 8:00 do 19 hod. Momentem podání
              objednávky kupující stvrzuje, že se seznámil s obchodními podmínkami a že s nimi
              souhlasí. Podáním objednávky se tato stává závaznou. Pokud by vybrané zboží nebylo
              skladem, kupujícího o tom neprodleně informujeme. Na e-mail uvedený při objednávce
              obdrží kupující ihned po odeslání objednávky potvrzení o přijetí objednávky.
            </p>
          </section>

          <section id="doprava" className="terms-section">
            <h2>
              <span>02</span> Doprava a platby
            </h2>
            <p>Způsoby platby:</p>
            <table className="terms-table">
              <thead>
                <tr>
                  <th>Způsob</th>
                  <th>Poplatek</th>
                  <th>Podrobnosti</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Dobírkou (Česká pošta)</td>
                  <td>50 Kč</td>
                  <td>—</td>
                </tr>
                <tr>
                  <td>Převodem na účet</td>
                  <td>0 Kč</td>
                  <td>
                    Číslo účtu 2400463660 / 2010; platba se zpravidla zpracuje do 1–2 pracovních
                    dnů; neuhrazená objednávka je po 7 dnech zrušena.
                  </td>
                </tr>
                <tr>
                  <td>Osobní odběr v hotovosti</td>
                  <td>0 Kč</td>
                  <td>SMILE DESIGN s.r.o., Žižkova 498, Trutnov</td>
                </tr>
              </tbody>
            </table>
            <p>
              Doprava: 90 Kč (Česká pošta); doprava zdarma při objednávce 2 a více triček v rámci
              ČR. Na Slovensko zasíláme zdarma při objednávce 3 a více kusů, platba předem převodem
              na účet.
            </p>
            <p>
              Dodací lhůta je maximálně 10 pracovních dnů od potvrzení objednávky nebo přijetí
              platby, obvykle 2 pracovní dny. Odpovědnost za škodu na zboží přechází na kupujícího
              okamžikem převzetí zboží.
            </p>
          </section>

          <section id="vymena" className="terms-section">
            <h2>
              <span>03</span> Výměna a vrácení zboží
            </h2>
            <p>
              Zboží lze vyměnit nebo vrátit do 14 dnů od převzetí. Zboží musí být kompletní,
              nepoužité, nepoškozené a v původním obalu.
            </p>
            <Address
              label="Zboží k vrácení nebo výměně zašlete na adresu:"
              lines={["SMILEDESIGN s.r.o.", "Jan Fišera", "Žižkova 498", "541 01 Trutnov"]}
            />
            <p>
              Vrácená částka zahrnuje cenu zboží a původní poštovné. Náklady na zaslání vráceného
              zboží hradí kupující. O výměnu nebo vrácení zboží žádejte předem na jsem@trikonos.cz.
              Zboží zasílejte jako doporučenou zásilku spolu s fakturou a kopií dokladu o platbě;
              nikdy ne na dobírku. Osobně lze zboží vrátit po předchozí domluvě. Náhradní zboží je
              odesláno do 14 pracovních dnů, pokud je skladem; jinak bude kupující informován.
              Výměnu nelze provést u zlevněných triček. Peníze jsou vráceny na bankovní účet do 10
              pracovních dnů.
            </p>
          </section>

          <section id="reklamace" className="terms-section">
            <h2>
              <span>04</span> Reklamace
            </h2>
            <p>
              K reklamaci přiložte fakturu, kopii dokladu o platbě, písemné uvedení důvodu reklamace
              a preferovaný způsob vyřízení (výměna, nebo vrácení peněz).
            </p>
            <Address
              label="Reklamace zasílejte na adresu:"
              lines={['SMILEDESIGN „Reklamace"', "Žižkova 498", "541 01 Trutnov"]}
            />
            <p>
              Pokud není uvedeno jinak, platí zákonná záruční lhůta. U uznaných reklamací zasíláme
              náhradní zboží nebo vracíme peníze; u neuznaných reklamací zboží vracíme zpět
              kupujícímu. Náklady na dopravu u neoprávněné reklamace hradí kupující, u oprávněné
              reklamace prodávající.
            </p>
            <p>
              Záruka se nevztahuje na poškození vzniklé při přepravě (uplatněte reklamaci u
              dopravce) a na vady způsobené nedodržením pokynů pro praní a žehlení.
            </p>
            <div className="terms-callout-warning">
              <p>
                Zákazník je povinen bezprostředně po dodání zboží překontrolovat jeho stav. Případné
                poškození při přepravě nahlaste do 24 hodin na{" "}
                <a href="mailto:info@designtricka.cz">info@designtricka.cz</a> spolu se zápisem o
                poškození zásilky od dopravce. Podpisem převzetí zásilky bez výhrad zaniká možnost
                pozdější reklamace poškození při přepravě.
              </p>
            </div>
          </section>

          <section id="pece" className="terms-section">
            <h2>
              <span>05</span> Péče o tričko
            </h2>
            <div className="terms-care-grid">
              {care.map(([icon, text]) => (
                <div className="terms-care-item" key={text}>
                  <span aria-hidden="true">
                    {icon === "40°" ? (
                      "40°"
                    ) : icon === "replay" ? (
                      <Replay fontSize="small" />
                    ) : (
                      <Close fontSize="small" />
                    )}
                  </span>
                  <p>{text}</p>
                </div>
              ))}
            </div>
          </section>

          <section id="ochrana" className="terms-section">
            <h2>
              <span>06</span> Ochrana osobních údajů
            </h2>
            <p>
              Společnost postupuje v souladu se zákonem č. 101/2000 Sb., o ochraně osobních údajů.
              Podáním objednávky kupující souhlasí se zpracováním svých osobních údajů dle tohoto
              zákona. O úpravu či výmaz svých údajů může kupující požádat telefonicky nebo písemně.
            </p>
          </section>

          <section id="provozovatel" className="terms-section">
            <h2>
              <span>07</span> Provozovatel internetového obchodu
            </h2>
            <div className="terms-operator-grid">
              <div className="terms-operator-card">
                <strong>SMILE DESIGN s.r.o.</strong>
                <p>
                  Žižkova 498, Horní Předměstí
                  <br />
                  541 01 Trutnov
                </p>
                <p>
                  IČO: 02025345
                  <br />
                  DIČ: CZ02025345
                </p>
                <p className="muted">
                  Zapsaná u Krajského soudu v Hradci Králové, oddíl C, vložka 32592
                </p>
              </div>
              <div className="terms-operator-side">
                <div className="terms-operator-card">
                  <strong>BcA. Jan Fišera</strong>
                  <p>
                    <a href="tel:+420777563613">+420 777 563 613</a>
                    <br />
                    <a href="mailto:jsem@trikonos.cz">jsem@trikonos.cz</a>
                  </p>
                </div>
                <div className="terms-operator-card">
                  <p>Bankovní účet (CZK): 2400463660 / 2010 (FIO banka)</p>
                  <p>Platby v EUR — IBAN: CZ4520100000002600574517, SWIFT: FIOBCZPPXXX</p>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
