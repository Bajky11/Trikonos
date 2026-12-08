import { Link } from "react-router-dom";
import { Avatar, Paper } from "@mui/material";
import type { CustomerRef } from "../../api/generated/models";

export function OrderCustomerCard({ customer }: { customer: CustomerRef }) {
  const initials =
    `${customer.firstName?.[0] ?? ""}${customer.lastName?.[0] ?? ""}`.toLocaleUpperCase("cs") ||
    customer.email.slice(0, 2).toLocaleUpperCase("cs");
  return (
    <Paper
      component="section"
      variant="outlined"
      className="admin-panel order-side-card order-customer-card"
      aria-label="Zákazník"
    >
      <Avatar className="order-customer-avatar" aria-hidden="true">
        {initials}
      </Avatar>
      <div className="order-customer-details">
        <strong>
          {customer.firstName} {customer.lastName}
        </strong>
        <span className="data-table-secondary">{customer.email}</span>
        {customer.phone && <span className="data-table-secondary">{customer.phone}</span>}
      </div>
      <Link to={`/admin/klienti/${customer.id}`}>Profil →</Link>
    </Paper>
  );
}
