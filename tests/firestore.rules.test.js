import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";

const projectId = "demo-nexttech-fieldapp";
const ownerPhone = "+15550000001";
const headPhone = "+15550000002";
const technicianPhone = "+15550000003";
const inactivePhone = "+15550000004";
const locationRecordId = "a0000000-0000-4000-8000-000000000001";
const attendanceWorkSessionId = "11111111-1111-4111-8111-111111111111";

let testEnv;

function dbFor(phone, uid = `auth-${phone}`) {
  return testEnv.authenticatedContext(uid, { phone_number: phone }).firestore();
}

async function seedDocuments() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const profiles = [
      [ownerPhone, { name: "Owner", role: "owner", active: true }],
      [headPhone, { name: "Head Tech", role: "head", active: true }],
      [technicianPhone, { name: "Technician", role: "technician", active: true }],
      [inactivePhone, { name: "Inactive", role: "technician", active: false }],
    ];
    for (const [phone, profile] of profiles) {
      await setDoc(doc(db, "users", phone), profile);
    }

    await setDoc(
      doc(db, "attendance", headPhone, "records", "2026-11-29"),
      {
        employee: headPhone,
        employeeName: "Head Tech",
        role: "head",
        date: "2026-11-29",
        status: "Present",
        trackingStatus: "active",
        workSessionId: attendanceWorkSessionId,
        createdAt: Timestamp.fromDate(new Date(Date.now() - 60000)),
      },
    );
    await setDoc(doc(db, "employeeLocations", headPhone), latestLocation(headPhone, "Head Tech"));
    await setDoc(
      doc(db, "employeeLocations", technicianPhone),
      latestLocation(technicianPhone, "Technician"),
    );
    await setDoc(doc(db, "employeeLocations", inactivePhone), latestLocation(inactivePhone, "Inactive"));
    await setDoc(
      doc(db, "locationHistory", headPhone, "records", locationRecordId),
      historyRecord(headPhone),
    );
    await setDoc(
      doc(db, "locationHistory", technicianPhone, "records", locationRecordId),
      historyRecord(technicianPhone),
    );
    await setDoc(doc(db, "jobs", "assigned-job"), {
      members: [headPhone],
      status: "Assigned",
    });
  });
}

function latestLocation(phone, name) {
  return {
    employeeId: phone,
    employeeName: name,
    employeePhone: phone,
    latitude: 37.4219983,
    longitude: -122.084,
    accuracy: 5,
    sharingEnabled: true,
    sharingStatus: "sharing",
    jobId: "",
    attendanceDate: "2026-11-29",
    updatedAt: Timestamp.now(),
    statusUpdatedAt: Timestamp.now(),
    locationSource: "fused",
    capturedAt: Timestamp.now(),
    workSessionId: attendanceWorkSessionId,
    historyRecordId: locationRecordId,
    latestUploadStatus: "uploaded",
    historyUploadStatus: "uploaded",
    gpsStatus: "acquired",
    networkStatus: "available",
  };
}

function latestLocationWrite(phone, name) {
  return {
    ...latestLocation(phone, name),
    updatedAt: serverTimestamp(),
    statusUpdatedAt: serverTimestamp(),
  };
}

function historyRecord(phone) {
  return {
    employeeId: phone,
    latitude: 37.4219983,
    longitude: -122.084,
    accuracy: 5,
    capturedAt: Timestamp.now(),
    uploadedAt: Timestamp.now(),
    jobId: "",
    workSessionId: attendanceWorkSessionId,
    attendanceDate: "2026-11-29",
  };
}

function validJobPayload(overrides = {}) {
  return {
    employee: ownerPhone,
    employeeName: "Owner",
    role: "owner",
    date: "2026-11-29",
    title: "Install cameras",
    category: "CCTV",
    workType: "Installation",
    assignmentType: "Individual",
    customerName: "Example Customer",
    customerPhone: "+15551112222",
    customerEmail: "",
    site: "Warehouse",
    type: "Outstation",
    address: "12 Example Road",
    city: "Example City",
    area: "",
    pincode: "",
    latitude: "",
    longitude: "",
    siteContact: "",
    siteContactPhone: "",
    requirements: "",
    materialsRequired: "",
    priority: "Normal",
    startDate: "",
    deadline: "",
    status: "Pending",
    work: ["Installation"],
    description: "Install the requested equipment.",
    instructions: "",
    remarks: "",
    members: [headPhone],
    memberNames: { [headPhone]: "Head Tech" },
    files: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

before(async () => {
  const rules = await readFile(new URL("../FIRESTORE_RULES_STARTER.txt", import.meta.url), "utf8");
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules },
  });
});

test("owner can create jobs and assign a draft through an audited update", async () => {
  const ownerDb = dbFor(ownerPhone);
  const draftRef = doc(ownerDb, "jobs", "draft-job");
  await assertSucceeds(
    setDoc(
      draftRef,
      validJobPayload({
        status: "Draft",
        members: [],
        memberNames: {},
      }),
    ),
  );

  const batch = writeBatch(ownerDb);
  batch.update(draftRef, {
    status: "Pending",
    members: [headPhone],
    memberNames: { [headPhone]: "Head Tech" },
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(ownerDb, "jobs", "draft-job", "auditHistory", "assigned-event"), {
    action: "JOB_ASSIGNED",
    previousStatus: "Draft",
    newStatus: "Pending",
    userName: "Owner",
    userPhone: ownerPhone,
    userRole: "owner",
    at: serverTimestamp(),
    remarks: "Draft reviewed and assigned.",
  });
  await assertSucceeds(batch.commit());
  await assertSucceeds(getDoc(doc(dbFor(headPhone), "jobs", "draft-job")));
  await assertFails(
    setDoc(
      doc(dbFor(headPhone), "jobs", "technician-job"),
      validJobPayload({ employee: headPhone, employeeName: "Head Tech" }),
    ),
  );
});

test("assigned group members can record separate audited start times", async () => {
  const ownerDb = dbFor(ownerPhone);
  const jobRef = doc(ownerDb, "jobs", "group-start-job");
  await assertSucceeds(
    setDoc(
      jobRef,
      validJobPayload({
        assignmentType: "Group",
        members: [headPhone, technicianPhone],
        memberNames: {
          [headPhone]: "Head Tech",
          [technicianPhone]: "Technician",
        },
      }),
    ),
  );

  const headDb = dbFor(headPhone);
  const headJobRef = doc(headDb, "jobs", "group-start-job");
  await assertSucceeds(
    updateDoc(headJobRef, {
      responses: { [headPhone]: "Accepted" },
      updatedAt: serverTimestamp(),
    }),
  );
  const technicianDb = dbFor(technicianPhone);
  const technicianJobRef = doc(technicianDb, "jobs", "group-start-job");
  await assertSucceeds(
    updateDoc(technicianJobRef, {
      responses: {
        [headPhone]: "Accepted",
        [technicianPhone]: "Accepted",
      },
      updatedAt: serverTimestamp(),
    }),
  );

  const headBatch = writeBatch(headDb);
  headBatch.update(headJobRef, {
    status: "In Progress",
    startedAt: serverTimestamp(),
    startedBy: headPhone,
    startedByName: "Head Tech",
    startedByRole: "head",
    memberStarts: {
      [headPhone]: {
        employeeName: "Head Tech",
        role: "head",
        startedAt: serverTimestamp(),
      },
    },
    responses: {
      [headPhone]: "In Progress",
      [technicianPhone]: "Accepted",
    },
    updatedAt: serverTimestamp(),
  });
  headBatch.set(doc(headDb, "jobs", "group-start-job", "auditHistory", "head-start"), {
    action: "JOB_STARTED",
    previousStatus: "Pending",
    newStatus: "In Progress",
    userName: "Head Tech",
    userPhone: headPhone,
    userRole: "head",
    at: serverTimestamp(),
    remarks: "",
  });
  await assertSucceeds(headBatch.commit());

  const snapshot = await assertSucceeds(getDoc(technicianJobRef));
  const started = snapshot.data();
  const technicianBatch = writeBatch(technicianDb);
  technicianBatch.update(technicianJobRef, {
    status: "In Progress",
    startedAt: started.startedAt,
    startedBy: started.startedBy,
    startedByName: started.startedByName,
    startedByRole: started.startedByRole,
    memberStarts: {
      ...started.memberStarts,
      [technicianPhone]: {
        employeeName: "Technician",
        role: "technician",
        startedAt: serverTimestamp(),
      },
    },
    responses: {
      [headPhone]: "In Progress",
      [technicianPhone]: "In Progress",
    },
    updatedAt: serverTimestamp(),
  });
  technicianBatch.set(
    doc(technicianDb, "jobs", "group-start-job", "auditHistory", "technician-start"),
    {
      action: "JOB_MEMBER_STARTED",
      previousStatus: "In Progress",
      newStatus: "In Progress",
      userName: "Technician",
      userPhone: technicianPhone,
      userRole: "technician",
      at: serverTimestamp(),
      remarks: "",
    },
  );
  await assertSucceeds(technicianBatch.commit());

  const progressBatch = writeBatch(headDb);
  progressBatch.update(headJobRef, {
    memberProgress: {
      [headPhone]: {
        entries: [
          {
            note: "Completed cable routing.",
            employeeName: "Head Tech",
            updatedAt: Timestamp.now(),
          },
        ],
      },
    },
    updatedAt: serverTimestamp(),
  });
  progressBatch.set(doc(headDb, "jobs", "group-start-job", "auditHistory", "head-progress"), {
    action: "PROGRESS_UPDATED",
    previousStatus: "In Progress",
    newStatus: "In Progress",
    userName: "Head Tech",
    userPhone: headPhone,
    userRole: "head",
    at: serverTimestamp(),
    remarks: "Completed cable routing.",
  });
  await assertSucceeds(progressBatch.commit());
});

test("owner can cancel only an unstarted job and technicians cannot cancel it", async () => {
  const ownerDb = dbFor(ownerPhone);
  const jobRef = doc(ownerDb, "jobs", "cancel-job");
  await assertSucceeds(setDoc(jobRef, validJobPayload()));
  const batch = writeBatch(ownerDb);
  batch.update(jobRef, {
    status: "Cancelled",
    cancelReason: "Customer postponed the work.",
    cancelledBy: ownerPhone,
    cancelledByName: "Owner",
    cancelledAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(ownerDb, "jobs", "cancel-job", "auditHistory", "cancel-event"), {
    action: "JOB_CANCELLED",
    previousStatus: "Pending",
    newStatus: "Cancelled",
    userName: "Owner",
    userPhone: ownerPhone,
    userRole: "owner",
    at: serverTimestamp(),
    remarks: "Customer postponed the work.",
  });
  await assertSucceeds(batch.commit());

  await assertFails(
    updateDoc(doc(dbFor(headPhone), "jobs", "cancel-job"), {
      status: "Cancelled",
      cancelReason: "Unauthorized",
      cancelledBy: headPhone,
      cancelledByName: "Head Tech",
      cancelledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(deleteDoc(jobRef));
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seedDocuments();
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

test("active owner can list active and inactive user profiles and read all location data", async () => {
  const db = dbFor(ownerPhone);

  await assertSucceeds(getDoc(doc(db, "users", headPhone)));
  await assertSucceeds(getDoc(doc(db, "users", inactivePhone)));
  const profiles = await assertSucceeds(getDocs(collection(db, "users")));
  assert.equal(profiles.size, 4);

  const locations = await assertSucceeds(getDocs(collection(db, "employeeLocations")));
  assert.equal(locations.size, 3);
  await assertSucceeds(getDoc(doc(db, "employeeLocations", headPhone)));
  const history = await assertSucceeds(
    getDocs(collection(db, "locationHistory", headPhone, "records")),
  );
  assert.equal(history.size, 1);
  await assertSucceeds(
    getDoc(doc(db, "locationHistory", headPhone, "records", locationRecordId)),
  );

  const liveLocations = await new Promise((resolve, reject) => {
    let unsubscribe = () => {};
    const timeout = setTimeout(() => {
      unsubscribe();
      reject(new Error("Owner location listener timed out."));
    }, 5000);
    unsubscribe = onSnapshot(
      collection(db, "employeeLocations"),
      (snapshot) => {
        clearTimeout(timeout);
        unsubscribe();
        resolve(snapshot);
      },
      (error) => {
        clearTimeout(timeout);
        unsubscribe();
        reject(error);
      },
    );
  });
  assert.equal(liveLocations.size, 3);

  await assertSucceeds(getDoc(doc(db, "attendance", headPhone, "records", "2026-11-29")));
  await assertSucceeds(getDoc(doc(db, "jobs", "assigned-job")));
  await assertSucceeds(getDocs(collection(db, "jobs")));
});

test("employees can list only the active head and technician roster", async () => {
  const db = dbFor(headPhone);
  const roster = await assertSucceeds(
    getDocs(
      query(
        collection(db, "users"),
        where("active", "==", true),
        where("role", "in", ["head", "technician"]),
      ),
    ),
  );
  assert.equal(roster.size, 2);
  await assertFails(getDocs(collection(db, "users")));
  await assertFails(
    getDocs(query(collection(db, "users"), where("active", "==", true))),
  );
  await assertFails(getDoc(doc(db, "users", technicianPhone)));
});

test("owner can update and delete active or inactive employee profiles only", async () => {
  const db = dbFor(ownerPhone);

  await assertSucceeds(
    updateDoc(doc(db, "users", headPhone), {
      name: "Updated Head",
      role: "technician",
      active: false,
    }),
  );
  await assertSucceeds(
    updateDoc(doc(db, "users", inactivePhone), {
      name: "Reactivated Technician",
      active: true,
    }),
  );
  await assertSucceeds(deleteDoc(doc(db, "users", inactivePhone)));
  const deletedProfile = await assertSucceeds(getDoc(doc(db, "users", inactivePhone)));
  assert.equal(deletedProfile.exists(), false);

  await assertFails(
    updateDoc(doc(db, "users", technicianPhone), { role: "owner" }),
  );
  await assertFails(deleteDoc(doc(db, "users", ownerPhone)));

  const employeeDb = dbFor(technicianPhone);
  await assertFails(
    updateDoc(doc(employeeDb, "users", headPhone), { active: false }),
  );
  await assertFails(deleteDoc(doc(employeeDb, "users", headPhone)));
});

test("owner can create employee profiles with valid phone and role only", async () => {
  const newPhone = "+15550000007";
  const db = dbFor(ownerPhone);

  await assertSucceeds(
    setDoc(doc(db, "users", newPhone), {
      name: "New Technician",
      role: "technician",
      active: true,
    }),
  );
  const createdProfile = await assertSucceeds(getDoc(doc(db, "users", newPhone)));
  assert.equal(createdProfile.get("active"), true);

  await assertFails(
    setDoc(doc(db, "users", "not-a-phone"), {
      name: "Invalid Phone",
      role: "technician",
      active: true,
    }),
  );
  await assertFails(
    setDoc(doc(db, "users", "+15550000008"), {
      name: "Invalid Role",
      role: "owner",
      active: true,
    }),
  );
  await assertFails(
    setDoc(doc(dbFor(technicianPhone), "users", "+15550000009"), {
      name: "Unauthorized",
      role: "technician",
      active: true,
    }),
  );
});

test("head can read own profile, location, and history but not another employee's", async () => {
  const db = dbFor(headPhone);

  await assertSucceeds(getDoc(doc(db, "users", headPhone)));
  await assertSucceeds(getDoc(doc(db, "employeeLocations", headPhone)));
  await assertFails(getDoc(doc(db, "employeeLocations", technicianPhone)));
  await assertFails(getDocs(collection(db, "employeeLocations")));
  await assertSucceeds(
    getDocs(collection(db, "locationHistory", headPhone, "records")),
  );
  await assertFails(
    getDocs(collection(db, "locationHistory", technicianPhone, "records")),
  );
  await assertFails(
    getDoc(doc(db, "locationHistory", technicianPhone, "records", locationRecordId)),
  );
});

test("technician can read own profile, location, and history but not another employee's", async () => {
  const db = dbFor(technicianPhone);

  await assertSucceeds(getDoc(doc(db, "users", technicianPhone)));
  await assertSucceeds(getDoc(doc(db, "employeeLocations", technicianPhone)));
  await assertFails(getDoc(doc(db, "employeeLocations", headPhone)));
  await assertSucceeds(
    getDocs(collection(db, "locationHistory", technicianPhone, "records")),
  );
  await assertFails(
    getDoc(doc(db, "locationHistory", headPhone, "records", locationRecordId)),
  );
});

test("employees can create only their own location and history records", async () => {
  const db = dbFor(headPhone);
  await assertSucceeds(
    setDoc(
      doc(db, "employeeLocations", headPhone),
      latestLocationWrite(headPhone, "Head Tech"),
    ),
  );
  await assertFails(
    setDoc(
      doc(db, "employeeLocations", technicianPhone),
      latestLocationWrite(technicianPhone, "Technician"),
    ),
  );

  const newRecordId = "b0000000-0000-4000-8000-000000000002";
  await assertSucceeds(
    setDoc(
      doc(db, "locationHistory", headPhone, "records", newRecordId),
      { ...historyRecord(headPhone), uploadedAt: serverTimestamp() },
    ),
  );
  await assertFails(
    setDoc(
      doc(db, "locationHistory", technicianPhone, "records", newRecordId),
      { ...historyRecord(technicianPhone), uploadedAt: serverTimestamp() },
    ),
  );
});

test("employee app GPS access and assigned-job query are authorized for exact phone identity", async () => {
  const db = dbFor(headPhone);

  await assertSucceeds(getDoc(doc(db, "employeeLocations", headPhone)));
  await assertSucceeds(
    setDoc(
      doc(db, "employeeLocations", headPhone),
      latestLocationWrite(headPhone, "Head Tech"),
    ),
  );

  const assignedJobs = await assertSucceeds(
    getDocs(
      query(
        collection(db, "jobs"),
        where("members", "array-contains", headPhone),
      ),
    ),
  );
  assert.deepEqual(
    assignedJobs.docs.map((job) => job.id),
    ["assigned-job"],
  );
  await assertFails(getDocs(collection(db, "jobs")));
});

test("unsupported employee role denies both GPS writes and assigned-job queries", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", headPhone), {
      name: "Head Tech",
      role: "Head Technician",
      active: true,
    });
  });
  const db = dbFor(headPhone);

  await assertFails(
    setDoc(
      doc(db, "employeeLocations", headPhone),
      latestLocationWrite(headPhone, "Head Tech"),
    ),
  );
  await assertFails(
    getDocs(
      query(
        collection(db, "jobs"),
        where("members", "array-contains", headPhone),
      ),
    ),
  );
});

test("employees cannot modify or delete existing location history", async () => {
  const db = dbFor(headPhone);
  const reference = doc(db, "locationHistory", headPhone, "records", locationRecordId);
  const original = (await getDoc(reference)).data();

  await assertFails(
    setDoc(reference, { ...original, uploadedAt: serverTimestamp() }),
  );
  await assertFails(setDoc(reference, { ...original, latitude: 0 }));
  await assertFails(deleteDoc(reference));
});

test("attendance payload fields and server timestamp match the employee rules", async () => {
  const db = dbFor(headPhone);
  const attendanceReference = doc(
    db,
    "attendance",
    headPhone,
    "records",
    "2026-11-30",
  );

  await assertFails(
    setDoc(attendanceReference, {
      employee: headPhone,
      employeeName: "Head Tech",
      role: "head",
      date: "2026-11-30",
      status: "Present",
      trackingStatus: "active",
      createdAt: serverTimestamp(),
    }),
  );
  await assertSucceeds(
    setDoc(attendanceReference, {
      employee: headPhone,
      employeeName: "Head Tech",
      role: "head",
      date: "2026-11-30",
      status: "Present",
      trackingStatus: "active",
      workSessionId: attendanceWorkSessionId,
      createdAt: serverTimestamp(),
    }),
  );
  await assertFails(
    setDoc(doc(db, "attendance", technicianPhone, "records", "2026-11-30"), {
      employee: headPhone,
      employeeName: "Head Tech",
      role: "head",
      date: "2026-11-30",
      status: "Present",
      trackingStatus: "active",
      workSessionId: attendanceWorkSessionId,
      createdAt: serverTimestamp(),
    }),
  );

  for (const [date, status] of [
    ["2026-12-01", "Half-Day"],
    ["2026-12-02", "Absent"],
  ]) {
    await assertSucceeds(
      setDoc(doc(db, "attendance", headPhone, "records", date), {
        employee: headPhone,
        employeeName: "Head Tech",
        role: "head",
        date,
        status,
        trackingStatus: "not_required",
        workSessionId: attendanceWorkSessionId,
        createdAt: serverTimestamp(),
      }),
    );
  }
  await assertFails(
    setDoc(doc(db, "attendance", headPhone, "records", "2026-12-03"), {
      employee: headPhone,
      employeeName: "Head Tech",
      role: "head",
      date: "2026-12-03",
      status: "Absent",
      trackingStatus: "active",
      workSessionId: attendanceWorkSessionId,
      createdAt: serverTimestamp(),
    }),
  );
});

test("owner can add and correct attendance only for active employees", async () => {
  const ownerDb = dbFor(ownerPhone);
  const reference = doc(
    ownerDb,
    "attendance",
    headPhone,
    "records",
    "2026-12-03",
  );
  await assertSucceeds(
    setDoc(reference, {
      employee: headPhone,
      employeeName: "Head Tech",
      role: "head",
      date: "2026-12-03",
      status: "Present",
      trackingStatus: "not_required",
      workSessionId: attendanceWorkSessionId,
      createdAt: serverTimestamp(),
    }),
  );
  await assertSucceeds(
    updateDoc(reference, {
      status: "Paid Leave",
      trackingStatus: "not_required",
    }),
  );
  await assertFails(
    updateDoc(doc(dbFor(headPhone), "attendance", headPhone, "records", "2026-12-03"), {
      status: "Absent",
      trackingStatus: "not_required",
    }),
  );
  await assertFails(
    setDoc(doc(ownerDb, "attendance", inactivePhone, "records", "2026-12-03"), {
      employee: inactivePhone,
      employeeName: "Inactive",
      role: "technician",
      date: "2026-12-03",
      status: "Absent",
      trackingStatus: "not_required",
      workSessionId: attendanceWorkSessionId,
      createdAt: serverTimestamp(),
    }),
  );
});

test("coordinates, stopped metadata, and queued history obey attendance session boundaries", async () => {
  const db = dbFor(technicianPhone);
  const attendanceDate = "2026-11-30";
  const attendanceReference = doc(
    db,
    "attendance",
    technicianPhone,
    "records",
    attendanceDate,
  );
  const locationReference = doc(db, "employeeLocations", technicianPhone);

  await assertFails(
    setDoc(
      locationReference,
      {
        ...latestLocationWrite(technicianPhone, "Technician"),
        attendanceDate,
      },
    ),
  );

  await assertSucceeds(
    setDoc(attendanceReference, {
      employee: technicianPhone,
      employeeName: "Technician",
      role: "technician",
      date: attendanceDate,
      status: "Present",
      trackingStatus: "active",
      workSessionId: attendanceWorkSessionId,
      createdAt: serverTimestamp(),
    }),
  );
  const checkedIn = await getDoc(attendanceReference);
  const checkInTime = checkedIn.get("createdAt");
  assert.ok(checkInTime instanceof Timestamp);

  await assertSucceeds(
    setDoc(
      locationReference,
      {
        ...latestLocationWrite(technicianPhone, "Technician"),
        attendanceDate,
      },
    ),
  );
  await assertFails(
    setDoc(locationReference, {
      ...latestLocationWrite(technicianPhone, "Technician"),
      attendanceDate,
      workSessionId: "22222222-2222-4222-8222-222222222222",
    }),
  );
  await assertSucceeds(
    updateDoc(locationReference, {
      latitude: 37.4221,
      longitude: -122.0841,
      accuracy: 4,
      capturedAt: Timestamp.now(),
      historyRecordId: "b0000000-0000-4000-8000-000000000003",
      updatedAt: serverTimestamp(),
      statusUpdatedAt: serverTimestamp(),
    }),
  );
  const activeLocation = await getDoc(locationReference);
  const activeLatitude = activeLocation.get("latitude");
  await assertFails(
    updateDoc(locationReference, {
      latitude: 37.423,
      updatedAt: activeLocation.get("updatedAt"),
      statusUpdatedAt: serverTimestamp(),
    }),
  );

  await assertSucceeds(
    updateDoc(attendanceReference, {
      status: "Checked Out",
      trackingStatus: "checked_out",
      checkedOutAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(locationReference, {
      latitude: 37.5,
      longitude: -122.5,
      accuracy: 8,
      capturedAt: Timestamp.now(),
      historyRecordId: "b0000000-0000-4000-8000-000000000004",
      sharingEnabled: false,
      sharingStatus: "stopped",
      updatedAt: activeLocation.get("updatedAt"),
      statusUpdatedAt: serverTimestamp(),
    }),
  );
  await assertSucceeds(
    updateDoc(locationReference, {
      sharingEnabled: false,
      sharingStatus: "stopped",
      statusUpdatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(locationReference, {
      sharingEnabled: false,
      sharingStatus: "stopped",
      updatedAt: serverTimestamp(),
      statusUpdatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(locationReference, {
      latitude: 37.6,
      longitude: -122.6,
      statusUpdatedAt: serverTimestamp(),
    }),
  );
  assert.equal((await getDoc(locationReference)).get("latitude"), activeLatitude);

  await assertFails(setDoc(locationReference, {
    ...latestLocationWrite(technicianPhone, "Technician"),
    attendanceDate,
    workSessionId: "22222222-2222-4222-8222-222222222222",
  }));

  const checkedOut = await getDoc(attendanceReference);
  const checkedOutAt = checkedOut.get("checkedOutAt");
  assert.ok(checkedOutAt instanceof Timestamp);
  const historyAfterCheckout = {
    ...historyRecord(technicianPhone),
    attendanceDate,
    capturedAt: checkInTime,
    uploadedAt: serverTimestamp(),
  };
  const queuedHistoryReference = doc(
    db,
    "locationHistory",
    technicianPhone,
    "records",
    "b0000000-0000-4000-8000-000000000002",
  );
  await assertSucceeds(
    setDoc(queuedHistoryReference, historyAfterCheckout),
  );
  await assertFails(setDoc(queuedHistoryReference, historyAfterCheckout));

  await new Promise((resolve) => setTimeout(resolve, 25));
  const capturedAfterCheckout = Timestamp.fromDate(
    new Date(checkedOutAt.toDate().getTime() + 1),
  );
  await assertFails(
    setDoc(
      doc(
        db,
        "locationHistory",
        technicianPhone,
        "records",
        "b0000000-0000-4000-8000-000000000005",
      ),
      {
        ...historyAfterCheckout,
        capturedAt: capturedAfterCheckout,
      },
    ),
  );
  await assertFails(
    setDoc(
      doc(
        db,
        "locationHistory",
        technicianPhone,
        "records",
        "b0000000-0000-4000-8000-000000000006",
      ),
      {
        ...historyAfterCheckout,
        workSessionId: "22222222-2222-4222-8222-222222222222",
      },
    ),
  );
});

test("failed, inactive, and string-active check-ins cannot authorize location writes", async () => {
  const date = "2026-11-30";
  const inactiveDb = dbFor(inactivePhone);
  const inactiveAttendance = doc(
    inactiveDb,
    "attendance",
    inactivePhone,
    "records",
    date,
  );
  await assertFails(
    setDoc(inactiveAttendance, {
      employee: inactivePhone,
      employeeName: "Inactive",
      role: "technician",
      date,
      status: "Present",
      trackingStatus: "active",
      workSessionId: attendanceWorkSessionId,
      createdAt: serverTimestamp(),
    }),
  );
  await assertFails(
    setDoc(
      doc(inactiveDb, "employeeLocations", inactivePhone),
      { ...latestLocationWrite(inactivePhone, "Inactive"), attendanceDate: date },
    ),
  );

  const db = dbFor(technicianPhone);
  const attendanceReference = doc(
    db,
    "attendance",
    technicianPhone,
    "records",
    date,
  );
  await assertFails(
    setDoc(attendanceReference, {
      employee: technicianPhone,
      employeeName: "Technician",
      role: "technician",
      date,
      status: "Present",
      createdAt: serverTimestamp(),
    }),
  );
  await assertFails(
    setDoc(
      doc(db, "employeeLocations", technicianPhone),
      { ...latestLocationWrite(technicianPhone, "Technician"), attendanceDate: date },
    ),
  );

  const stringPhone = "+15550000006";
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", stringPhone), {
      name: "String Active",
      role: "technician",
      active: "true",
    });
  });
  const stringActiveDb = dbFor(stringPhone);
  await assertFails(
    setDoc(
      doc(stringActiveDb, "attendance", stringPhone, "records", date),
      {
        employee: stringPhone,
        employeeName: "String Active",
        role: "technician",
        date,
        status: "Present",
        trackingStatus: "active",
        workSessionId: attendanceWorkSessionId,
        createdAt: serverTimestamp(),
      },
    ),
  );
  await assertFails(
    setDoc(
      doc(stringActiveDb, "employeeLocations", stringPhone),
      { ...latestLocationWrite(stringPhone, "String Active"), attendanceDate: date },
    ),
  );
});

test("checked-out employees cannot check out again or rewrite attendance", async () => {
  const db = dbFor(headPhone);
  const reference = doc(db, "attendance", headPhone, "records", "2026-11-29");

  await assertSucceeds(
    updateDoc(reference, {
      status: "Checked Out",
      trackingStatus: "checked_out",
      checkedOutAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(reference, {
      status: "Present",
      trackingStatus: "active",
      checkedOutAt: serverTimestamp(),
    }),
  );
});

test("inactive employee and non-owner admin role cannot access protected data", async () => {
  const inactiveDb = dbFor(inactivePhone);
  await assertFails(getDoc(doc(inactiveDb, "employeeLocations", inactivePhone)));
  await assertFails(
    setDoc(
      doc(inactiveDb, "employeeLocations", inactivePhone),
      latestLocation(inactivePhone, "Inactive"),
    ),
  );
  await assertFails(
    setDoc(
      doc(inactiveDb, "locationHistory", inactivePhone, "records", locationRecordId),
      { ...historyRecord(inactivePhone), uploadedAt: serverTimestamp() },
    ),
  );
  await assertFails(
    getDoc(
      doc(inactiveDb, "locationHistory", headPhone, "records", locationRecordId),
    ),
  );

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", "+15550000005"), {
      name: "Separate Admin",
      role: "admin",
      active: true,
    });
  });
  const adminDb = dbFor("+15550000005");
  await assertFails(getDocs(collection(adminDb, "employeeLocations")));
  await assertFails(getDoc(doc(adminDb, "users", inactivePhone)));
});

test("active must be the Boolean true and phone claim must match the document ID", async () => {
  const stringPhone = "+15550000006";
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", stringPhone), {
      name: "String Active",
      role: "technician",
      active: "true",
    });
    await setDoc(doc(context.firestore(), "jobs", "string-active-job"), {
      members: [stringPhone],
      status: "Assigned",
    });
  });

  const stringActiveDb = dbFor(stringPhone);
  await assertFails(getDoc(doc(stringActiveDb, "employeeLocations", stringPhone)));
  await assertFails(
    setDoc(
      doc(stringActiveDb, "employeeLocations", stringPhone),
      latestLocation(stringPhone, "String Active"),
    ),
  );
  await assertFails(
    getDocs(
      query(
        collection(stringActiveDb, "jobs"),
        where("members", "array-contains", stringPhone),
      ),
    ),
  );

  const mismatchedAuthDb = dbFor(technicianPhone, "same-auth-user");
  await assertFails(
    setDoc(
      doc(mismatchedAuthDb, "employeeLocations", headPhone),
      latestLocation(headPhone, "Head Tech"),
    ),
  );
});

test("head technician and technician cannot read another employee's history", async () => {
  const technicianDb = dbFor(technicianPhone);
  await assertFails(
    getDoc(doc(technicianDb, "locationHistory", headPhone, "records", locationRecordId)),
  );
  await assertFails(
    getDoc(doc(technicianDb, "attendance", headPhone, "records", "2026-11-29")),
  );
});

test("unauthenticated users cannot read protected profiles, locations, or history", async () => {
  const db = testEnv.unauthenticatedContext().firestore();

  await assertFails(getDoc(doc(db, "users", headPhone)));
  await assertFails(getDocs(collection(db, "users")));
  await assertFails(getDoc(doc(db, "employeeLocations", headPhone)));
  await assertFails(getDocs(collection(db, "employeeLocations")));
  await assertFails(
    getDocs(collection(db, "locationHistory", headPhone, "records")),
  );
  await assertFails(
    setDoc(
      doc(db, "employeeLocations", headPhone),
      latestLocationWrite(headPhone, "Head Tech"),
    ),
  );
  await assertFails(
    setDoc(
      doc(db, "locationHistory", headPhone, "records", locationRecordId),
      { ...historyRecord(headPhone), uploadedAt: serverTimestamp() },
    ),
  );
});

test("phone-number path matching is exact and does not normalize formatting", async () => {
  const canonicalPhone = "+919876500002";
  const formattedPhone = "+91 98765-00002";
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", canonicalPhone), {
      name: "Canonical Phone",
      role: "technician",
      active: true,
    });
  });

  const canonicalAuthDb = dbFor(canonicalPhone);
  await assertSucceeds(
    getDoc(doc(canonicalAuthDb, "employeeLocations", canonicalPhone)),
  );
  for (const differentlyFormattedPhone of [
    "919876500002",
    "9876500002",
    "+9109876500002",
    formattedPhone,
  ]) {
    await assertFails(
      getDoc(
        doc(canonicalAuthDb, "employeeLocations", differentlyFormattedPhone),
      ),
    );
    await assertFails(
      getDoc(doc(canonicalAuthDb, "users", differentlyFormattedPhone)),
    );
  }
});
