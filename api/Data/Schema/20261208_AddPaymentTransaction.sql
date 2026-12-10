CREATE TABLE IF NOT EXISTS "PaymentTransaction"
(
    "Uuid" uuid NOT NULL PRIMARY KEY,
    "AppointmentUuid" uuid NULL,
    "PrescriptionUuid" uuid NULL,
    "Method" integer NOT NULL,
    "Status" integer NOT NULL DEFAULT 0,
    "Amount" integer NOT NULL,
    "Code" varchar(120) NOT NULL,
    "ReferenceCode" varchar(160) NULL,
    "CreatedAt" timestamp without time zone NOT NULL,
    "PaidAt" timestamp without time zone NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "IX_PaymentTransaction_Code"
    ON "PaymentTransaction" ("Code");

CREATE UNIQUE INDEX IF NOT EXISTS "IX_PaymentTransaction_ReferenceCode"
    ON "PaymentTransaction" ("ReferenceCode")
    WHERE "ReferenceCode" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "IX_PaymentTransaction_AppointmentUuid"
    ON "PaymentTransaction" ("AppointmentUuid");

CREATE INDEX IF NOT EXISTS "IX_PaymentTransaction_PrescriptionUuid"
    ON "PaymentTransaction" ("PrescriptionUuid");
