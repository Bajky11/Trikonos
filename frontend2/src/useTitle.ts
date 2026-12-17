import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { apiBaseUrl } from "./api/http";
import { metadata, headHtml, type SeoData } from "./seo";

export function useTitle(title: string, { product, options, category, count }: SeoData = {}) {
  const { pathname, search } = useLocation();
  useEffect(() => {
    const info = metadata(
      new URL(window.location.href),
      apiBaseUrl,
      { product, options, category, count },
      title,
    );
    document.head.querySelectorAll("[data-seo]").forEach((node) => node.remove());
    document.head.insertAdjacentHTML("beforeend", headHtml(info));
  }, [title, pathname, search, product, options, category, count]);
}
