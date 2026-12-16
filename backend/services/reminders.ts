import { addDays, formatDisplayDate, formatDisplayTime, formatLocalDate, parseLocalDate, timeToMinutes } from "@shared/date-utils";
import { prisma } from "./db";
import { isSmtpConfigured, sendEmailNotification } from "./mailer";

export type ReminderWindow = "24H" | "2H";
export type ReminderChannel = "SMS" | "EMAIL";

export function computeAppointmentTimestamp(dateStr: string, timeStr: string): Date {
  const base = parseLocalDate(dateStr);
  const mins = timeToMinutes(timeStr);
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    Math.floor(mins / 60),
    mins % 60,
    0,
    0
  );
}

/**
 * Classifies whether an upcoming appointment is due for a 2H or 24H reminder.
 * Uses local wall-clock time consistently with clinic schedules.
 */
export function classifyDueReminderWindow(
  appointmentDate: string,
  startTime: string,
  now = new Date()
): ReminderWindow | null {
  const apptAt = computeAppointmentTimestamp(appointmentDate, startTime);
  const diffMs = apptAt.getTime() - now.getTime();
  if (diffMs < 0) return null;
  const twoHalfHoursMs = 2.5 * 60 * 60 * 1000;
  const twentySixHoursMs = 26 * 60 * 60 * 1000;
  if (diffMs <= twoHalfHoursMs) return "2H";
  if (diffMs <= twentySixHoursMs) return "24H";
  return null;
}

function buildReminderCopy(params: {
  patientName: string;
  doctorName: string;
  clinicName: string;
  appointmentDate: string;
  startTime: string;
  bookingCode: string;
  windowType: ReminderWindow;
}): { subject: string; text: string } {
  const displayDate = formatDisplayDate(params.appointmentDate);
  const displayTime = formatDisplayTime(params.startTime);
  const lead = params.windowType === "2H" ? "in 2 hours" : "within 24 hours";
  const subject = `Meridian Clinics Reminder (${params.windowType}): ${displayDate} at ${displayTime} [${params.bookingCode}]`;
  const text = [
    `Hello ${params.patientName},`,
    "",
    `This is a reminder for your upcoming clinic visit (${lead}):`,
    `- Physician: ${params.doctorName}`,
    `- Branch: ${params.clinicName}`,
    `- Date & Time: ${displayDate} at ${displayTime}`,
    `- Booking Code: ${params.bookingCode}`,
    "",
    `Confirm, reschedule, or cancel anytime at /my-appointments or /manage?code=${params.bookingCode}.`,
  ].join("\n");

  return { subject, text };
}

export async function dispatchReminderBatch(params: {
  channel: ReminderChannel;
  windowType: ReminderWindow;
}) {
  const todayStr = formatLocalDate(new Date());
  const targets = await prisma.appointment.findMany({
    where: {
      appointmentDate: { gte: todayStr },
      status: "BOOKED",
      reminderStatus: { in: ["NONE", "SCHEDULED"] },
    },
    include: {
      clinic: true,
      doctor: true,
      patient: true,
    },
    take: 100,
  });

  if (targets.length === 0) {
    return {
      sentCount: 0,
      smtpDeliveredCount: 0,
      failedCount: 0,
      message: "No pending upcoming reminders to send.",
    };
  }

  return sendTargetsWithOptionalSmtp({
    targets: targets.map((t) => ({ appointment: t, windowType: params.windowType })),
    channel: params.channel,
    label: `${params.channel} (${params.windowType})`,
  });
}

export async function runAutomatedDueReminders(params?: {
  preferredChannel?: "AUTO" | ReminderChannel;
}) {
  const now = new Date();
  const todayStr = formatLocalDate(now);
  const twoDaysOutStr = formatLocalDate(addDays(now, 2));
  const smtpReady = isSmtpConfigured();
  const channel: ReminderChannel =
    params?.preferredChannel && params.preferredChannel !== "AUTO"
      ? params.preferredChannel
      : smtpReady
      ? "EMAIL"
      : "SMS";

  const candidates = await prisma.appointment.findMany({
    where: {
      appointmentDate: { gte: todayStr, lte: twoDaysOutStr },
      status: "BOOKED",
      reminderStatus: { not: "CONFIRMED" },
    },
    include: {
      clinic: true,
      doctor: true,
      patient: true,
      reminderLogs: {
        where: { status: { in: ["SENT", "CONFIRMED"] } },
        select: { windowType: true, status: true },
      },
    },
    orderBy: [{ appointmentDate: "asc" }, { startTime: "asc" }],
    take: 150,
  });

  const dueTargets: Array<{
    appointment: (typeof candidates)[number];
    windowType: ReminderWindow;
  }> = [];

  for (const appt of candidates) {
    const dueWindow = classifyDueReminderWindow(
      appt.appointmentDate,
      appt.startTime,
      now
    );
    if (!dueWindow) continue;
    const alreadySentForWindow = appt.reminderLogs.some(
      (log) => log.windowType === dueWindow
    );
    if (alreadySentForWindow) continue;
    dueTargets.push({ appointment: appt, windowType: dueWindow });
  }

  if (dueTargets.length === 0) {
    return {
      sentCount: 0,
      smtpDeliveredCount: 0,
      failedCount: 0,
      due24h: 0,
      due2h: 0,
      message: "No appointments currently fall inside the 24h or 2h due reminder windows.",
    };
  }

  const due24h = dueTargets.filter((t) => t.windowType === "24H").length;
  const due2h = dueTargets.filter((t) => t.windowType === "2H").length;

  const result = await sendTargetsWithOptionalSmtp({
    targets: dueTargets,
    channel,
    label: `automated ${channel} (24H: ${due24h}, 2H: ${due2h})`,
  });

  return { ...result, due24h, due2h };
}

async function sendTargetsWithOptionalSmtp(params: {
  targets: Array<{
    appointment: {
      id: string;
      bookingCode: string;
      appointmentDate: string;
      startTime: string;
      reminderStatus: string;
      clinic: { name: string };
      doctor: { name: string };
      patient: { fullName: string; email: string };
    };
    windowType: ReminderWindow;
  }>;
  channel: ReminderChannel;
  label: string;
}) {
  const now = new Date();
  const smtpReady = params.channel === "EMAIL" && isSmtpConfigured();
  let smtpDeliveredCount = 0;
  let failedCount = 0;
  const succeededIds: string[] = [];
  const logRows: Array<{
    appointmentId: string;
    channel: string;
    windowType: string;
    status: string;
    messagePreview: string;
    sentAt: Date | null;
  }> = [];

  for (const item of params.targets) {
    const t = item.appointment;
    const copy = buildReminderCopy({
      patientName: t.patient.fullName,
      doctorName: t.doctor.name,
      clinicName: t.clinic.name,
      appointmentDate: t.appointmentDate,
      startTime: t.startTime,
      bookingCode: t.bookingCode,
      windowType: item.windowType,
    });

    if (smtpReady && t.patient.email && !t.patient.email.endsWith(".local")) {
      const delivery = await sendEmailNotification({
        to: t.patient.email,
        subject: copy.subject,
        text: copy.text,
      });
      if (delivery.delivered) {
        smtpDeliveredCount++;
        succeededIds.push(t.id);
        logRows.push({
          appointmentId: t.id,
          channel: "EMAIL",
          windowType: item.windowType,
          status: "SENT",
          messagePreview: `[SMTP Email -> ${t.patient.email}] ${copy.subject}`,
          sentAt: now,
        });
      } else {
        failedCount++;
        logRows.push({
          appointmentId: t.id,
          channel: "EMAIL",
          windowType: item.windowType,
          status: "FAILED",
          messagePreview: `[SMTP Failed -> ${t.patient.email}] ${delivery.error ?? "Delivery failed"}`,
          sentAt: null,
        });
      }
    } else {
      succeededIds.push(t.id);
      const prefix =
        params.channel === "EMAIL" && smtpReady
          ? "[Simulated EMAIL (.local address)]"
          : `[Simulated ${params.channel}]`;
      logRows.push({
        appointmentId: t.id,
        channel: params.channel,
        windowType: item.windowType,
        status: "SENT",
        messagePreview: `${prefix} Hi ${t.patient.fullName}, reminder for ${t.doctor.name} at ${t.clinic.name} on ${t.appointmentDate} at ${t.startTime}. Code: ${t.bookingCode}`,
        sentAt: now,
      });
    }
  }

  await prisma.$transaction(async (tx) => {
    if (succeededIds.length > 0) {
      await tx.appointment.updateMany({
        where: {
          id: { in: succeededIds },
          reminderStatus: { in: ["NONE", "SCHEDULED"] },
        },
        data: { reminderStatus: "SENT" },
      });
    }

    if (logRows.length > 0) {
      await tx.reminderLog.createMany({ data: logRows });
    }
  });

  const sentCount = succeededIds.length;
  const smtpNote = smtpDeliveredCount > 0 ? ` (${smtpDeliveredCount} delivered via SMTP)` : "";
  const failNote = failedCount > 0 ? ` (${failedCount} failed)` : "";

  return {
    sentCount,
    smtpDeliveredCount,
    failedCount,
    message: `Processed ${sentCount} ${params.label} reminders${smtpNote}${failNote}.`,
  };
}

export async function getReminderDashboardData() {
  const now = new Date();
  const todayStr = formatLocalDate(now);

  const [upcomingAppointments, statusGroups, logs] = await Promise.all([
    prisma.appointment.findMany({
      where: {
        appointmentDate: { gte: todayStr },
        status: "BOOKED",
      },
      include: {
        clinic: { select: { name: true } },
        doctor: { select: { name: true, specialty: true } },
        patient: { select: { fullName: true, phone: true, email: true } },
        reminderLogs: {
          where: { status: { in: ["SENT", "CONFIRMED"] } },
          select: { windowType: true },
        },
      },
      orderBy: [{ appointmentDate: "asc" }, { startTime: "asc" }],
      take: 200,
    }),
    prisma.appointment.groupBy({
      by: ["reminderStatus"],
      where: {
        appointmentDate: { gte: todayStr },
        status: "BOOKED",
      },
      _count: { _all: true },
    }),
    prisma.reminderLog.findMany({
      include: {
        appointment: {
          select: {
            bookingCode: true,
            appointmentDate: true,
            startTime: true,
            patient: { select: { fullName: true } },
            clinic: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  const countByStatus = new Map(
    statusGroups.map((g) => [g.reminderStatus, g._count._all])
  );
  const totalUpcoming = statusGroups.reduce((sum, g) => sum + g._count._all, 0);
  const pendingSend =
    (countByStatus.get("NONE") ?? 0) + (countByStatus.get("SCHEDULED") ?? 0);
  const sent = countByStatus.get("SENT") ?? 0;
  const confirmed = countByStatus.get("CONFIRMED") ?? 0;

  let due24h = 0;
  let due2h = 0;
  for (const appt of upcomingAppointments) {
    if (appt.reminderStatus === "CONFIRMED") continue;
    const w = classifyDueReminderWindow(appt.appointmentDate, appt.startTime, now);
    if (!w) continue;
    if (appt.reminderLogs.some((l) => l.windowType === w)) continue;
    if (w === "2H") due2h++;
    if (w === "24H") due24h++;
  }

  return {
    smtpConfigured: isSmtpConfigured(),
    upcomingAppointments: upcomingAppointments.map((a) => ({
      id: a.id,
      bookingCode: a.bookingCode,
      appointmentDate: a.appointmentDate,
      startTime: a.startTime,
      reminderStatus: a.reminderStatus,
      clinic: a.clinic,
      doctor: a.doctor,
      patient: a.patient,
    })),
    logs: logs.map((l) => ({
      ...l,
      sentAt: l.sentAt ? l.sentAt.toISOString() : null,
    })),
    stats: {
      totalUpcoming,
      pendingSend,
      sent,
      confirmed,
      due24h,
      due2h,
    },
  };
}
