import { Link } from "react-router-dom";
import { Accordion, AccordionDetails, AccordionSummary, Button, Typography } from "@mui/material";
import ExpandMore from "@mui/icons-material/ExpandMore";
import { faqs, reviews } from "../data/content";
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
          <div className="reviews-grid">
            <div className="reviews-heading">
              <Typography variant="h4" component="h3">
                Co o nás říkají zákazníci
              </Typography>
              <div className="reviews-heading-links">
                <a href="https://share.google/dLdJat161BuZ7u5VZ" target="_blank" rel="noreferrer">
                  Všechny recenze na Google ↗︎
                </a>
                <a href="https://share.google/dLdJat161BuZ7u5VZ" target="_blank" rel="noreferrer">
                  Napsat recenzi ↗︎
                </a>
              </div>
            </div>
            {reviews.map((text, index) => (
              <article className="review-card" key={text}>
                <div className="review-stars" aria-label={`Hodnocení: ${index === 1 ? 4 : 5} z 5`}>
                  {index === 1 ? (
                    <>
                      ★★★★<span>★</span>
                    </>
                  ) : (
                    "★★★★★"
                  )}
                </div>
                <p>„{text}“</p>
                <h4>Jméno zákazníka</h4>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="faq-section" id="faq">
        <div className="shell faq-grid">
          <div>
            <span className="section-label">03 / FAQ</span>
            <h2>Často se ptáte</h2>
          </div>
          <div>
            {faqs.map(([question, answer]) => (
              <Accordion key={question}>
                <AccordionSummary expandIcon={<ExpandMore />}>{question}</AccordionSummary>
                <AccordionDetails>{answer}</AccordionDetails>
              </Accordion>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
