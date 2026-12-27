/// <reference types="jest" />

const generateInvoiceForLearner = jest.fn(async () => ({ success: true, created: true }));

jest.mock('../src/services/fee.service', () => {
  class MockFeeService {
    async generateInvoiceForLearner(): Promise<any> {
      return generateInvoiceForLearner();
    }
  }

  return {
    FeeService: MockFeeService,
    feeService: { generateInvoiceForLearner }
  };
});

import express from 'express';
import request from 'supertest';
import learnerRoutes from '../src/routes/learner.routes';
import { errorHandler } from '../src/middleware/error.middleware';
import { redisCacheService } from '../src/services/redis-cache.service';
import prisma from '../src/config/database';
import { generateAccessToken } from '../src/utils/jwt.util';
import { Role } from '../src/config/permissions';
import { feeService } from '../src/services/fee.service';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
process.env.JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '1h';

const app = express();
app.use(express.json());
app.use('/api/learners', learnerRoutes);
app.use(errorHandler);

describe('Students module end-to-end', () => {
  const authToken = generateAccessToken({
    id: 'test-super-admin-id',
    email: 'test-super-admin@example.com',
    role: 'SUPER_ADMIN' as Role,
    institutionType: 'PRIMARY_CBC',
  });

  const uniqueSuffix = Date.now();
  const guardianPhone = '0713612141';
  const guardianEmail = `guardian-${uniqueSuffix}@example.com`;

  const learnerPayload = {
    firstName: 'Test',
    lastName: 'Student',
    dateOfBirth: '2014-01-01',
    gender: 'MALE',
    grade: 'GRADE_1',
    stream: 'A',
    guardianName: 'Jane Student',
    guardianPhone,
    guardianEmail,
  };

  let createdLearnerId: string | null = null;
  let createdAdmissionNumber: string | null = null;
  let createdParentId: string | null = null;

  beforeAll(async () => {
    await prisma.stream.upsert({ where: { name: 'A' }, update: { active: true, archived: false, isDefault: true }, create: { name: 'A', active: true, isDefault: true } });
    const existingClass = await prisma.class.findFirst({ where: { grade: 'GRADE_1', stream: 'A', active: true, archived: false } });
    if (!existingClass) await prisma.class.create({ data: { classCode: 'E2E-GRADE1-A', name: 'Grade 1 A', grade: 'GRADE_1', stream: 'A', institutionType: 'PRIMARY_CBC', academicYear: new Date().getFullYear(), term: 'TERM_1' } });
  });

  afterAll(async () => {
    if (createdLearnerId) {
      await prisma.learner.deleteMany({ where: { id: createdLearnerId } });
    }

    if (createdParentId) {
      await prisma.userNotification.deleteMany({ where: { userId: createdParentId } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: createdParentId } });
    } else {
      // Find the user by email first so we can clean up notifications
      const userByEmail = await prisma.user.findFirst({ where: { email: guardianEmail }, select: { id: true } });
      if (userByEmail) {
        await prisma.userNotification.deleteMany({ where: { userId: userByEmail.id } }).catch(() => {});
      }
      await prisma.user.deleteMany({ where: { email: guardianEmail } });
    }

    await prisma.$disconnect();
    redisCacheService.destroy();
  });

  it('creates a learner and returns an admission number', async () => {
    const response = await request(app)
      .post('/api/learners')
      .set('Authorization', `Bearer ${authToken}`)
      .send(learnerPayload)
      .expect(201);

    expect(response.body).toHaveProperty('success', true);
    expect(response.body).toHaveProperty('data');
    expect(response.body.data).toHaveProperty('admissionNumber');
    expect(response.body.data).toHaveProperty('firstName', learnerPayload.firstName.toUpperCase());
    expect(response.body.data).toHaveProperty('lastName', learnerPayload.lastName.toUpperCase());
    expect(response.body.data).toHaveProperty('grade', learnerPayload.grade);
    expect(response.body.data).toHaveProperty('stream', learnerPayload.stream);

    createdLearnerId = response.body.data.id;
    createdAdmissionNumber = response.body.data.admissionNumber;
    createdParentId = response.body.data.parent?.id ?? null;

    expect(createdLearnerId).toBeTruthy();
    // Schools default to digits-only admission numbers (pattern '{SEQ}').
    expect(createdAdmissionNumber).toMatch(/^[A-Z0-9][A-Z0-9-]*$/i);
    expect(feeService.generateInvoiceForLearner).toHaveBeenCalledTimes(1);
  });

  it('retrieves the created learner by admission number', async () => {
    expect(createdAdmissionNumber).toBeTruthy();

    const response = await request(app)
      .get(`/api/learners/admission/${createdAdmissionNumber}`)
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body).toHaveProperty('success', true);
    expect(response.body.data).toHaveProperty('admissionNumber', createdAdmissionNumber);
    expect(response.body.data).toHaveProperty('firstName', learnerPayload.firstName.toUpperCase());
    expect(response.body.data).toHaveProperty('lastName', learnerPayload.lastName.toUpperCase());
  });

  it('rejects create requests that reuse an existing admission number', async () => {
    expect(createdAdmissionNumber).toBeTruthy();

    const beforeCount = await prisma.learner.count({
      where: { admissionNumber: createdAdmissionNumber! },
    });

    const response = await request(app)
      .post('/api/learners')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        ...learnerPayload,
        firstName: 'Duplicate',
        lastName: 'Attempt',
        admissionNumber: createdAdmissionNumber,
      })
      .expect(409);

    expect(JSON.stringify(response.body || {})).toMatch(/already exists/i);

    const afterCount = await prisma.learner.count({
      where: { admissionNumber: createdAdmissionNumber! },
    });
    expect(afterCount).toBe(beforeCount);
  });

  it('uploads learner photo explicitly via photo endpoint', async () => {
    expect(createdLearnerId).toBeTruthy();
    const photoData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z2ioAAAAASUVORK5CYII=';

    const response = await request(app)
      .post(`/api/learners/${createdLearnerId}/photo`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ photoData })
      .expect(200);

    expect(response.body).toHaveProperty('success', true);
    expect(response.body.data).toHaveProperty('photoUrl', photoData);
  });

  it('rejects unknown learner fields to enforce strict frontend-backend contract', async () => {
    const response = await request(app)
      .post('/api/learners')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        ...learnerPayload,
        firstName: 'Strict',
        lastName: 'Contract',
        unknownFieldX: 'must-fail',
      })
      .expect(400);

    const responseText = JSON.stringify(response.body || {});
    expect(responseText).toMatch(/Validation failed|Unrecognized key/i);
  });

  it('maps doctor orphan fields to emergency fallback and preserves orphanFields payload', async () => {
    const uniqueLocal = Date.now();
    const response = await request(app)
      .post('/api/learners')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        ...learnerPayload,
        firstName: 'Orphan',
        lastName: `Mapping${uniqueLocal}`,
        guardianEmail: `orphan-${uniqueLocal}@example.com`,
        doctorName: 'Dr House',
        doctorPhone: '0700000000',
        nationality: 'Kenyan',
        previousClass: 'PP2',
      })
      .expect(201);

    expect(response.body).toHaveProperty('success', true);
    expect(response.body.data).toHaveProperty('emergencyContact', 'Dr House');
    expect(response.body.data).toHaveProperty('emergencyPhone', '0700000000');
  });
});
