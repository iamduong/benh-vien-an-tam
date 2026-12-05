-- WorkingHour was a free-form text field and is no longer part of a medical service.
ALTER TABLE "MedicalService"
DROP COLUMN IF EXISTS "WorkingHour";
