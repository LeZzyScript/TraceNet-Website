// Shared input rules for every TraceNet form (citizen, barangay, CCPO, admin).
//   Names:   letters only (A–Z, Ñ/ñ) with single spaces between words, e.g. "Dela Cruz".
//   Contact: digits only, at most 13 digits (10–13 accepted: 09XXXXXXXXX, 639XXXXXXXXX, …).

export const CONTACT_MAX_DIGITS = 13;
export const CONTACT_MIN_DIGITS = 10;

const NAME_ALLOWED = /[^A-Za-zÑñ\s]/g;

/** Strip anything that isn't a letter or space while typing. */
export function sanitizeAlphaName(value) {
  return String(value || "")
    .replace(NAME_ALLOWED, "")
    .replace(/^\s+/, "")
    .replace(/\s{2,}/g, " ");
}

export function isValidAlphaName(value) {
  const trimmed = String(value || "").trim();
  return trimmed.length >= 2 && /^[A-Za-zÑñ]+(?:\s+[A-Za-zÑñ]+)*$/.test(trimmed);
}

/** Strip non-digits while typing and cap at 13 digits. */
export function sanitizeContactDigits(value) {
  return String(value || "")
    .replace(/\D/g, "")
    .slice(0, CONTACT_MAX_DIGITS);
}

export function isValidContactDigits(value) {
  const digits = String(value || "").trim();
  return new RegExp(`^\\d{${CONTACT_MIN_DIGITS},${CONTACT_MAX_DIGITS}}$`).test(digits);
}

export const EMPTY_NAME = Object.freeze({ firstName: "", middleName: "", lastName: "" });

/** "Juan", "Santos", "Dela Cruz" -> "Juan Santos Dela Cruz" (first middle last). */
export function composeFullName(parts = {}) {
  return [parts.firstName, parts.middleName, parts.lastName]
    .map((p) => String(p || "").trim())
    .filter(Boolean)
    .join(" ");
}

/** Best-effort split of a legacy single "name" field into parts. */
export function splitFullName(name = "") {
  const tokens = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { ...EMPTY_NAME };
  if (tokens.length === 1) return { firstName: tokens[0], middleName: "", lastName: "" };
  if (tokens.length === 2) return { firstName: tokens[0], middleName: "", lastName: tokens[1] };
  return {
    firstName: tokens[0],
    middleName: tokens.slice(1, -1).join(" "),
    lastName: tokens[tokens.length - 1],
  };
}

/** Name parts stored on a profile, falling back to splitting a legacy `name`. */
export function nameParts(profile = {}) {
  if (profile?.firstName || profile?.lastName) {
    return {
      firstName: profile.firstName || "",
      middleName: profile.middleName || "",
      lastName: profile.lastName || "",
    };
  }
  return splitFullName(profile?.name || "");
}

/**
 * Validate First / Middle / Last. Returns "" when valid, otherwise a user-facing message.
 *   required (default): first + last required, middle optional.
 *   required: false   : all blank is OK, otherwise first + last required.
 *   partial: true     : nothing required; any part that IS filled must be letters only
 *                       (e.g. a found person whose first name alone is known).
 */
export function validateNameParts(parts = {}, { required = true, partial = false, label = "" } = {}) {
  const first = String(parts.firstName || "").trim();
  const middle = String(parts.middleName || "").trim();
  const last = String(parts.lastName || "").trim();
  const part = (name) => (label ? `${label} ${name}` : name.charAt(0).toUpperCase() + name.slice(1));
  const bad = (value, name) =>
    value && !isValidAlphaName(value) ? `${part(name)} must be letters only (at least 2).` : "";

  if (!partial) {
    if (!required && !first && !middle && !last) return "";
    const whose = !label || label.toLowerCase() === "your" ? "your" : `the ${label}`;
    if (!first || !last) return `Please enter ${whose} first name and last name.`;
  }
  return bad(first, "first name") || bad(last, "last name") || bad(middle, "middle name");
}

/** Validate a contact number. Returns "" when valid, otherwise a user-facing message. */
export function validateContact(value, { required = true, label = "Contact number" } = {}) {
  const digits = String(value || "").trim();
  if (!digits) return required ? `${label} is required.` : "";
  if (!/^\d+$/.test(digits)) return `${label} must contain numbers only.`;
  if (!isValidContactDigits(digits)) {
    return `${label} must be ${CONTACT_MIN_DIGITS}–${CONTACT_MAX_DIGITS} digits (numbers only).`;
  }
  return "";
}

export const AGE_MIN = 1;
export const AGE_MAX = 100;

export function sanitizeAgeInput(value) {
  const digits = String(value || "").replace(/\D/g, "").replace(/^0+/, "");
  if (!digits) return "";
  const num = Number(digits);
  if (num > AGE_MAX) return String(AGE_MAX);
  return String(num);
}

export function validateAge(value, { required = true, label = "Age" } = {}) {
  const raw = String(value ?? "").trim();
  if (!raw) return required ? `${label} is required.` : "";
  if (!/^\d+$/.test(raw)) return `${label} must be a whole number between ${AGE_MIN} and ${AGE_MAX}.`;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < AGE_MIN || num > AGE_MAX) {
    return `${label} must be a whole number between ${AGE_MIN} and ${AGE_MAX}.`;
  }
  return "";
}
