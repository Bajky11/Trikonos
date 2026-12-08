import CheckIcon from "@mui/icons-material/Check";

const stages: [string, string][] = [
  ["NEW", "Nová a potvrzená"],
  ["PAID", "Zaplacená"],
  ["PROCESSING", "Ve výrobě"],
  ["SHIPPED", "Odeslaná"],
  ["DELIVERED", "Dokončená"],
];

export function OrderStatusTimeline({
  status,
  confirmedAt,
}: {
  status?: string;
  confirmedAt?: string | null;
}) {
  if (status === "CANCELLED" || status === "REFUNDED") return null;
  const currentIndex = stages.findIndex(([value]) => value === status);
  // The NEW stage's label already says "a potvrzená" (and confirmed) - only
  // treat it as reached once confirmation actually happened, otherwise
  // confirming is still the pending next step.
  const doneThrough = status === "NEW" && !confirmedAt ? -1 : currentIndex;
  const nextIndex = Math.min(doneThrough + 1, stages.length - 1);
  return (
    <ol className="order-timeline" aria-label="Průběh objednávky">
      {stages.map(([value, label], index) => {
        const done = index <= doneThrough;
        const next = !done && index === nextIndex;
        return (
          <li key={value} data-state={done ? "done" : next ? "next" : "future"}>
            <span className="order-timeline-bar" aria-hidden="true" />
            <span className="order-timeline-label">
              {done && <CheckIcon fontSize="inherit" aria-hidden="true" />}
              {label}
              {next && " · další krok"}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
