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
      <header className="order-side-card-header">
        <h3>Zákazník</h3>
        <Link to={`/admin/klienti/${customer.id}`}>Profil →</Link>
      </header>
      <div>
        <Avatar className="order-customer-avatar" aria-hidden="true">
          {initials}
        </Avatar>
        <div className="order-customer-details">
          <strong>
            {customer.firstName} {customer.lastName}
          </strong>
          <a href={"mailto:" + customer.email}>{customer.email}</a>
          {customer.phone && <span className="data-table-secondary">{customer.phone}</span>}
        </div>
      </div>
    </Paper>
  );
}
