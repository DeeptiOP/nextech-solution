import { randomUUID } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  ATTENDANCE_TIME_ZONE,
  markEmployeesAbsentForDate,
  previousDateKeyInTimeZone
} from './attendance-scheduler.js';

initializeApp();

export const markDailyAttendanceAbsent = onSchedule(
  {
    schedule: '0 0 * * *',
    timeZone: ATTENDANCE_TIME_ZONE,
    region: 'asia-south1'
  },
  async () => {
    const date = previousDateKeyInTimeZone(new Date());
    const result = await markEmployeesAbsentForDate({
      firestore: getFirestore(),
      date,
      serverTimestamp: () => FieldValue.serverTimestamp(),
      uuid: randomUUID
    });
    logger.info('Daily attendance absence processing completed.', {
      date,
      timeZone: ATTENDANCE_TIME_ZONE,
      ...result
    });
  }
);
