import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dateKeyInTimeZone,
  markEmployeesAbsentForDate,
  previousDateKeyInTimeZone
} from '../functions/attendance-scheduler.js';

function fakeFirestore(profiles, initialRecords = {}) {
  const records = new Map(Object.entries(initialRecords));
  const firestore = {
    collection(name) {
      if (name === 'users') {
        return {
          get: async () => ({
            docs: Object.entries(profiles).map(([id, data]) => ({
              id,
              data: () => data
            }))
          })
        };
      }
      if (name !== 'attendance') throw new Error(`Unexpected collection: ${name}`);
      return {
        doc(phone) {
          return {
            collection(name) {
              if (name !== 'records') throw new Error(`Unexpected subcollection: ${name}`);
              return {
                doc(date) {
                  return { key: `${phone}/${date}` };
                }
              };
            }
          };
        }
      };
    },
    async runTransaction(operation) {
      return operation({
        async get(reference) {
          return { exists: records.has(reference.key) };
        },
        create(reference, value) {
          if (records.has(reference.key)) throw new Error('Document already exists.');
          records.set(reference.key, value);
        }
      });
    }
  };
  return { firestore, records };
}

test('attendance dates and midnight rollover use India local time', () => {
  const midnightInIndia = new Date('2026-12-01T18:30:00.000Z');
  assert.equal(dateKeyInTimeZone(midnightInIndia), '2026-12-02');
  assert.equal(previousDateKeyInTimeZone(midnightInIndia), '2026-12-01');
});

test('creates absent records only for active technicians without a daily record', async () => {
  const { firestore, records } = fakeFirestore(
    {
      '+910000000001': { active: true, role: 'technician', name: 'Ravi' },
      '+910000000002': { active: true, role: 'Head Technician', name: 'Mina' },
      '+910000000003': { active: false, role: 'technician', name: 'Inactive' },
      '+910000000004': { active: true, role: 'owner', name: 'Owner' }
    },
    {
      '+910000000002/2026-12-01': {
        employee: '+910000000002',
        status: 'Present'
      }
    }
  );
  const result = await markEmployeesAbsentForDate({
    firestore,
    date: '2026-12-01',
    serverTimestamp: () => 'server-time',
    uuid: () => 'session-id'
  });

  assert.deepEqual(result, { createdCount: 1, skippedCount: 1 });
  assert.deepEqual(records.get('+910000000001/2026-12-01'), {
    employee: '+910000000001',
    employeeName: 'Ravi',
    role: 'technician',
    date: '2026-12-01',
    status: 'Absent',
    trackingStatus: 'not_required',
    workSessionId: 'session-id',
    source: 'automatic_midnight',
    createdBy: 'system',
    createdAt: 'server-time'
  });
  assert.equal(records.get('+910000000002/2026-12-01').status, 'Present');
  assert.equal(records.has('+910000000003/2026-12-01'), false);
  assert.equal(records.has('+910000000004/2026-12-01'), false);
});

test('retries are idempotent and invalid attendance dates fail explicitly', async () => {
  const { firestore, records } = fakeFirestore({
    '+910000000001': { active: true, role: 'technician', name: 'Ravi' }
  });
  const options = {
    firestore,
    date: '2026-12-01',
    serverTimestamp: () => 'server-time',
    uuid: () => 'session-id'
  };

  assert.deepEqual(await markEmployeesAbsentForDate(options), {
    createdCount: 1,
    skippedCount: 0
  });
  assert.deepEqual(await markEmployeesAbsentForDate(options), {
    createdCount: 0,
    skippedCount: 1
  });
  assert.equal(records.size, 1);
  await assert.rejects(
    markEmployeesAbsentForDate({ ...options, date: '2026-2-1' }),
    /YYYY-MM-DD/
  );
  await assert.rejects(
    markEmployeesAbsentForDate({ ...options, date: '2026-02-31' }),
    /YYYY-MM-DD/
  );
});
