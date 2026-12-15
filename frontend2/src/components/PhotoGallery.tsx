import { useState } from "react";
import { Dialog, DialogContent, IconButton } from "@mui/material";
import Close from "@mui/icons-material/Close";
import ArrowBack from "@mui/icons-material/ArrowBack";
import ArrowForward from "@mui/icons-material/ArrowForward";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../api/http";
import { workPhotos } from "../data/content";

type Photo = { image: string; full: string; alt: string; permalink?: string };
const localPhotos: Photo[] = workPhotos.map(([file, alt, original]) => ({
  image: `/assets/nase-prace/${file}.webp`,
  full: `/ourwork/${original}`,
  alt,
}));

export function PhotoGallery() {
  const { data } = useQuery({
    queryKey: ["/api/v1/instagram"],
    queryFn: ({ signal }) =>
      apiFetch<{ image: string; permalink: string }[]>("/api/v1/instagram", { signal }),
    refetchInterval: 15 * 60 * 1000,
    select: (posts): Photo[] =>
      posts.map(({ image, permalink }, index) => ({
        image,
        full: image,
        permalink,
        alt: `Realizace z Instagramu č. ${index + 1}`,
      })),
  });
  const photos = data?.length ? data : localPhotos;
  const [gallery, setGallery] = useState<{ photos: Photo[]; index: number } | null>(null);
  const selected = gallery?.photos[gallery.index];
  const move = (direction: number) =>
    setGallery(
      (current) =>
        current && {
          ...current,
          index: (current.index + direction + current.photos.length) % current.photos.length,
        },
    );
  return (
    <>
      <div className="section-heading work-heading">
        <div>
          <h2>Naše práce</h2>
          <p className="muted">Každý potisk má svůj příběh.</p>
        </div>
        <button
          className="plain-button work-view-all"
          onClick={() => setGallery({ photos, index: 0 })}
        >
          Prohlédnout vše <span>→</span>
        </button>
      </div>
      <div
        className={`work-marquee ${gallery !== null ? "paused" : ""}`}
        role="region"
        aria-label="Fotografie realizací"
      >
        <div className="work-track">
          {[0, 1].map((group) => (
            <div className="work-group" key={group} aria-hidden={group === 1 ? true : undefined}>
              {photos.map(({ image, alt }, index) => (
                <button
                  key={image}
                  className="work-photo"
                  tabIndex={group ? -1 : 0}
                  aria-label={`Zvětšit: ${alt}`}
                  onClick={() => setGallery({ photos, index })}
                >
                  <img src={image} alt={group ? "" : alt} loading="lazy" />
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
      <Dialog
        open={gallery !== null}
        onClose={() => setGallery(null)}
        fullWidth
        maxWidth="lg"
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") move(-1);
          if (event.key === "ArrowRight") move(1);
        }}
        slotProps={{ paper: { className: "gallery-dialog" } }}
      >
        <IconButton
          className="dialog-close"
          aria-label="Zavřít galerii"
          onClick={() => setGallery(null)}
        >
          <Close />
        </IconButton>
        {gallery && selected && (
          <DialogContent>
            <div className="gallery-stage">
              <IconButton onClick={() => move(-1)} aria-label="Předchozí fotografie">
                <ArrowBack />
              </IconButton>
              <img src={selected.full} alt={selected.alt} />
              <IconButton onClick={() => move(1)} aria-label="Další fotografie">
                <ArrowForward />
              </IconButton>
            </div>
            <p className="gallery-caption">
              {gallery.index + 1} / {gallery.photos.length} ·{" "}
              {selected.permalink ? (
                <a href={selected.permalink} target="_blank" rel="noreferrer">
                  Otevřít na Instagramu ↗
                </a>
              ) : (
                selected.alt
              )}
            </p>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
