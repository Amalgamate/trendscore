-- Brings the local/baselined schema in line with the models that already exist
-- in schema.prisma but were never captured in a migration: the tertiary
-- (college) programme tables and the M-Pesa Daraja transaction ledger.
--
-- Every statement is guarded so this is safe to re-run and safe to apply to a
-- database that already has some or all of these objects (production does).
-- No data is modified; only missing tables, enums, indexes and FKs are added.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

DO $$ BEGIN
    CREATE TYPE "TertiaryLevel" AS ENUM ('CERTIFICATE', 'DIPLOMA', 'DEGREE', 'POSTGRADUATE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "MpesaStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "MpesaTransactionType" AS ENUM ('COLLECTION', 'PAYOUT');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "TertiaryDepartment" (
    "id"          TEXT NOT NULL,
    "schoolId"    TEXT NOT NULL,
    "code"        TEXT NOT NULL,
    "name"        TEXT NOT NULL,
    "headOfDept"  TEXT,
    "description" TEXT,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TertiaryDepartment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "TertiaryProgram" (
    "id"            TEXT NOT NULL,
    "schoolId"      TEXT NOT NULL,
    "code"          TEXT NOT NULL,
    "name"          TEXT NOT NULL,
    "level"         "TertiaryLevel" NOT NULL,
    "departmentId"  TEXT NOT NULL,
    "durationYears" INTEGER NOT NULL DEFAULT 4,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"     TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TertiaryProgram_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "TertiaryUnit" (
    "id"           TEXT NOT NULL,
    "schoolId"     TEXT NOT NULL,
    "code"         TEXT NOT NULL,
    "name"         TEXT NOT NULL,
    "creditHours"  INTEGER NOT NULL DEFAULT 3,
    "year"         INTEGER NOT NULL,
    "semester"     INTEGER NOT NULL,
    "departmentId" TEXT NOT NULL,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TertiaryUnit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "UnitEnrollment" (
    "id"        TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "unitId"    TEXT NOT NULL,
    "semester"  INTEGER NOT NULL,
    "year"      INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UnitEnrollment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "UnitResult" (
    "id"          TEXT NOT NULL,
    "studentId"   TEXT NOT NULL,
    "unitId"      TEXT NOT NULL,
    "cats"        DOUBLE PRECISION NOT NULL,
    "exam"        DOUBLE PRECISION NOT NULL,
    "total"       DOUBLE PRECISION NOT NULL,
    "grade"       TEXT NOT NULL,
    "gradePoints" DOUBLE PRECISION NOT NULL,
    "semester"    INTEGER NOT NULL,
    "year"        INTEGER NOT NULL,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UnitResult_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "MpesaTransaction" (
    "id"                TEXT NOT NULL,
    "type"              "MpesaTransactionType" NOT NULL DEFAULT 'COLLECTION',
    "merchantRequestId" TEXT,
    "checkoutRequestId" TEXT,
    "amount"            DECIMAL(10,2) NOT NULL,
    "phoneNumber"       TEXT,
    "status"            "MpesaStatus" NOT NULL DEFAULT 'PENDING',
    "resultCode"        INTEGER,
    "resultDesc"        TEXT,
    "transactionId"     TEXT,
    "metadata"          JSONB,
    "studentId"         TEXT,
    "invoiceId"         TEXT,
    "staffId"           TEXT,
    "payrollRecordId"   TEXT,
    "externalId"        TEXT,
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MpesaTransaction_pkey" PRIMARY KEY ("id")
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS "TertiaryDepartment_code_key" ON "TertiaryDepartment"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "TertiaryProgram_code_key"    ON "TertiaryProgram"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "TertiaryUnit_code_key"       ON "TertiaryUnit"("code");

CREATE UNIQUE INDEX IF NOT EXISTS "MpesaTransaction_merchantRequestId_key" ON "MpesaTransaction"("merchantRequestId");
CREATE UNIQUE INDEX IF NOT EXISTS "MpesaTransaction_checkoutRequestId_key" ON "MpesaTransaction"("checkoutRequestId");
CREATE UNIQUE INDEX IF NOT EXISTS "MpesaTransaction_transactionId_key"     ON "MpesaTransaction"("transactionId");
CREATE UNIQUE INDEX IF NOT EXISTS "MpesaTransaction_externalId_key"        ON "MpesaTransaction"("externalId");

-- ---------------------------------------------------------------------------
-- Foreign keys
-- ---------------------------------------------------------------------------

DO $$ BEGIN
    ALTER TABLE "TertiaryDepartment" ADD CONSTRAINT "TertiaryDepartment_schoolId_fkey"
        FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "TertiaryProgram" ADD CONSTRAINT "TertiaryProgram_departmentId_fkey"
        FOREIGN KEY ("departmentId") REFERENCES "TertiaryDepartment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "TertiaryProgram" ADD CONSTRAINT "TertiaryProgram_schoolId_fkey"
        FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "TertiaryUnit" ADD CONSTRAINT "TertiaryUnit_departmentId_fkey"
        FOREIGN KEY ("departmentId") REFERENCES "TertiaryDepartment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "TertiaryUnit" ADD CONSTRAINT "TertiaryUnit_schoolId_fkey"
        FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "UnitEnrollment" ADD CONSTRAINT "UnitEnrollment_studentId_fkey"
        FOREIGN KEY ("studentId") REFERENCES "learners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "UnitEnrollment" ADD CONSTRAINT "UnitEnrollment_unitId_fkey"
        FOREIGN KEY ("unitId") REFERENCES "TertiaryUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "UnitResult" ADD CONSTRAINT "UnitResult_studentId_fkey"
        FOREIGN KEY ("studentId") REFERENCES "learners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "UnitResult" ADD CONSTRAINT "UnitResult_unitId_fkey"
        FOREIGN KEY ("unitId") REFERENCES "TertiaryUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
