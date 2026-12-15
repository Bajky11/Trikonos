import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Typography } from "@mui/material";
import { apiFetch } from "../api/http";

type Reviews = {
  reviews: { author: string; profile: string; rating: number; text: string }[];
  read: string;
  write: string;
  providers: string[];
};

export function GoogleReviews() {
  const section = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(section.current!);
    return () => observer.disconnect();
  }, []);
  const { data } = useQuery({
    queryKey: ["/api/v1/google-reviews"],
    queryFn: async ({ signal }) =>
      (await apiFetch<Reviews | undefined>("/api/v1/google-reviews", {
        signal,
        cache: "no-store",
      })) ?? null,
    enabled: visible,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  return (
    <div className="reviews-grid" ref={section}>
      <div className="reviews-heading">
        <Typography variant="h4" component="h3">
          Co o nás říkají zákazníci
        </Typography>
        <div className="reviews-heading-links">
          <a
            href={data?.read ?? "https://share.google/dLdJat161BuZ7u5VZ"}
            target="_blank"
            rel="noreferrer"
          >
            Všechny recenze na Google ↗︎
          </a>
          {data?.write && (
            <a href={data.write} target="_blank" rel="noreferrer">
              Napsat recenzi ↗︎
            </a>
          )}
        </div>
      </div>
      {data?.reviews.map(({ author, profile, rating, text }, index) => (
        <article className="review-card" key={index}>
          <div className="review-stars" aria-label={`Hodnocení: ${rating} z 5`}>
            {"★".repeat(rating)}
            <span>{"★".repeat(5 - rating)}</span>
          </div>
          <p>„{text}“</p>
          <h4>
            {profile ? (
              <a href={profile} target="_blank" rel="noreferrer">
                {author}
              </a>
            ) : (
              author
            )}
          </h4>
        </article>
      ))}
      {data && data.reviews.length > 0 && (
        <small className="review-source">
          <span translate="no">Google Maps</span> · Textové recenze podle relevance
          {data.providers.map((provider) => ` · ${provider}`)}
        </small>
      )}
    </div>
  );
}
