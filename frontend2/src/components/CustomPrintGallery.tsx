import { customPrintExamples } from "../data/customPrintExamples";

export function CustomPrintGallery({ limit }: { limit?: number }) {
  const items = limit ? customPrintExamples.slice(0, limit) : customPrintExamples;
  return (
    <div className="product-strip" role="region" aria-label="Některá trička s vlastním potiskem">
      <div className="product-strip-group">
        {items.map(([file, alt]) => (
          <figure className="example-card" key={file}>
            <img src={`/custom-print-examples/${file}`} alt={alt} loading="lazy" />
          </figure>
        ))}
      </div>
    </div>
  );
}
