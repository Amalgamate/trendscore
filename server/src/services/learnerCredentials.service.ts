import bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import prisma from '../config/database';
import { PRODUCT_PARENT_PORTAL_URL, PRODUCT_TEMP_PASSWORD_PREFIX } from '../config/productIdentity';
import { parentService } from './parent.service';
import { ensureStudentAccountForLearner } from './studentAccount.service';
import { studentPasswordIssuanceService } from './studentPasswordIssuance.service';
import { SmsService } from './sms.service';

/** A fresh temporary password, only ever for an account that has never signed in. */
const passwordFields = async (password: string) => ({
  password: await bcrypt.hash(password, 11),
  passwordResetToken: randomBytes(32).toString('hex'),
  passwordResetExpiry: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
});

/**
 * Sends portal logins to families, first completing anything an earlier
 * admission or import left unfinished (parent link, class place, student login).
 * Accounts that have already signed in are never touched.
 */
export async function sendLearnerCredentials(learnerIds: string[], institutionType: any) {
  const summary = { learners: 0, parentSent: 0, studentSent: 0, alreadySignedIn: 0 };
  const problems: Array<{ admissionNumber: string; reason: string }> = [];
  const handledParents = new Set<string>();

  const learners = await prisma.learner.findMany({
    where: { id: { in: learnerIds }, archived: false, status: 'ACTIVE', institutionType },
    include: { enrollments: { where: { active: true, archived: false }, select: { id: true } } },
  });

  for (const learner of learners) {
    summary.learners += 1;
    const report = (reason: string) => problems.push({ admissionNumber: learner.admissionNumber, reason });
    try {
      const phone = learner.primaryContactPhone || learner.guardianPhone || learner.fatherPhone || learner.motherPhone;
      const name = learner.primaryContactName || learner.guardianName || learner.fatherName || learner.motherName || 'Parent';

      let parentId = learner.parentId;
      if (!parentId && phone) {
        // Create quietly first so the parent gets one message, sent below.
        await parentService.getOrCreateParent({ phone, name, skipNotifications: true });
        const synced = await parentService.syncPrimaryParentForLearner({
          learnerId: learner.id,
          admissionNumber: learner.admissionNumber,
          phone,
          name,
          email: learner.primaryContactEmail,
          relationship: learner.primaryContactType,
        });
        parentId = synced.id;
      }

      if (!learner.enrollments.length) {
        const target = await prisma.class.findFirst({
          where: { grade: learner.grade, stream: learner.stream, institutionType, active: true, archived: false },
          orderBy: [{ academicYear: 'desc' }, { updatedAt: 'desc' }],
          select: { id: true },
        });
        if (target) {
          await prisma.classEnrollment.upsert({
            where: { classId_learnerId: { classId: target.id, learnerId: learner.id } },
            update: { active: true, archived: false },
            create: { classId: target.id, learnerId: learner.id, active: true },
          });
        } else {
          report('No matching class, so not placed in one.');
        }
      }

      const parent = parentId ? await prisma.user.findUnique({ where: { id: parentId } }) : null;
      const parentPhone = parent?.phone || phone;

      const account = await ensureStudentAccountForLearner({
        learnerId: learner.id,
        admissionNumber: learner.admissionNumber,
        firstName: learner.firstName,
        lastName: learner.lastName,
        middleName: learner.middleName,
        phone: null,
      });
      const student = account.userId ? await prisma.user.findUnique({ where: { id: account.userId } }) : null;

      if (student?.lastLogin) {
        summary.alreadySignedIn += 1;
      } else if (student) {
        const tempPassword = `${PRODUCT_TEMP_PASSWORD_PREFIX}@${randomBytes(3).toString('hex').toUpperCase()}`;
        await prisma.user.update({ where: { id: student.id }, data: await passwordFields(tempPassword) });
        const delivery = await studentPasswordIssuanceService.issueInitialPassword({
          learnerId: learner.id,
          studentUserId: student.id,
          admissionNumber: learner.admissionNumber,
          firstName: learner.firstName,
          tempPassword,
          parentPhone,
          guardianPhone: learner.guardianPhone,
          parentEmail: learner.primaryContactEmail || learner.guardianEmail,
        });
        if (delivery.delivered) summary.studentSent += 1;
        else report('Student login could not be delivered.');
      }

      if (!parent) {
        report('No parent phone number on record.');
      } else if (!handledParents.has(parent.id)) {
        handledParents.add(parent.id);
        if (parent.lastLogin) {
          summary.alreadySignedIn += 1;
        } else if (!parentPhone) {
          report('No parent phone number on record.');
        } else {
          const tempPassword = parentService.generateTemporaryPassword();
          await prisma.user.update({ where: { id: parent.id }, data: await passwordFields(tempPassword) });
          const loginId = parent.parentCode || parent.phone;
          const sms = await SmsService.sendSms(
            parentPhone,
            `Hello ${parent.firstName}, your Parent Portal account is ready. Login at ${PRODUCT_PARENT_PORTAL_URL} with Parent ID: ${loginId} and temporary password: ${tempPassword}.`,
          );
          if (sms.success) summary.parentSent += 1;
          else report('Parent SMS could not be delivered.');
        }
      }
    } catch (error: any) {
      report(error?.message || 'Unknown error');
    }
  }

  return { summary, problems };
}
