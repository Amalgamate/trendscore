-- KICD national curriculum catalogue
--
-- Adds the authoritative Grade → Learning Area → Strand → Sub-strand →
-- Specific Learning Outcome hierarchy transcribed from the official KICD
-- curriculum designs, and links FormativeAssessment to it.
--
-- Additive and safe: no existing column is dropped or retyped, and the new
-- FormativeAssessment columns are nullable (legacy rows keep their free-text
-- strand / subStrand values).

-- CreateEnum
CREATE TYPE "CurriculumSourceKind" AS ENUM ('CURRICULUM_DESIGN', 'MANUAL', 'IMPORTED');

-- CreateTable
CREATE TABLE "curriculum_learning_areas" (
    "id" TEXT NOT NULL,
    "grade" "Grade" NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "sourceKind" "CurriculumSourceKind" NOT NULL DEFAULT 'CURRICULUM_DESIGN',
    "sourceDocId" TEXT,
    "sourceDriveId" TEXT,
    "sourceLabel" TEXT,
    "version" TEXT NOT NULL DEFAULT '2024',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "curriculum_learning_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "curriculum_strands" (
    "id" TEXT NOT NULL,
    "learningAreaId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "themeNumber" INTEGER NOT NULL DEFAULT 0,
    "themeName" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "sourcePage" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "curriculum_strands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "curriculum_sub_strands" (
    "id" TEXT NOT NULL,
    "strandId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lessons" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "sourcePage" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "curriculum_sub_strands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "curriculum_outcomes" (
    "id" TEXT NOT NULL,
    "subStrandId" TEXT NOT NULL,
    "letter" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "curriculum_outcomes_pkey" PRIMARY KEY ("id")
);

-- AlterTable: link formative assessments to the catalogue (nullable)
-- NOTE: the physical table is "formative_assessments" (@@map), not the model name.
ALTER TABLE "formative_assessments" ADD COLUMN "curriculumSubStrandId" TEXT;
ALTER TABLE "formative_assessments" ADD COLUMN "curriculumOutcomeIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE UNIQUE INDEX "curriculum_learning_areas_grade_slug_key" ON "curriculum_learning_areas"("grade", "slug");
CREATE INDEX "curriculum_learning_areas_grade_sortOrder_idx" ON "curriculum_learning_areas"("grade", "sortOrder");

CREATE UNIQUE INDEX "curriculum_strands_learningAreaId_number_themeNumber_key" ON "curriculum_strands"("learningAreaId", "number", "themeNumber");
CREATE INDEX "curriculum_strands_learningAreaId_sortOrder_idx" ON "curriculum_strands"("learningAreaId", "sortOrder");

CREATE UNIQUE INDEX "curriculum_sub_strands_strandId_number_key" ON "curriculum_sub_strands"("strandId", "number");
CREATE INDEX "curriculum_sub_strands_strandId_sortOrder_idx" ON "curriculum_sub_strands"("strandId", "sortOrder");

CREATE UNIQUE INDEX "curriculum_outcomes_subStrandId_letter_key" ON "curriculum_outcomes"("subStrandId", "letter");
CREATE INDEX "curriculum_outcomes_subStrandId_sortOrder_idx" ON "curriculum_outcomes"("subStrandId", "sortOrder");

CREATE INDEX "formative_assessments_curriculumSubStrandId_idx" ON "formative_assessments"("curriculumSubStrandId");

-- AddForeignKey
ALTER TABLE "curriculum_strands" ADD CONSTRAINT "curriculum_strands_learningAreaId_fkey" FOREIGN KEY ("learningAreaId") REFERENCES "curriculum_learning_areas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "curriculum_sub_strands" ADD CONSTRAINT "curriculum_sub_strands_strandId_fkey" FOREIGN KEY ("strandId") REFERENCES "curriculum_strands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "curriculum_outcomes" ADD CONSTRAINT "curriculum_outcomes_subStrandId_fkey" FOREIGN KEY ("subStrandId") REFERENCES "curriculum_sub_strands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "formative_assessments" ADD CONSTRAINT "formative_assessments_curriculumSubStrandId_fkey" FOREIGN KEY ("curriculumSubStrandId") REFERENCES "curriculum_sub_strands"("id") ON DELETE SET NULL ON UPDATE CASCADE;
