"use client";

import { useRef, useState } from "react";
import {
  CONTACT_MAX_DIGITS,
  sanitizeAlphaName,
  sanitizeContactDigits,
} from "@/lib/validation";

// Two visual styles share the same rules:
//   "citizen" — citizen web app (Field/Input look)
//   "portal"  — barangay / CCPO / admin consoles (slate look)
const STYLES = {
  citizen: {
    label: "block text-xs font-bold text-ink-700 mb-1.5",
    input:
      "w-full border-[1.6px] border-line bg-white rounded-sm px-3.5 py-3 text-base sm:text-sm text-ink-900 font-medium placeholder:text-ink-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-teal-500",
    wrap: "mb-4",
  },
  portal: {
    label: "block text-xs font-bold text-slate-700 mb-1",
    input:
      "w-full px-3 py-2.5 border border-slate-200 rounded-xl bg-slate-50 text-base sm:text-xs focus:bg-white focus:outline-none focus:border-[#1967D2]",
    wrap: "",
  },
};

/** Shows a short inline note for ~2.5s when typed characters were rejected. */
function useBlockedNote() {
  const [note, setNote] = useState("");
  const timer = useRef(null);
  function flag(message) {
    setNote(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(""), 2500);
  }
  return [note, flag];
}

function NameInput({ id, label, value, onChange, placeholder, required, autoComplete, style, disabled }) {
  const [note, flag] = useBlockedNote();
  return (
    <div className={style.wrap}>
      <label htmlFor={id} className={style.label}>
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        disabled={disabled}
        required={required}
        autoComplete={autoComplete}
        autoCapitalize="words"
        placeholder={placeholder}
        maxLength={50}
        aria-invalid={Boolean(note)}
        aria-describedby={note ? `${id}-note` : undefined}
        className={`${style.input} ${note ? "!border-amber-400" : ""}`.trim()}
        onChange={(e) => {
          const raw = e.target.value;
          const clean = sanitizeAlphaName(raw);
          if (/[^A-Za-zÑñ\s]/.test(raw)) flag("Letters only — numbers and symbols aren't allowed.");
          onChange(clean);
        }}
      />
      {note && (
        <p id={`${id}-note`} role="status" className="mt-1 text-[11px] font-semibold text-amber-700">
          {note}
        </p>
      )}
    </div>
  );
}

/**
 * Last / First / Middle name inputs (letters only), stacked on phones, 3 columns from `sm`.
 * `value` = { firstName, middleName, lastName }; `onChange(nextValue)`.
 * `optional` makes every part optional (e.g. an unidentified found person).
 */
export function NameFields({
  value = {},
  onChange,
  idPrefix = "person",
  variant = "citizen",
  optional = false,
  labelSuffix = "",
  disabled = false,
  stacked = false,
  className = "",
}) {
  const style = STYLES[variant] || STYLES.citizen;
  const set = (key) => (v) =>
    onChange({
      firstName: value.firstName || "",
      middleName: value.middleName || "",
      lastName: value.lastName || "",
      [key]: v,
    });
  const req = !optional;
  const tag = (name, isOptional) =>
    `${name}${labelSuffix ? ` ${labelSuffix}` : ""}${isOptional ? " (optional)" : ""}`;

  return (
    <div
      className={`grid grid-cols-1 ${stacked ? (variant === "portal" ? "gap-3" : "gap-0") : "sm:grid-cols-3 gap-3"} ${className}`.trim()}
    >
      <NameInput
        id={`${idPrefix}-last`}
        label={tag("Last name", optional)}
        value={value.lastName || ""}
        onChange={set("lastName")}
        placeholder={optional ? "Leave blank if unknown" : "Ex. Dela Cruz"}
        required={req}
        autoComplete="family-name"
        style={style}
        disabled={disabled}
      />
      <NameInput
        id={`${idPrefix}-first`}
        label={tag("First name", optional)}
        value={value.firstName || ""}
        onChange={set("firstName")}
        placeholder={optional ? "Leave blank if unknown" : "Ex. Juan"}
        required={req}
        autoComplete="given-name"
        style={style}
        disabled={disabled}
      />
      <NameInput
        id={`${idPrefix}-middle`}
        label={tag("Middle name", true)}
        value={value.middleName || ""}
        onChange={set("middleName")}
        placeholder="Optional"
        required={false}
        autoComplete="additional-name"
        style={style}
        disabled={disabled}
      />
    </div>
  );
}

/** Digits-only contact number, capped at 13 digits, numeric keypad on phones. */
export function ContactInput({
  id = "contact-number",
  label = "Contact number",
  value = "",
  onChange,
  variant = "citizen",
  required = false,
  disabled = false,
  placeholder = "Ex. 09171234567",
}) {
  const style = STYLES[variant] || STYLES.citizen;
  const [note, flag] = useBlockedNote();
  const digits = String(value || "");
  return (
    <div className={style.wrap}>
      <label htmlFor={id} className={style.label}>
        {label}
        {!required && <span className="font-normal text-slate-400"> (optional)</span>}
      </label>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="tel"
        value={digits}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        aria-invalid={Boolean(note)}
        aria-describedby={`${id}-hint`}
        className={`${style.input} ${note ? "!border-amber-400" : ""}`.trim()}
        onChange={(e) => {
          const raw = e.target.value;
          if (/\D/.test(raw)) flag("Numbers only.");
          else if (raw.length > CONTACT_MAX_DIGITS) flag(`Maximum of ${CONTACT_MAX_DIGITS} digits.`);
          onChange(sanitizeContactDigits(raw));
        }}
      />
      <p
        id={`${id}-hint`}
        role={note ? "status" : undefined}
        className={`mt-1 text-[11px] ${note ? "font-semibold text-amber-700" : "text-slate-400"}`}
      >
        {note || `${digits.length}/${CONTACT_MAX_DIGITS} digits · numbers only`}
      </p>
    </div>
  );
}
