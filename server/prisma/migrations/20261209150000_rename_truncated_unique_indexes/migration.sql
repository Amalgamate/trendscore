-- Renames three unique indexes to the names schema.prisma now generates.
--
-- The constraints are identical; only the identifier differs. Production still
-- carries the truncated names, so `migrate diff` reports them as missing. Left
-- alone, a future `migrate reset` would silently rename them and any script or
-- runbook that refers to the old name would break.
--
-- Renaming rather than dropping and recreating keeps the index build-free and
-- cannot fail on duplicate data. Each step checks that the old name exists and
-- the new one does not, so the migration is a no-op wherever either state is
-- already in place.

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'learner_pathway_selection_items_selectionId_officialLearningArea')
       AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'learner_pathway_selection_items_selectionId_officialLearnin_key') THEN
        ALTER INDEX "learner_pathway_selection_items_selectionId_officialLearningArea"
            RENAME TO "learner_pathway_selection_items_selectionId_officialLearnin_key";
    END IF;
END $$;

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'school_learning_area_offerings_schoolId_officialLearningAreaId_')
       AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'school_learning_area_offerings_schoolId_officialLearningAre_key') THEN
        ALTER INDEX "school_learning_area_offerings_schoolId_officialLearningAreaId_"
            RENAME TO "school_learning_area_offerings_schoolId_officialLearningAre_key";
    END IF;
END $$;

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'subject_combination_rule_items_ruleId_officialLearningAreaId_ke')
       AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'subject_combination_rule_items_ruleId_officialLearningAreaI_key') THEN
        ALTER INDEX "subject_combination_rule_items_ruleId_officialLearningAreaId_ke"
            RENAME TO "subject_combination_rule_items_ruleId_officialLearningAreaI_key";
    END IF;
END $$;
