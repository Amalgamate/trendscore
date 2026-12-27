-- Add new AchievementType enum values for the full XP lifecycle.
--
-- Repeatable types (one record per event):
--   LESSON_COMPLETED  — every lesson completion
--   QUIZ_PASSED       — every passed quiz attempt
--   DAILY_LOGIN       — first login of the day
--
-- Once-only milestone types:
--   FIRST_UPLOAD      — first marketplace resource listing
--   FIRST_PURCHASE    — first marketplace purchase completion
--   PROFILE_COMPLETE  — learner profile filled in
--   FIRST_ENROLMENT   — first course enrolment (not re-enrolment)
--
-- PostgreSQL requires each ALTER TYPE … ADD VALUE to be a separate statement
-- outside a transaction (or the enum already exist, in which case it's a no-op).

ALTER TYPE "AchievementType" ADD VALUE IF NOT EXISTS 'LESSON_COMPLETED';
ALTER TYPE "AchievementType" ADD VALUE IF NOT EXISTS 'QUIZ_PASSED';
ALTER TYPE "AchievementType" ADD VALUE IF NOT EXISTS 'DAILY_LOGIN';
ALTER TYPE "AchievementType" ADD VALUE IF NOT EXISTS 'FIRST_UPLOAD';
ALTER TYPE "AchievementType" ADD VALUE IF NOT EXISTS 'FIRST_PURCHASE';
ALTER TYPE "AchievementType" ADD VALUE IF NOT EXISTS 'PROFILE_COMPLETE';
ALTER TYPE "AchievementType" ADD VALUE IF NOT EXISTS 'FIRST_ENROLMENT';
