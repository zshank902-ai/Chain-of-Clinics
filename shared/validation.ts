import { formatLocalDate, isValidLocalDate } from "./date-utils";

export const PERSON_NAME_ERROR =
  "Name must contain only letters (no numbers or special symbols).";
export const PHONE_DIGITS_ERROR =
  "Phone number must contain only numbers (10 to 15 digits).";
export const DOB_RANGE_ERROR =
  "Date of birth must be a valid past date (1900-01-01 to today).";
export const SPECIALTY_ERROR =
  "Specialty must contain only letters (no numbers or symbols).";
export const PASSWORD_ERROR =
  "Password must be 8 to 128 characters and cannot be blank spaces.";

/** Removes numbers and disallowed punctuation while typing a person's name. */
export function sanitizePersonNameInput(value: string): string {
  return value.replace(/[^\p{L}\s'.-]/gu, "").slice(0, 80);
}

/** Removes all non-numeric characters while typing a phone number. */
export function sanitizePhoneInput(value: string): string {
  return value.replace(/\D/g, "").slice(0, 15);
}

/** Removes numbers and disallowed punctuation while typing a medical specialty. */
export function sanitizeSpecialtyInput(value: string): string {
  return value.replace(/[^\p{L}\s&/,-]/gu, "").slice(0, 80);
}

/** Validates a person name: 2-80 chars, at least 2 letters, no digits. */
export function isValidPersonName(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 2 || trimmed.length > 80) return false;
  if (/\d/.test(trimmed)) return false;
  if (!/^[\p{L}][\p{L}\s'.-]*[\p{L}.]$/u.test(trimmed)) return false;
  const letters = trimmed.match(/\p{L}/gu) ?? [];
  return letters.length >= 2;
}

/** Validates a medical specialty name: 2-80 chars, at least 2 letters, no digits. */
export function isValidSpecialtyName(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 2 || trimmed.length > 80) return false;
  if (/\d/.test(trimmed)) return false;
  if (!/^[\p{L}][\p{L}\s&/,-]*[\p{L}]$/u.test(trimmed)) return false;
  const letters = trimmed.match(/\p{L}/gu) ?? [];
  return letters.length >= 2;
}

/** Validates a strictly numeric phone number (10 to 15 digits). */
export function isValidPhoneDigits(value: string): boolean {
  return /^\d{10,15}$/.test(value.trim());
}

/** Validates legacy-formatted CSV phone strings without letters (10 to 15 digits). */
export function isValidCsvPhone(value: string): boolean {
  const trimmed = value.trim();
  if (/[A-Za-z]/.test(trimmed)) return false;
  if (!/^[\d\s()+.-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

/** Validates an optional birth date between 1900-01-01 and today's local date. */
export function isValidDateOfBirth(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  if (trimmed === "") return true;
  if (!isValidLocalDate(trimmed)) return false;
  if (trimmed < "1900-01-01") return false;
  return trimmed <= formatLocalDate(new Date());
}

/** Validates password length (8-128) and rejects whitespace-only strings. */
export function isValidPasswordInput(value: string): boolean {
  return value.length >= 8 && value.length <= 128 && value.trim().length >= 8;
}
