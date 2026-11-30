const EMPLOYEE_ROLES = new Set(['head', 'head technician', 'technician']);

export const ATTENDANCE_TIME_ZONE = 'Asia/Kolkata';

export function dateKeyInTimeZone(date, timeZone = ATTENDANCE_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function previousDateKeyInTimeZone(date, timeZone = ATTENDANCE_TIME_ZONE) {
  const [year, month, day] = dateKeyInTimeZone(date, timeZone).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
}

export async function markEmployeesAbsentForDate({
  firestore,
  date,
  serverTimestamp,
  uuid
}) {
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    throw new TypeError('Attendance date must use YYYY-MM-DD format.');
  }

  const profiles = await firestore.collection('users').get();
  let createdCount = 0;
  let skippedCount = 0;

  for (const profile of profiles.docs) {
    const data = profile.data();
    const normalizedRole = String(data.role || '')
      .trim()
      .toLowerCase()
      .replace(/[_-]/g, ' ')
      .replace(/\s+/g, ' ');
    if (data.active !== true || !EMPLOYEE_ROLES.has(normalizedRole)) continue;

    const role = normalizedRole === 'technician' ? 'technician' : 'head';
    const reference = firestore
      .collection('attendance')
      .doc(profile.id)
      .collection('records')
      .doc(date);
    const workSessionId = uuid();
    const record = {
      employee: profile.id,
      employeeName: String(data.name || data.employeeName || profile.id),
      role,
      date,
      status: 'Absent',
      trackingStatus: 'not_required',
      workSessionId,
      source: 'automatic_midnight',
      createdBy: 'system',
      createdAt: serverTimestamp()
    };

    const created = await firestore.runTransaction(async (transaction) => {
      const existing = await transaction.get(reference);
      if (existing.exists) return false;
      transaction.create(reference, record);
      return true;
    });
    if (created) createdCount += 1;
    else skippedCount += 1;
  }

  return { createdCount, skippedCount };
}
