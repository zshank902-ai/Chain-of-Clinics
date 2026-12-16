-- Re-create anti-double-booking partial unique index after Appointment table redefinition
CREATE UNIQUE INDEX IF NOT EXISTS "idx_active_doctor_slot"
  ON "Appointment"("doctorId", "appointmentDate", "startTime")
  WHERE "status" NOT IN ('CANCELLED', 'RESCHEDULED');
