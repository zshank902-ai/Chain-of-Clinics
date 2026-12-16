import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUniqueConstraintError } from "@backend/services/appointments";
import { requireAuth } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import {
  isValidLocalDate,
  isValidTime24,
  minutesToTime,
  timeToMinutes,
} from "@shared/date-utils";
import { ROLES } from "@shared/types";
import {
  csvPhoneSchema,
  dobSchema,
  emailSchema,
  personNameSchema,
} from "@backend/services/validation-schemas";

const patientRowSchema = z.object({
  fullName: personNameSchema,
  phone: csvPhoneSchema,
  email: emailSchema,
  dateOfBirth: dobSchema,
});

const historyRowSchema = z.object({
  clinicCode: z.string().trim().min(2),
  doctorEmail: emailSchema,
  patientName: personNameSchema,
  patientEmail: emailSchema,
  patientPhone: csvPhoneSchema,
  appointmentDate: z
    .string()
    .trim()
    .refine(isValidLocalDate, "Invalid appointmentDate"),
  startTime: z.string().trim().refine(isValidTime24, "Invalid startTime"),
  status: z.enum(["BOOKED", "COMPLETED", "NO_SHOW", "CANCELLED"]).default("COMPLETED"),
  source: z.enum(["ONLINE", "PHONE", "WALK_IN"]).default("PHONE"),
  reason: z.string().trim().optional().default("Imported legacy visit"),
  cancellationReason: z.string().trim().optional().default(""),
});

const importRequestSchema = z.object({
  type: z.enum(["PATIENTS", "HISTORY"]),
  fileName: z.string().trim().min(1).max(160),
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(500),
});

export async function GET() {
  const auth = await requireAuth([ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const batches = await prisma.importBatch.findMany({
    include: {
      uploadedBy: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 25,
  });

  return NextResponse.json({ batches });
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth([ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = importRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid CSV import payload" },
      { status: 400 }
    );
  }

  const { type, fileName, rows } = parsed.data;
  let insertedRows = 0;
  let skippedRows = 0;
  const errors: string[] = [];

  if (type === "PATIENTS") {
    const parsedPatients = rows.map((row) => patientRowSchema.safeParse(row));
    const candidateEmails = Array.from(
      new Set(
        parsedPatients
          .filter((r) => r.success)
          .map((r) => r.data.email.toLowerCase())
      )
    );
    const existingPatients =
      candidateEmails.length > 0
        ? await prisma.patient.findMany({
            where: { email: { in: candidateEmails } },
            select: { email: true },
          })
        : [];
    const seenEmails = new Set(existingPatients.map((p) => p.email.toLowerCase()));

    for (let i = 0; i < rows.length; i++) {
      const check = parsedPatients[i];
      if (!check.success) {
        skippedRows++;
        errors.push(`Row ${i + 1}: ${check.error.issues[0]?.message ?? "invalid fields"}`);
        continue;
      }

      const email = check.data.email.toLowerCase();
      if (seenEmails.has(email)) {
        skippedRows++;
        errors.push(`Row ${i + 1}: patient ${email} already exists`);
        continue;
      }

      try {
        await prisma.patient.create({
          data: {
            fullName: check.data.fullName,
            phone: check.data.phone,
            email,
            dateOfBirth: check.data.dateOfBirth || null,
            source: "IMPORTED",
          },
        });
        seenEmails.add(email);
        insertedRows++;
      } catch {
        skippedRows++;
        errors.push(`Row ${i + 1}: failed to insert patient ${email}`);
      }
    }
  } else {
    const parsedHistory = rows.map((row) => historyRowSchema.safeParse(row));
    const candidateEmails = Array.from(
      new Set(
        parsedHistory
          .filter((r) => r.success)
          .map((r) => r.data.patientEmail.toLowerCase())
      )
    );

    const [clinics, doctorUsers, existingPatients] = await Promise.all([
      prisma.clinic.findMany(),
      prisma.user.findMany({
        where: { role: "DOCTOR", doctorId: { not: null } },
        include: { doctor: true },
      }),
      candidateEmails.length > 0
        ? prisma.patient.findMany({
            where: { email: { in: candidateEmails } },
          })
        : Promise.resolve([]),
    ]);

    const clinicByCode = new Map(clinics.map((c) => [c.code.toUpperCase(), c]));
    const doctorByEmail = new Map(
      doctorUsers
        .filter((u) => u.doctor)
        .map((u) => [u.email.toLowerCase(), u.doctor!])
    );
    const patientByEmail = new Map(
      existingPatients.map((p) => [p.email.toLowerCase(), p])
    );

    for (let i = 0; i < rows.length; i++) {
      const check = parsedHistory[i];
      if (!check.success) {
        skippedRows++;
        errors.push(`Row ${i + 1}: ${check.error.issues[0]?.message ?? "invalid fields"}`);
        continue;
      }

      const row = check.data;
      const clinic = clinicByCode.get(row.clinicCode.toUpperCase());
      const doctor = doctorByEmail.get(row.doctorEmail.toLowerCase());
      if (!clinic || !doctor) {
        skippedRows++;
        errors.push(
          `Row ${i + 1}: unknown clinicCode (${row.clinicCode}) or doctorEmail (${row.doctorEmail})`
        );
        continue;
      }

      const endMinutes = timeToMinutes(row.startTime) + doctor.slotDurationMin;
      if (endMinutes > 24 * 60) {
        skippedRows++;
        errors.push(
          `Row ${i + 1}: startTime (${row.startTime}) exceeds 24:00 boundary`
        );
        continue;
      }

      const patientEmail = row.patientEmail.toLowerCase();
      let patient = patientByEmail.get(patientEmail);
      if (!patient) {
        try {
          patient = await prisma.patient.create({
            data: {
              fullName: row.patientName,
              email: patientEmail,
              phone: row.patientPhone,
              source: "IMPORTED",
            },
          });
          patientByEmail.set(patientEmail, patient);
        } catch {
          skippedRows++;
          errors.push(`Row ${i + 1}: failed to create patient ${patientEmail}`);
          continue;
        }
      }

      const endTime = minutesToTime(endMinutes);
      const bookingCode = `IMP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const importedAt = row.status === "COMPLETED" ? new Date() : null;

      try {
        await prisma.appointment.create({
          data: {
            bookingCode,
            clinicId: clinic.id,
            doctorId: doctor.id,
            patientId: patient.id,
            appointmentDate: row.appointmentDate,
            startTime: row.startTime,
            endTime,
            status: row.status,
            source: row.source,
            reason: row.reason || "Imported legacy visit",
            cancellationReason: row.cancellationReason || null,
            reminderStatus: "NONE",
            checkedInAt: importedAt,
            completedAt: importedAt,
          },
        });
        insertedRows++;
      } catch (err) {
        skippedRows++;
        if (isUniqueConstraintError(err)) {
          errors.push(
            `Row ${i + 1}: slot conflict for ${row.doctorEmail} on ${row.appointmentDate} ${row.startTime}`
          );
        } else {
          errors.push(
            `Row ${i + 1}: unable to import appointment for ${row.patientEmail}`
          );
        }
      }
    }
  }

  const batch = await prisma.importBatch.create({
    data: {
      uploadedById: auth.user.userId,
      type,
      fileName,
      totalRows: rows.length,
      insertedRows,
      skippedRows,
      errorSummary: errors.slice(0, 10).join(" | "),
    },
    include: {
      uploadedBy: { select: { name: true, email: true } },
    },
  });

  return NextResponse.json({ batch, errors: errors.slice(0, 20) }, { status: 201 });
}
