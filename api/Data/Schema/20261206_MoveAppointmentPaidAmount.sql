-- PaidAmount belongs to the appointment deposit, not to an individual service.
ALTER TABLE "Appointment"
ADD COLUMN IF NOT EXISTS "PaidAmount" integer NOT NULL DEFAULT 0;

UPDATE "Appointment"
SET "PaidAmount" = "TotalPrice"
WHERE "IsPaid" = true
  AND "PaidAmount" = 0;

ALTER TABLE "AppointmentMedicalService"
DROP COLUMN IF EXISTS "PaidAmount";
