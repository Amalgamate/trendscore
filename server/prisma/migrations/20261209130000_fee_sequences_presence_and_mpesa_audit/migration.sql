-- The remaining model-backed tables that had no migration: the fee invoice /
-- receipt number sequence, staff geofence presence pings, termly mean grades,
-- M-Pesa callback audit rows and unmatched (unassigned) payments.
--
-- These are the last tables schema.prisma declares that the baselined database
-- did not have. All statements are guarded so this is safe to re-run and safe
-- against a database that already carries some of them. No data is touched.

-- ---------------------------------------------------------------------------
-- Enums
--
-- These were declared in schema.prisma but no earlier migration ever created
-- them. A database built purely from migrations therefore lacks them, which
-- only shows up when something first tries to use one - creating the table
-- alone is not enough, the column type has to resolve.
-- ---------------------------------------------------------------------------

DO $$ BEGIN
    CREATE TYPE "UnmatchedPaymentStatus" AS ENUM ('PENDING', 'RESOLVED', 'DISMISSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "FineReason" AS ENUM ('OVERDUE', 'DAMAGED', 'LOST');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "FineStatus" AS ENUM ('UNPAID', 'PAID', 'WAIVED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "ChangelogType" AS ENUM ('FEATURE', 'FIX', 'IMPROVEMENT', 'SECURITY');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "FeePaymentStatus" AS ENUM ('PENDING', 'PARTIAL', 'PAID', 'OVERPAID', 'VOID');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Enum values the schema relies on but no migration ever added. Production
-- carries them because they were pushed straight onto the database; a database
-- built only from migrations would reject the write.
DO $$ BEGIN
    ALTER TYPE "Grade" ADD VALUE IF NOT EXISTS 'FORM_1';
EXCEPTION WHEN undefined_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TYPE "Grade" ADD VALUE IF NOT EXISTS 'FORM_2';
EXCEPTION WHEN undefined_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TYPE "Grade" ADD VALUE IF NOT EXISTS 'FORM_3';
EXCEPTION WHEN undefined_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TYPE "Grade" ADD VALUE IF NOT EXISTS 'FORM_4';
EXCEPTION WHEN undefined_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'WAIVER';
EXCEPTION WHEN undefined_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "fee_number_sequences" (
    "id"        TEXT NOT NULL,
    "type"      TEXT NOT NULL,
    "year"      INTEGER NOT NULL,
    "nextVal"   INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fee_number_sequences_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "staff_presence_pings" (
    "id"             TEXT NOT NULL,
    "userId"         TEXT NOT NULL,
    "schoolId"       TEXT,
    "timestamp"      TIMESTAMP(3) NOT NULL,
    "latitude"       DOUBLE PRECISION,
    "longitude"      DOUBLE PRECISION,
    "accuracyMeters" DOUBLE PRECISION,
    "distanceMeters" DOUBLE PRECISION,
    "withinGeofence" BOOLEAN NOT NULL,
    "reasonCode"     TEXT,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_presence_pings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "mean_grades" (
    "id"           TEXT NOT NULL,
    "learnerId"    TEXT NOT NULL,
    "term"         "Term" NOT NULL,
    "academicYear" INTEGER NOT NULL,
    "totalPoints"  INTEGER NOT NULL,
    "meanGrade"    TEXT NOT NULL,
    "meanScore"    DOUBLE PRECISION NOT NULL,
    "position"     INTEGER,
    "outOf"        INTEGER,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mean_grades_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "mpesa_callbacks" (
    "id"            TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "rawBody"       JSONB NOT NULL,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mpesa_callbacks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "unmatched_payments" (
    "id"                TEXT NOT NULL,
    "phone"             TEXT NOT NULL,
    "amount"            DECIMAL(10,2) NOT NULL,
    "receiptNo"         TEXT NOT NULL,
    "transactionDate"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status"            "UnmatchedPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "note"              TEXT,
    "rawPayload"        JSONB NOT NULL,
    "resolvedLearnerId" TEXT,
    "resolvedInvoiceId" TEXT,
    "resolvedBy"        TEXT,
    "resolvedAt"        TIMESTAMP(3),
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3) NOT NULL,

    CONSTRAINT "unmatched_payments_pkey" PRIMARY KEY ("id")
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS "fee_number_sequences_type_year_key"
    ON "fee_number_sequences"("type", "year");

CREATE INDEX IF NOT EXISTS "staff_presence_pings_userId_timestamp_idx"
    ON "staff_presence_pings"("userId", "timestamp");
CREATE INDEX IF NOT EXISTS "staff_presence_pings_schoolId_timestamp_idx"
    ON "staff_presence_pings"("schoolId", "timestamp");

CREATE INDEX IF NOT EXISTS "mean_grades_learnerId_idx"
    ON "mean_grades"("learnerId");
CREATE UNIQUE INDEX IF NOT EXISTS "mean_grades_learnerId_term_academicYear_key"
    ON "mean_grades"("learnerId", "term", "academicYear");

CREATE UNIQUE INDEX IF NOT EXISTS "unmatched_payments_receiptNo_key"
    ON "unmatched_payments"("receiptNo");
CREATE INDEX IF NOT EXISTS "unmatched_payments_status_idx"
    ON "unmatched_payments"("status");
CREATE INDEX IF NOT EXISTS "unmatched_payments_phone_idx"
    ON "unmatched_payments"("phone");

-- ---------------------------------------------------------------------------
-- Foreign keys
-- ---------------------------------------------------------------------------

DO $$ BEGIN
    ALTER TABLE "staff_presence_pings" ADD CONSTRAINT "staff_presence_pings_schoolId_fkey"
        FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "staff_presence_pings" ADD CONSTRAINT "staff_presence_pings_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "mean_grades" ADD CONSTRAINT "mean_grades_learnerId_fkey"
        FOREIGN KEY ("learnerId") REFERENCES "learners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "mpesa_callbacks" ADD CONSTRAINT "mpesa_callbacks_transactionId_fkey"
        FOREIGN KEY ("transactionId") REFERENCES "MpesaTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
