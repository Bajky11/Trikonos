import { Link } from "react-router-dom";
import type { CustomerRef } from "../../api/generated/models";

export function OrderCustomerCard({ customer }: { customer: CustomerRef }) {
  const phone = customer.phone?.trim();
  return (
    <section className="order-customer-details" aria-label="Zákazník">
      <div>
        <strong>Zákazník</strong>
        <Link to={`/admin/klienti/${customer.id}`}>
          {`${customer.firstName ?? ""} ${customer.lastName ?? ""}`.trim() || "Profil zákazníka"}
        </Link>
        {customer.companyName && <span>{customer.companyName}</span>}
      </div>
      <div>
        <strong>Telefon</strong>
        {phone ? <a href={`tel:${phone.replace(/\s/g, "")}`}>{phone}</a> : <span>Neuvedeno</span>}
      </div>
      <div>
        <strong>E-mail</strong>
        <a href={"mailto:" + customer.email}>{customer.email}</a>
      </div>
    </section>
  );
}
