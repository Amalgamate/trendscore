-- Relief covers: a dated substitution of one teacher for another on a timetable
-- schedule slot. Replays must be idempotent (the CI drift gate applies all
-- migrations twice), hence IF NOT EXISTS on every object.
CREATE TABLE IF NOT EXISTS "relief_covers" (
  "id" TEXT NOT NULL,
  "scheduleId" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "reliefTeacherId" TEXT NOT NULL,
  "reason" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "relief_covers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "relief_covers_scheduleId_date_key" ON "relief_covers"("scheduleId", "date");
CREATE INDEX IF NOT EXISTS "relief_covers_reliefTeacherId_date_idx" ON "relief_covers"("reliefTeacherId", "date");
