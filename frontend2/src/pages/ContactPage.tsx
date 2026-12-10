import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Button,
  TextField,
  Typography,
} from "@mui/material";
import ExpandMore from "@mui/icons-material/ExpandMore";
import PhoneOutlined from "@mui/icons-material/PhoneOutlined";
import EmailOutlined from "@mui/icons-material/EmailOutlined";
import AccessTimeOutlined from "@mui/icons-material/AccessTimeOutlined";
import PlaceOutlined from "@mui/icons-material/PlaceOutlined";
import { contactCreate, useConfigRetrieve } from "../api/generated/api";
import { TopicEnum } from "../api/generated/models";
import { publicFormError } from "../api/publicFormError";
import { withCsrf } from "../auth/csrf";
import { text } from "../checkout/forms";
import { useTitle } from "../useTitle";

const topics: [TopicEnum, string, string][] = [
  [TopicEnum.INQUIRY, "Dotaz", "Dotaz"],
  [TopicEnum.TEAM_REQUEST, "Poptávka pro tým", "Pro tým"],
  [TopicEnum.COMPLAINT, "Reklamace", "Reklamace"],
];
const address = "Královédvorská 249, 541 01 Trutnov";
const mapHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

export function ContactPage() {
  useTitle("Kontakt a poptávka — Trikonoš");
  const active = useRef(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [topic, setTopic] = useState<TopicEnum>(TopicEnum.INQUIRY);
  const config = useConfigRetrieve();
  const contact = useMutation({
    mutationFn: (body: Parameters<typeof contactCreate>[0]) => withCsrf(() => contactCreate(body)),
    retry: false,
    gcTime: 0,
  });
  return (
    <main className="shell page-main contact-page">
      <Typography variant="h1">Kontakt a poptávka</Typography>
      <p className="contact-lead">
        Zavolejte nám, nebo napište dotaz či poptávku pro tým. Odpovídáme obvykle týž den.
      </p>
      <div className="contact-layout">
        <section className="contact-card contact-form-card" aria-label="Napište nám">
          <Typography variant="h3" component="h2">
            Napište nám
          </Typography>
          <p>Formulář nevytváří objednávku. Nepřikládejte citlivé údaje ani přístupové odkazy.</p>
          {sent ? (
            <section aria-label="Potvrzení zprávy">
              <p role="status">
                Zpráva byla předána k odeslání. Děkujeme, ozveme se vám na uvedený e-mail.
              </p>
              <Button onClick={() => setSent(false)}>Napsat další zprávu</Button>
            </section>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (active.current) return;
                const form = event.currentTarget;
                const data = new FormData(form);
                active.current = true;
                setError("");
                void contact
                  .mutateAsync({
                    name: text(data, "name"),
                    email: text(data, "email"),
                    phone: text(data, "phone"),
                    company: text(data, "company"),
                    topic,
                    message: text(data, "message"),
                    website: text(data, "website"),
                  })
                  .then(() => {
                    form.reset();
                    setTopic(TopicEnum.INQUIRY);
                    setSent(true);
                  })
                  .catch((error: unknown) => setError(publicFormError(error, "contact")))
                  .finally(() => {
                    active.current = false;
                    contact.reset();
                  });
              }}
            >
              <fieldset className="contact-fields" disabled={contact.isPending}>
                <legend className="sr-only">Kontaktní formulář</legend>
                <div className="contact-topic">
                  <span className="contact-topic-label">O co jde</span>
                  <div className="contact-segment" role="radiogroup" aria-label="O co jde">
                    {topics.map(([value, label, shortLabel]) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={topic === value}
                        className={topic === value ? "active" : ""}
                        onClick={() => setTopic(value)}
                      >
                        <span className="contact-segment-label-full">{label}</span>
                        <span className="contact-segment-label-short">{shortLabel}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="contact-fields-pair">
                  <TextField
                    name="name"
                    label="Jméno"
                    required
                    slotProps={{ htmlInput: { maxLength: 255, autoComplete: "name" } }}
                  />
                  <TextField
                    name="email"
                    label="E-mail"
                    type="email"
                    required
                    slotProps={{ htmlInput: { maxLength: 254, autoComplete: "email" } }}
                  />
                </div>
                <div className="contact-fields-pair">
                  <TextField
                    name="phone"
                    label="Telefon (nepovinné)"
                    type="tel"
                    slotProps={{ htmlInput: { maxLength: 30, autoComplete: "tel" } }}
                  />
                  <TextField
                    name="company"
                    label="Firma nebo tým (nepovinné)"
                    slotProps={{ htmlInput: { maxLength: 255, autoComplete: "organization" } }}
                  />
                </div>
                <TextField
                  name="message"
                  label="Zpráva"
                  placeholder="Na co se chcete zeptat?"
                  multiline
                  minRows={5}
                  required
                  slotProps={{ htmlInput: { maxLength: 10000 } }}
                />
                <div hidden aria-hidden="true">
                  <label>
                    Web
                    <input name="website" tabIndex={-1} autoComplete="off" />
                  </label>
                </div>
                {error && <p role="alert">{error}</p>}
                <div className="contact-submit-row">
                  <Button variant="contained" type="submit">
                    {contact.isPending ? "Odesílání…" : "Odeslat zprávu"}
                  </Button>
                  <span className="contact-required-hint">Pole označená * jsou povinná.</span>
                </div>
              </fieldset>
            </form>
          )}
        </section>
        <section className="contact-card contact-quick-card" aria-label="Rychlý kontakt">
          <div className="contact-quick-header">
            <span className="contact-avatar" aria-hidden="true">
              JF
            </span>
            <div>
              <span className="contact-quick-label">Rychlý kontakt</span>
              <strong>BcA. Jan Fišera</strong>
            </div>
          </div>
          <a className="contact-quick-link" href="tel:+420777563613">
            <PhoneOutlined fontSize="small" aria-hidden="true" /> +420 777 563 613
          </a>
          {config.data?.contactEmail && (
            <a
              className="contact-quick-link contact-quick-email"
              href={`mailto:${config.data.contactEmail}`}
            >
              <EmailOutlined fontSize="small" aria-hidden="true" /> {config.data.contactEmail}
            </a>
          )}
          <hr className="contact-quick-divider" />
          <p className="contact-quick-hours">
            <AccessTimeOutlined fontSize="small" aria-hidden="true" /> Voláme Po–Ne, 6:00–21:00
          </p>
        </section>
        <section className="contact-card contact-pickup-card" aria-label="Osobní odběr a reklamace">
          <Typography variant="h3" component="h2">
            Osobní odběr a reklamace
          </Typography>
          <p>
            TRIKONOŠ
            <br />
            Královédvorská 249
            <br />
            541 01 Trutnov
          </p>
          <a className="contact-map-link" href={mapHref} target="_blank" rel="noreferrer">
            <PlaceOutlined fontSize="small" aria-hidden="true" /> Otevřít v mapě
          </a>
        </section>
        <Accordion className="contact-card contact-billing-card" defaultExpanded disableGutters>
          <AccordionSummary expandIcon={<ExpandMore />}>
            <Typography variant="h3" component="h2">
              Fakturační údaje
            </Typography>
          </AccordionSummary>
          <AccordionDetails>
            <p>
              SMILE DESIGN s.r.o.
              <br />
              Královédvorská 249, 541 01 Trutnov
            </p>
            <dl className="contact-billing-grid">
              <div>
                <dt>IČO</dt>
                <dd>02025345</dd>
              </div>
              <div>
                <dt>DIČ</dt>
                <dd>CZ02025345</dd>
              </div>
              <div>
                <dt>Účet</dt>
                <dd>2400463660 / 2010 (Fio)</dd>
              </div>
              <div>
                <dt>IBAN</dt>
                <dd>CZ45 2010 0000 0026 0057 4517</dd>
              </div>
              <div>
                <dt>SWIFT</dt>
                <dd>FIOBCZPPXXX</dd>
              </div>
            </dl>
            <p className="contact-note">
              Zapsaná u Krajského soudu v Hradci Králové, oddíl C, vložka 32592. IBAN a SWIFT pro
              platby v EUR.
            </p>
          </AccordionDetails>
        </Accordion>
      </div>
    </main>
  );
}
