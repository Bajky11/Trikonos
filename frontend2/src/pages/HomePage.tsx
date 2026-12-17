import { Link } from "react-router-dom";
import { Accordion, AccordionDetails, AccordionSummary, Button } from "@mui/material";
import Add from "@mui/icons-material/Add";
import { GoogleReviews } from "../components/GoogleReviews";
import { faqs } from "../data/storeInfo";
import { HomeCatalog } from "../components/HomeCatalog";
import { PhotoGallery } from "../components/PhotoGallery";
import { Seasonal } from "../components/Seasonal";
import { CustomPrintGallery } from "../components/CustomPrintGallery";
import { useTitle } from "../useTitle";

function Hero() {
  return (
    <section className="hero" id="domu" aria-labelledby="hero-title">
      <div className="hero-art" aria-hidden="true" />
      <div className="hero-inner shell">
        <div className="hero-copy">
          <p className="section-label hero-eyebrow">Z Krkonoš. S láskou k horám.</p>
          <h1 id="hero-title">
            Triko z hor,
            <br />
            které má <em>duši.</em>
          </h1>
          <p className="hero-lead">
            Originální trička s motivy navrženými
            <br /> a potištěnými v Krkonoších.
          </p>
          <div className="hero-actions">
            <Button component={Link} to="/#potisky" variant="contained">
              <span className="hero-cta-full">Prohlédnout kolekci</span>
              <span className="hero-cta-short">Kolekce</span>
            </Button>
            <Button component={Link} to="/vlastni-potisk" variant="outlined">
              <span className="hero-cta-full">Vlastní potisk</span>
              <span className="hero-cta-short">Potisk</span> <span>↗︎</span>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
export function HomePage() {
  useTitle("Triko z hor, které má duši");
  return (
    <main className="home-page">
      <Hero />
      <Seasonal />
      <HomeCatalog />
      <section id="vlastni-potisk" className="custom-section custom-teaser">
        <div className="shell custom-teaser-inner">
          <div className="custom-teaser-copy">
            <span className="section-label">02 / Na zakázku</span>
            <h2>Vlastní potisk</h2>
            <p>
              Nahrajte vlastní návrh, vyberte tričko a umístění potisku — cenu i zbytek vyřešíme za
              vás.
            </p>
            <Button component={Link} to="/vlastni-potisk" variant="contained">
              Vytvořit vlastní potisk <span>↗︎</span>
            </Button>
          </div>
          <div className="custom-teaser-gallery">
            <CustomPrintGallery limit={3} />
          </div>
        </div>
      </section>
      <section id="nase-prace" className="work-section">
        <div className="shell">
          <PhotoGallery />
          <GoogleReviews />
        </div>
      </section>
      <section className="faq-section" id="faq" aria-labelledby="faq-title">
        <div className="shell faq-grid">
          <div className="faq-heading">
            <span className="section-label">03 / FAQ</span>
            <h2 id="faq-title">
              Často kladené <em>dotazy</em>
            </h2>
          </div>
          <div className="faq-list">
            {faqs.map(([question, answer, href, label], index) => (
              <Accordion key={question}>
                <AccordionSummary
                  id={`faq-q-${index}`}
                  aria-controls={`faq-a-${index}`}
                  expandIcon={<Add />}
                >
                  {question}
                </AccordionSummary>
                <AccordionDetails>
                  <p>{answer}</p>
                  {href && (
                    <Link to={href}>
                      {label} <span aria-hidden="true">→</span>
                    </Link>
                  )}
                </AccordionDetails>
              </Accordion>
            ))}
          </div>
          <div className="faq-contact">
            Máte jinou otázku?{" "}
            <Link to="/kontakt">
              Napište nám <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
