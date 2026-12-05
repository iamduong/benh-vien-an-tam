-- Tracks the amount already paid for each medical service in an appointment.
ALTER TABLE "AppointmentMedicalService"
ADD COLUMN IF NOT EXISTS "PaidAmount" integer NOT NULL DEFAULT 0;

UPDATE "AppointmentMedicalService"
SET "PaidAmount" = "Price"
WHERE "PaidAmount" = 0
  AND EXISTS (
    SELECT 1
    FROM "Appointment" appointment
    WHERE appointment."Uuid" = "AppointmentMedicalService"."AppointmentUuid"
      AND appointment."IsPaid" = true
  );
