export const ROLES = {
  ADMIN: "ADMIN",
  FRONT_DESK: "FRONT_DESK",
  DOCTOR: "DOCTOR",
  PATIENT: "PATIENT",
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ROLE_HOME_PATH: Record<Role, string> = {
  ADMIN: "/admin",
  FRONT_DESK: "/desk",
  DOCTOR: "/doctor",
  PATIENT: "/my-appointments",
};

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Chain Administrator",
  FRONT_DESK: "Front Desk",
  DOCTOR: "Physician",
  PATIENT: "Patient",
};

export const APPOINTMENT_STATUSES = {
  BOOKED: "BOOKED",
  CHECKED_IN: "CHECKED_IN",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
  NO_SHOW: "NO_SHOW",
  RESCHEDULED: "RESCHEDULED",
} as const;

export type AppointmentStatus =
  (typeof APPOINTMENT_STATUSES)[keyof typeof APPOINTMENT_STATUSES];

export const APPOINTMENT_SOURCES = {
  ONLINE: "ONLINE",
  PHONE: "PHONE",
  WALK_IN: "WALK_IN",
} as const;

export type AppointmentSource =
  (typeof APPOINTMENT_SOURCES)[keyof typeof APPOINTMENT_SOURCES];

export const MAX_RESCHEDULES_PER_APPOINTMENT = 1;

/** Returns whether an active appointment is still eligible for its single allowed reschedule. */
export function canRescheduleAppointment(appt: {
  status: string;
  rescheduleCount?: number;
  rescheduledFromId?: string | null;
}): boolean {
  if (!["BOOKED", "CHECKED_IN"].includes(appt.status)) {
    return false;
  }
  if ((appt.rescheduleCount ?? 0) >= MAX_RESCHEDULES_PER_APPOINTMENT) {
    return false;
  }
  if (appt.rescheduledFromId) {
    return false;
  }
  return true;
}

export interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  role: Role;
  clinicId: string | null;
  doctorId: string | null;
  patientId: string | null;
}
