import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import {
  dispatchReminderBatch,
  getReminderDashboardData,
  runAutomatedDueReminders,
} from "@backend/services/reminders";
import { ROLES } from "@shared/types";

const reminderActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("RUN_BATCH"),
    channel: z.enum(["SMS", "EMAIL"]).default("SMS"),
    windowType: z.enum(["24H", "2H"]).default("24H"),
  }),
  z.object({
    action: z.literal("RUN_DUE"),
    channel: z.enum(["AUTO", "SMS", "EMAIL"]).default("AUTO"),
  }),
  z.object({
    action: z.literal("SIMULATE_CONFIRM"),
    appointmentId: z.string().min(1),
  }),
  z.object({
    action: z.literal("SIMULATE_CANCEL"),
    appointmentId: z.string().min(1),
  }),
]);

export async function GET() {
  const auth = await requireAuth([ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const dashboard = await getReminderDashboardData();
  return NextResponse.json(dashboard);
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth([ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => ({}));
  const parsed = reminderActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid reminder action" },
      { status: 400 }
    );
  }

  if (parsed.data.action === "RUN_BATCH") {
    const result = await dispatchReminderBatch({
      channel: parsed.data.channel,
      windowType: parsed.data.windowType,
    });
    return NextResponse.json(result);
  }

  if (parsed.data.action === "RUN_DUE") {
    const result = await runAutomatedDueReminders({
      preferredChannel: parsed.data.channel,
    });
    return NextResponse.json(result);
  }

  if (parsed.data.action === "SIMULATE_CONFIRM") {
    const appt = await prisma.appointment.findUnique({
      where: { id: parsed.data.appointmentId },
      include: { patient: true, clinic: true, doctor: true },
    });
    if (!appt) {
      return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
    }
    if (appt.status !== "BOOKED") {
      return NextResponse.json(
        { error: `Cannot confirm an appointment with status ${appt.status}.` },
        { status: 400 }
      );
    }

    const confirmed = await prisma.$transaction(async (tx) => {
      const claimed = await tx.appointment.updateMany({
        where: { id: appt.id, status: "BOOKED" },
        data: { reminderStatus: "CONFIRMED" },
      });
      if (claimed.count !== 1) return false;
      await tx.reminderLog.create({
        data: {
          appointmentId: appt.id,
          channel: "SMS",
          windowType: "24H",
          status: "CONFIRMED",
          messagePreview: `Patient ${appt.patient.fullName} replied CONFIRM for ${appt.bookingCode} (${appt.appointmentDate} ${appt.startTime}).`,
          sentAt: new Date(),
        },
      });
      return true;
    });

    if (!confirmed) {
      return NextResponse.json(
        { error: "Appointment status changed concurrently." },
        { status: 409 }
      );
    }

    return NextResponse.json({ ok: true });
  }

  // SIMULATE_CANCEL frees the slot automatically
  const appt = await prisma.appointment.findUnique({
    where: { id: parsed.data.appointmentId },
    include: { patient: true },
  });
  if (!appt) {
    return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
  }
  if (appt.status !== "BOOKED") {
    return NextResponse.json(
      { error: `Cannot cancel via reminder for status ${appt.status}.` },
      { status: 400 }
    );
  }

  const cancelled = await prisma.$transaction(async (tx) => {
    const claimed = await tx.appointment.updateMany({
      where: { id: appt.id, status: "BOOKED" },
      data: {
        status: "CANCELLED",
        cancellationReason: "Cancelled via pre-appointment reminder link",
      },
    });
    if (claimed.count !== 1) return false;
    await tx.reminderLog.create({
      data: {
        appointmentId: appt.id,
        channel: "SMS",
        windowType: "24H",
        status: "CANCELLED",
        messagePreview: `Patient ${appt.patient.fullName} cancelled ${appt.bookingCode} via reminder — slot released.`,
        sentAt: new Date(),
      },
    });
    return true;
  });

  if (!cancelled) {
    return NextResponse.json(
      { error: "Appointment status changed concurrently." },
      { status: 409 }
    );
  }

  return NextResponse.json({ ok: true });
}
