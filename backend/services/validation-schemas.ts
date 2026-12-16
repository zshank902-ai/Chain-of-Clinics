import { z } from "zod";
import {
  DOB_RANGE_ERROR,
  isValidCsvPhone,
  isValidDateOfBirth,
  isValidPasswordInput,
  isValidPersonName,
  isValidPhoneDigits,
  isValidSpecialtyName,
  PASSWORD_ERROR,
  PERSON_NAME_ERROR,
  PHONE_DIGITS_ERROR,
  SPECIALTY_ERROR,
} from "@shared/validation";

export const personNameSchema = z
  .string()
  .trim()
  .refine(isValidPersonName, PERSON_NAME_ERROR);

export const phoneDigitsSchema = z
  .string()
  .trim()
  .refine(isValidPhoneDigits, PHONE_DIGITS_ERROR);

export const csvPhoneSchema = z
  .string()
  .trim()
  .refine(
    isValidCsvPhone,
    "Phone number must not contain letters and must include 10 to 15 digits."
  );

export const emailSchema = z
  .string()
  .trim()
  .email("Enter a valid email address")
  .max(120, "Email address is too long");

export const dobSchema = z
  .string()
  .trim()
  .refine((v) => isValidDateOfBirth(v), DOB_RANGE_ERROR)
  .optional();

export const passwordSchema = z
  .string()
  .refine(isValidPasswordInput, PASSWORD_ERROR);

export const specialtySchema = z
  .string()
  .trim()
  .refine(isValidSpecialtyName, SPECIALTY_ERROR);
