/**
 * KICD Curriculum Catalogue Routes
 *
 * Read-only endpoints for the national curriculum hierarchy. Mounted at
 * /api/curriculum.
 */

import express from 'express';
import * as curriculumController from '../controllers/curriculumController';
import { authenticate } from '../middleware/auth.middleware';
import { requireSchoolContext } from '../middleware/school.middleware';

const router = express.Router();

router.use(authenticate);
router.use(requireSchoolContext);

// Which grades have catalogue data (drives the first dropdown).
router.get('/grades', curriculumController.getCurriculumGrades);

// Whole cascade for one grade in a single request — what the setup screen uses.
router.get('/tree', curriculumController.getCurriculumTree);

router.get('/learning-areas', curriculumController.getCurriculumLearningAreas);
router.get('/learning-areas/:learningAreaId/strands', curriculumController.getCurriculumStrands);
router.get('/sub-strands/:subStrandId/outcomes', curriculumController.getCurriculumOutcomes);

export default router;
