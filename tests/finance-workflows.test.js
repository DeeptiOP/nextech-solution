import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const source = await readFile(
  new URL("../app/src/main/assets/www/finance-workflows.js", import.meta.url),
  "utf8",
);
const helper = await readFile(
  new URL("../app/src/main/assets/www/index.html", import.meta.url),
  "utf8",
);
const equalSharesSource = helper.match(
  /function equalShares\(amount,employeeIds\)\{[\s\S]*?\n\}/,
);
if (!equalSharesSource) {
  throw new Error("Could not find the finance equal-share helper in index.html.");
}

const equalShares = runInNewContext(`${equalSharesSource[0]}\nequalShares`);
const context = {
  db: { advances: [], trips: [], settlements: [] },
  document: {
    createElement: () => ({}),
    head: { appendChild() {} },
  },
  equalShares,
};
context.window = context;
runInNewContext(source, context);

const finance = context.NextTechFinance;
const normalize = (value) => JSON.parse(JSON.stringify(value));

function createWorkflowEnvironment() {
  const elements = new Map();
  const selectedTeams = Object.create(null);
  let id = 0;
  const element = (name) => {
    if (!elements.has(name)) {
      elements.set(name, {
        value: "",
        textContent: "",
        innerHTML: "",
        classList: { toggle() {} },
        addEventListener() {},
      });
    }
    return elements.get(name);
  };
  const app = {
    document: {
      createElement: () => ({}),
      head: { appendChild() {} },
      getElementById: element,
      querySelectorAll: () => [],
    },
    db: { advances: [], expenses: [], purchases: [] },
    androidEmployee: false,
    appEmployees: [],
    employeeRosterLoading: false,
    employeeRosterError: "",
    current: "employee-a",
    page: "ledger",
    people: { "employee-a": "Rahul", "employee-b": "Manas" },
    members: () => ["employee-a", "employee-b"],
    visible: () => true,
    equalShares,
    checked: (name) => selectedTeams[name] || [],
    $: element,
    owner: () => app.current === "owner",
    confirm: () => true,
    today: () => "2026-11-30",
    money: (amount) => `₹${Number(amount || 0).toFixed(2)}`,
    esc: (value) => String(value ?? ""),
    field: () => "",
    table: () => "",
    notice: (message) => { throw new Error(message); },
    save() {},
    render() {},
    uid: () => `test-${++id}`,
  };
  app.window = app;
  runInNewContext(source, app);
  app.render = () => {};
  return {
    app,
    set(name, value) { element(name).value = String(value); },
    selectTeam(name, team) { selectedTeams[name] = team; },
  };
}

test("item-wise purchase total adds every quantity-price line", () => {
  assert.equal(
    finance.calculatePurchaseTotal([
      { qty: 90, price: 25 },
      { qty: 20, price: 15 },
      { qty: 5, price: 80 },
    ]),
    2950,
  );
});

test("group allocation preserves the exact total after paise rounding", () => {
  const shares = equalShares(2000, ["rahul", "manas", "sibu"]);
  assert.deepEqual(shares.map(({ amount }) => amount), [666.67, 666.67, 666.66]);
  assert.equal(
    shares.reduce((total, share) => total + Math.round(share.amount * 100), 0),
    200000,
  );
});

test("trip summary combines expense and material shares and leaves the correct balance", () => {
  const trip = {
    id: "trip-1",
    members: ["rahul", "manas"],
  };
  const expenses = [
    {
      id: "expense-travel",
      tripId: "trip-1",
      category: "Travel",
      amount: 2000,
      status: "Approved",
      allocations: [
        { employeePhone: "rahul", amountCents: 100000 },
        { employeePhone: "manas", amountCents: 100000 },
      ],
    },
    {
      id: "expense-food",
      tripId: "trip-1",
      category: "Food",
      amount: 1000,
      status: "Approved",
      allocations: [
        { employeePhone: "rahul", amountCents: 50000 },
        { employeePhone: "manas", amountCents: 50000 },
      ],
    },
    {
      id: "expense-hotel",
      tripId: "trip-1",
      category: "Hotel",
      amount: 5000,
      status: "Approved",
      allocations: [
        { employeePhone: "rahul", amountCents: 250000 },
        { employeePhone: "manas", amountCents: 250000 },
      ],
    },
    { tripId: "trip-1", category: "Travel", amount: 5000, status: "Pending Approval" },
  ];
  const purchases = [
    { tripId: "trip-1", total: 300, companyCost: true },
  ];
  const advances = [
    { id: "advance-r", tripId: "trip-1", kind: "Trip Advance Received", recipientPhone: "rahul", amount: 5000 },
    { id: "advance-m", tripId: "trip-1", kind: "Trip Advance Received", recipientPhone: "manas", amount: 5000 },
  ];

  const summary = normalize(
    finance.calculateTripBreakdown(trip, expenses, purchases, advances),
  );
  assert.equal(summary.spent, 8000);
  assert.equal(summary.materialTotal, 300);
  assert.equal(summary.balance, 2000);
  assert.equal(summary.categories.Travel, 2000);
  assert.equal(summary.categories.Material, 300);
  assert.deepEqual(
    summary.employees.map(({ advance, spent, balance }) => ({ advance, spent, balance })),
    [
      { advance: 5000, spent: 4000, balance: 1000 },
      { advance: 5000, spent: 4000, balance: 1000 },
    ],
  );
});

test("trip settlements reduce remaining balance only for the linked trip", () => {
  const trip = {
    id: "trip-1",
    members: ["rahul"],
  };
  const summary = normalize(finance.calculateTripBreakdown(
    trip,
    [{
      tripId: "trip-1",
      amount: 250,
      status: "Approved",
      allocations: [{ employeePhone: "rahul", amountCents: 25000 }],
    }],
    [],
    [
      { tripId: "trip-1", id: "advance-1", kind: "Trip Advance Received", recipientPhone: "rahul", amount: 1000 },
      { tripId: "trip-1", kind: "Return to Owner", amount: 100, members: ["rahul"] },
      { tripId: "trip-2", kind: "Return to Owner", amount: 500, members: ["rahul"] },
    ],
  ));
  assert.equal(summary.settled, 100);
  assert.equal(summary.balance, 650);
});

test("employees can only enter same-day finance records while owners may backdate", () => {
  const isAllowed = finance.isEntryDateAllowed;
  assert.equal(isAllowed("2026-11-30", false, "2026-11-30"), true);
  assert.equal(isAllowed("2026-11-29", false, "2026-11-30"), false);
  assert.equal(isAllowed("2026-11-29", true, "2026-11-30"), true);
  assert.equal(isAllowed("2026-12-01", true, "2026-11-30"), false);
  assert.equal(isAllowed("2026-02-30", true, "2026-11-30"), false);
});

test("group trip has one id, advances belong to the recipient, and purchases stay company costs", () => {
  const environment = createWorkflowEnvironment();
  const { app } = environment;
  environment.set("financeTripTitle", "CCTV Installation");
  environment.set("financeTripType", "Outstation");
  environment.set("financeTripDate", "2026-11-30");
  environment.set("financeTripSite", "Sambalpur");
  environment.set("financeTripMode", "Group");
  environment.selectTeam("financeTripMembers", ["employee-a", "employee-b"]);
  app.saveAdvance();

  const trip = app.db.trips[0];
  assert.equal(app.db.trips.length, 1);
  assert.deepEqual(trip.participantPhones, ["employee-a", "employee-b"]);

  app.current = "owner";
  app.setFinanceAdvanceTab("issue");
  environment.set("financeAdvanceTrip", trip.id);
  environment.set("financeAdvanceRecipient", "employee-a");
  environment.set("financeAdvanceAmount", 10000);
  environment.set("financeAdvanceDate", "2026-11-30");
  environment.set("financeAdvancePaymentMethod", "UPI");
  app.saveAdvance();
  assert.equal(app.db.advances[0].recipientPhone, "employee-a");
  assert.equal(app.db.advances[0].amount, 10000);

  app.current = "employee-a";
  environment.set("financeExpenseMode", "Group");
  environment.selectTeam("financeExpenseMembers", ["employee-a", "employee-b"]);
  environment.set("financeExpenseAmount", 10);
  environment.set("financeExpenseDate", "2026-11-30");
  environment.set("financeExpenseCategory", "Travel");
  environment.set("financeExpenseDescription", "Bus");
  environment.set("financeExpenseAdvance0", app.db.advances[0].id);
  app.saveExpense();
  assert.equal(app.db.expenses[0].status, "Pending Approval");
  assert.deepEqual(
    app.db.expenses[0].allocations.map(({ amountCents }) => amountCents),
    [500, 500],
  );
  assert.throws(() => app.editFinanceEntry("expense", app.db.expenses[0].id), /Only the Owner/);
  app.current = "owner";
  app.reviewFinanceExpense(app.db.expenses[0].id, "Approved");

  environment.set("financePurchaseVendor", "Sharma Electricals");
  environment.set("financePurchaseAddress", "MG Road");
  environment.set("financePurchaseBill", "SE/2456");
  environment.set("financePurchaseDate", "2026-11-30");
  environment.set("financePurchaseTrip", trip.id);
  environment.set("financePurchaseEmployee", "employee-a");
  app.setPurchaseMode("Cumulative");
  environment.set("financePurchaseCumulative", 2950);
  environment.set("financePurchaseTax", 0);
  app.savePurchase();

  const summary = normalize(app.NextTechFinance.calculateTripBreakdown(
    trip,
    app.db.expenses,
    app.db.purchases,
    app.db.advances,
  ));
  assert.equal(app.db.expenses[0].tripId, trip.id);
  assert.equal(app.db.purchases[0].tripId, trip.id);
  assert.equal(app.db.purchases[0].total, 2950);
  assert.equal(app.db.purchases[0].shares.length, 0);
  assert.equal(summary.categories.Travel, 10);
  assert.equal(summary.categories.Material, 2950);
  assert.equal(summary.spent, 10);
  assert.equal(summary.materialTotal, 2950);
  assert.equal(summary.balance, 9990);
  assert.equal(app.db.employeeLedgerTransactions.filter((entry) => entry.transactionType === "expense_charged_to_advance").length, 1);
  assert.equal(app.db.employeeLedgerTransactions.filter((entry) => entry.transactionType === "expense_reimbursement_due").length, 1);
});

test("owner expense edits and deletes are audited and ledger transactions are idempotent", () => {
  const environment = createWorkflowEnvironment();
  const { app } = environment;
  app.current = "owner";
  environment.set("financeExpenseEmployee", "employee-a");
  environment.set("financeExpenseAmount", 15);
  environment.set("financeExpenseDate", "2026-11-30");
  environment.set("financeExpenseCategory", "Travel");
  environment.set("financeExpenseDescription", "Taxi");
  environment.set("financeExpensePaidBy", "employee-a");
  app.saveExpense();

  const entry = app.db.expenses[0];
  assert.equal(entry.status, "Approved");
  assert.equal(app.db.employeeLedgerTransactions.length, 1);
  app.current = "employee-a";
  assert.throws(() => app.editFinanceEntry("expense", entry.id), /Only the Owner/);
  app.current = "owner";
  assert.throws(() => app.saveExpense(), /already been submitted/);

  app.editFinanceEntry("expense", entry.id);
  environment.set("financeExpenseAmount", 20);
  app.saveExpense();
  assert.equal(app.db.financeAudit[0].action, "EDIT");
  assert.equal(app.db.employeeLedgerTransactions.length, 1);
  assert.equal(app.db.employeeLedgerTransactions[0].amountCents, -2000);

  app.deleteFinanceEntry("expense", entry.id);
  assert.equal(entry.status, "Voided");
  assert.equal(app.db.financeAudit[1].action, "DELETE");
  assert.equal(app.db.employeeLedgerTransactions[0].status, "Voided");
});

test("owner can record partial advance returns once and cannot settle beyond the remaining balance", () => {
  const environment = createWorkflowEnvironment();
  const { app } = environment;
  app.current = "owner";
  app.db.trips.push({
    id: "trip-settlement",
    tripTitle: "Service Visit",
    participantPhones: ["employee-a"],
  });
  app.db.advances.push({
    id: "advance-settlement",
    type: "advance",
    kind: "Trip Advance Received",
    tripId: "trip-settlement",
    recipientPhone: "employee-a",
    amount: 1000,
    amountCents: 100000,
  });
  app.db.expenses.push({
    id: "expense-settlement",
    tripId: "trip-settlement",
    amount: 300,
    amountCents: 30000,
    status: "Approved",
    allocations: [{ employeePhone: "employee-a", amountCents: 30000, advanceId: "advance-settlement" }],
  });
  app.db.expenseAllocations = [{
    expenseId: "expense-settlement",
    advanceId: "advance-settlement",
    amountCents: 30000,
    status: "Approved",
  }];
  app.addSettlementForTrip("trip-settlement");
  environment.set("financeSettlementEmployee", "employee-a");
  environment.set("financeSettlementKind", "trip_return");
  environment.set("financeSettlementAdvance", "advance-settlement");
  environment.set("financeSettlementAmount", 200);
  environment.set("financeSettlementDate", "2026-11-30");
  environment.set("financeSettlementPaymentMethod", "Cash");
  app.settleTripBalance("trip-settlement");

  assert.equal(app.db.settlements.length, 1);
  assert.equal(app.db.employeeLedgerTransactions.length, 1);
  assert.equal(app.db.employeeLedgerTransactions[0].amountCents, -20000);
  assert.throws(() => app.settleTripBalance("trip-settlement"), /already been recorded/);
  environment.set("financeSettlementAmount", 501);
  assert.throws(() => app.settleTripBalance("trip-settlement"), /exceeds the remaining amount/);

  app.editFinanceEntry("settlement", app.db.settlements[0].id);
  environment.set("financeSettlementAmount", 250);
  app.settleTripBalance("trip-settlement");
  assert.equal(app.db.settlements.length, 1);
  assert.equal(app.db.financeAudit[0].action, "EDIT");
  assert.equal(app.db.employeeLedgerTransactions[0].amountCents, -25000);
});
