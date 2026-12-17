import { useLayoutEffect, useRef, useState } from "react";
import { TextField } from "@mui/material";
import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js/max";

const names = new Intl.DisplayNames(["cs"], { type: "region" });
const countries = getCountries().sort((a, b) =>
  (names.of(a) ?? a).localeCompare(names.of(b) ?? b, "cs"),
);

function parsePhone(input: string, country: CountryCode) {
  const value = input.trim().replace(/^00/, "+");
  if (!/^\+?[\d ().-]+$/.test(value)) return;
  return parsePhoneNumberFromString(value, { defaultCountry: country, extract: false });
}

export function PhoneField({ label, required = false }: { label: string; required?: boolean }) {
  const [country, setCountry] = useState<CountryCode>("CZ");
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const phone = parsePhone(value, country);
  const error = value.trim()
    ? phone?.isValid()
      ? ""
      : "Zkontrolujte telefonní číslo a předvolbu."
    : required
      ? "Zadejte telefonní číslo."
      : "";

  useLayoutEffect(() => {
    input.current?.setCustomValidity(error);
  }, [error]);

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(108px, 36%) minmax(0, 1fr)",
        gap: 8,
        minWidth: 0,
      }}
    >
      <TextField
        select
        label="Předvolba"
        value={country}
        onChange={(event) => {
          if (phone && /^(\+|00)/.test(value.trim())) setValue(phone.nationalNumber);
          setCountry(event.target.value as CountryCode);
        }}
        slotProps={{ select: { native: true } }}
      >
        {countries.map((code) => (
          <option key={code} value={code}>
            +{getCountryCallingCode(code)} {names.of(code)}
          </option>
        ))}
      </TextField>
      <TextField
        label={label}
        type="tel"
        required={required}
        inputRef={input}
        value={value}
        onChange={(event) => {
          const next = event.target.value;
          setValue(next);
          if (/^(\+|00)/.test(next.trim())) {
            const parsed = parsePhone(next, country);
            if (parsed?.country) setCountry(parsed.country);
          }
        }}
        onBlur={() => setTouched(true)}
        onInvalid={() => setTouched(true)}
        error={touched && !!error}
        helperText={touched && error}
        slotProps={{ htmlInput: { maxLength: 40, autoComplete: "tel-national" } }}
      />
      <input type="hidden" name="phone" value={phone?.number ?? ""} />
    </div>
  );
}
