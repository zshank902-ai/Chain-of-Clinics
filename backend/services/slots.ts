import { prisma } from "./db";
import {
  formatLocalDate,
  generateTimeSlots,
  getCurrentHHMM,
  getDayOfWeek,
  intervalsOverlap,
} from "@shared/date-utils";

export interface SlotItem {
  startTime: string;
  endTime: string;
}

export interface DoctorAvailability {
  doctorId: string;
  doctorName: string;
  specialty: string;
  bio: string;
  slotDurationMin: number;
  clinicId: string;
  clinicCode: string;
  clinicName: string;
  clinicAddress: string;
  date: string;
  availableSlots: SlotItem[];
  bookedCount: number;
  totalShiftSlots: number;
}

export interface AvailabilityQuery {
  date: string;
  clinicId?: string;
  doctorId?: string;
  specialty?: string;
  includePastToday?: boolean;
}

export async function getAvailableSlots(
  query: AvailabilityQuery
): Promise<DoctorAvailability[]> {
  const dow = getDayOfWeek(query.date);
  const todayStr = formatLocalDate(new Date());
  const isToday = query.date === todayStr;
  const nowHHMM = isToday && !query.includePastToday ? getCurrentHHMM() : null;

  const schedules = await prisma.doctorSchedule.findMany({
    where: {
      dayOfWeek: dow,
      isActive: true,
      ...(query.clinicId ? { clinicId: query.clinicId } : {}),
      ...(query.doctorId ? { doctorId: query.doctorId } : {}),
      clinic: { isActive: true },
      doctor: {
        isActive: true,
        ...(query.specialty ? { specialty: query.specialty } : {}),
      },
    },
    include: {
      clinic: true,
      doctor: true,
    },
    orderBy: [{ clinic: { code: "asc" } }, { doctor: { name: "asc" } }],
  });

  if (schedules.length === 0) {
    return [];
  }

  const doctorIds = Array.from(new Set(schedules.map((s) => s.doctorId)));
  const activeAppointments = await prisma.appointment.findMany({
    where: {
      appointmentDate: query.date,
      doctorId: { in: doctorIds },
      status: { notIn: ["CANCELLED", "RESCHEDULED"] },
    },
    select: {
      doctorId: true,
      clinicId: true,
      startTime: true,
      endTime: true,
    },
  });

  const bookedByDoctor = new Map<
    string,
    Array<{ clinicId: string; startTime: string; endTime: string }>
  >();
  for (const appt of activeAppointments) {
    let list = bookedByDoctor.get(appt.doctorId);
    if (!list) {
      list = [];
      bookedByDoctor.set(appt.doctorId, list);
    }
    list.push({
      clinicId: appt.clinicId,
      startTime: appt.startTime,
      endTime: appt.endTime,
    });
  }

  return schedules.map((sched) => {
    const allSlots = generateTimeSlots(
      sched.startTime,
      sched.endTime,
      sched.doctor.slotDurationMin
    );
    const booked = bookedByDoctor.get(sched.doctorId) ?? [];
    const openSlots = allSlots.filter((slot) => {
      if (
        booked.some((appt) =>
          intervalsOverlap(slot.startTime, slot.endTime, appt.startTime, appt.endTime)
        )
      ) {
        return false;
      }
      if (nowHHMM && slot.startTime < nowHHMM) return false;
      return true;
    });
    const shiftBookedCount = booked.filter(
      (appt) =>
        appt.clinicId === sched.clinicId &&
        intervalsOverlap(sched.startTime, sched.endTime, appt.startTime, appt.endTime)
    ).length;

    return {
      doctorId: sched.doctor.id,
      doctorName: sched.doctor.name,
      specialty: sched.doctor.specialty,
      bio: sched.doctor.bio,
      slotDurationMin: sched.doctor.slotDurationMin,
      clinicId: sched.clinic.id,
      clinicCode: sched.clinic.code,
      clinicName: sched.clinic.name,
      clinicAddress: sched.clinic.address,
      date: query.date,
      availableSlots: openSlots,
      bookedCount: shiftBookedCount,
      totalShiftSlots: allSlots.length,
    };
  });
}

export async function findCrossClinicAlternatives(params: {
  date: string;
  specialty?: string;
  excludeClinicId?: string;
  excludeDoctorId?: string;
  limit?: number;
}): Promise<DoctorAvailability[]> {
  const allOnDate = await getAvailableSlots({
    date: params.date,
    specialty: params.specialty,
  });
  const withSlots = allOnDate.filter(
    (doc) =>
      doc.availableSlots.length > 0 &&
      doc.doctorId !== params.excludeDoctorId &&
      (params.excludeClinicId ? doc.clinicId !== params.excludeClinicId : true)
  );

  withSlots.sort((a, b) =>
    (a.availableSlots[0]?.startTime ?? "99:99").localeCompare(
      b.availableSlots[0]?.startTime ?? "99:99"
    )
  );

  return withSlots.slice(0, params.limit ?? 5);
}
