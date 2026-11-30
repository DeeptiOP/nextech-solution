(function () {
  let advanceTab = 'trip';
  let expenseTab = 'entry';
  let selectedTripId = '';
  let summaryDateFrom = '';
  let summaryDateTo = '';
  let summaryCategory = '';
  let expenseEditId = '';
  let advanceEditId = '';
  let purchaseEditId = '';
  let settlementEditId = '';
  let loadedPurchaseId = null;
  let purchaseLines = [];
  let purchaseMode = 'Item-wise';

  if (!Array.isArray(db.trips)) {
    db.trips = db.advances.filter((record) =>
      record && record.kind === 'Trip Advance Received'
    );
  }
  if (!Array.isArray(db.settlements)) db.settlements = [];
  if (!Array.isArray(db.financeAudit)) db.financeAudit = [];

  const cents = (value) => Math.round(Number(value || 0) * 100);
  const fromCents = (value) => value / 100;
  const activeFinanceRecord = (record) => record && record.deleted !== true && record.status !== 'Voided';
  const tripAdvance = (record) => record && (
    record.type === 'advance' && record.tripId ||
    record.kind === 'Trip Advance Received'
  );
  const tripRows = () => Array.isArray(db.trips)
    ? db.trips.filter((record) => activeFinanceRecord(record) && visible(record))
    : db.advances.filter((record) => activeFinanceRecord(record) && record.kind === 'Trip Advance Received' && visible(record));
  const settlementKinds = new Set([
    'trip_return',
    'reimbursement_paid',
    'salary_advance_adjustment',
    'Return to Owner',
    'Transfer Trip Balance to Salary Advance'
  ]);
  const amountCents = (record) => Number.isInteger(record.amountCents)
    ? record.amountCents
    : cents(record.amount ?? record.total ?? 0);

  function recordShares(record) {
    if (Array.isArray(record.allocations) && record.allocations.length) {
      return record.allocations.map((allocation) => ({
        employee: allocation.employeePhone || allocation.employee,
        amount: Number.isInteger(allocation.amountCents)
          ? fromCents(allocation.amountCents)
          : Number(allocation.amount || 0)
      }));
    }
    if (Array.isArray(record.shares) && record.shares.length) return record.shares;
    const employees = Array.isArray(record.members) && record.members.length
      ? record.members
      : [record.recipientPhone || record.holder || record.employee].filter(Boolean);
    const amount = Number.isInteger(record.totalCents)
      ? fromCents(record.totalCents)
      : Number(record.amount ?? record.total ?? 0);
    return employees.length ? equalShares(amount, employees) : [];
  }

  function shareFor(record, employee) {
    const share = recordShares(record).find((item) => item.employee === employee);
    return Number(share ? share.amount : 0);
  }

  function purchaseLineTotal(lines) {
    return fromCents((lines || []).reduce((total, line) => {
      const lineTotal = line.total != null
        ? cents(line.total)
        : Math.round(Number(line.qty || 0) * Number(line.price || 0) * 100);
      return total + lineTotal;
    }, 0));
  }

  function tripBreakdown(trip, expenses, purchases, advances) {
    const tripExpenses = expenses.filter((entry) =>
      activeFinanceRecord(entry) && entry.tripId === trip.id &&
      ['Approved', 'Confirmed'].includes(entry.status)
    );
    const tripPurchases = purchases.filter((entry) =>
      activeFinanceRecord(entry) && entry.tripId === trip.id
    );
    const settlements = advances.filter((entry) =>
      activeFinanceRecord(entry) && entry.tripId === trip.id && settlementKinds.has(entry.kind)
    );
    const tripAdvances = advances.filter((entry) =>
      activeFinanceRecord(entry) && tripAdvance(entry) && entry.tripId === trip.id
    );
    const categories = Object.create(null);
    tripExpenses.forEach((entry) => {
      const category = entry.category === 'Fooding' ? 'Food' : entry.category || 'Other';
      categories[category] = fromCents(cents(categories[category]) + amountCents(entry));
    });
    tripPurchases.forEach((entry) => {
      categories.Material = fromCents(cents(categories.Material) + amountCents(entry));
    });

    const participants = trip.participantPhones || trip.members || [trip.holder || trip.employee].filter(Boolean);
    const employees = participants.map((employee) => {
      const advance = tripAdvances.reduce((sum, entry) =>
        sum + cents(shareFor(entry, employee)), 0
      );
      const expenseTotal = tripExpenses.reduce((sum, entry) =>
        sum + cents(shareFor(entry, employee)), 0
      );
      const returned = settlements.filter((entry) =>
        ['trip_return', 'Return to Owner'].includes(entry.kind)
      ).reduce((sum, entry) => sum + cents(shareFor(entry, employee)), 0);
      const reimbursed = settlements.filter((entry) =>
        ['reimbursement_paid'].includes(entry.kind)
      ).reduce((sum, entry) => sum + cents(shareFor(entry, employee)), 0);
      const salaryAdjusted = settlements.filter((entry) =>
        ['salary_advance_adjustment', 'Transfer Trip Balance to Salary Advance'].includes(entry.kind)
      ).reduce((sum, entry) => sum + cents(shareFor(entry, employee)), 0);
      const settled = returned + reimbursed;
      return {
        employee,
        advance: fromCents(advance),
        spent: fromCents(expenseTotal),
        settled: fromCents(settled + salaryAdjusted),
        balance: fromCents(advance - expenseTotal - returned - salaryAdjusted + reimbursed)
      };
    });

    const spent = tripExpenses.reduce((sum, entry) => sum + amountCents(entry), 0)
    const materialTotal = tripPurchases.reduce((sum, entry) => sum + amountCents(entry), 0);
    const settled = settlements.reduce((sum, entry) => sum + amountCents(entry), 0);
    const advance = tripAdvances.reduce((sum, entry) => sum + amountCents(entry), 0);
    return {
      expenses: tripExpenses,
      purchases: tripPurchases,
      settlements,
      categories,
      advance: fromCents(advance),
      spent: fromCents(spent),
      materialTotal: fromCents(materialTotal),
      settled: fromCents(settled),
      balance: fromCents(employees.reduce((sum, employee) => sum + cents(employee.balance), 0)),
      employees
    };
  }

  function financeEntryDateAllowed(date, isOwner, currentDate) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > currentDate) {
      return false;
    }
    const [year, month, day] = date.split('-').map(Number);
    const parsed = new Date(year, month - 1, day);
    if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
      return false;
    }
    return isOwner || date === currentDate;
  }

  window.NextTechFinance = {
    calculatePurchaseTotal: purchaseLineTotal,
    calculateTripBreakdown: tripBreakdown,
    isEntryDateAllowed: financeEntryDateAllowed
  };

  function activeEmployees() {
    return members().filter((id) =>
      !androidEmployee || appEmployees.some((employee) => employee.phone === id)
    );
  }

  function tripMembers(trip) {
    const participants = trip.participantPhones || trip.members;
    const ids = Array.isArray(participants) && participants.length
      ? participants
      : [trip.holder || trip.employee || current].filter(Boolean);
    return ids.filter((id) => !androidEmployee || appEmployees.some((employee) => employee.phone === id));
  }

  function teamChecks(name, employees, selected) {
    const selectedIds = new Set(selected || []);
    return employees.map((id) => `
      <label class="check finance-member">
        <input type="checkbox" name="${esc(name)}" value="${esc(id)}" ${selectedIds.has(id) ? 'checked' : ''}>
        <span>${esc(people[id] || id)}</span>
      </label>`).join('') || '<p class="muted">No active employees are available.</p>';
  }

  function selectField(label, id, choices, selected) {
    return `<div><label for="${esc(id)}">${esc(label)}</label><select id="${esc(id)}">${choices.map((choice) => {
      const value = typeof choice === 'string' ? choice : choice.value;
      const text = typeof choice === 'string' ? choice : choice.label;
      return `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(text)}</option>`;
    }).join('')}</select></div>`;
  }

  function dateField(label, id, value, maxToday) {
    const max = maxToday ? `max="${esc(today())}"` : '';
    return field(label, id, 'date', value || today(), max);
  }

  function employeeChoices(ids, selected) {
    return ids.map((id) => ({ value: id, label: people[id] || id }));
  }

  function rosterMessage() {
    if (!androidEmployee || owner()) return '';
    if (employeeRosterLoading) {
      return '<div class="notice finance-roster-note" role="status">Loading the active employee team from Firebase…</div>';
    }
    if (employeeRosterError) {
      return `<div class="notice finance-roster-note" role="alert">The employee team could not be loaded: ${esc(employeeRosterError)}. Group entry needs the active roster. Check Firestore rules and retry. <button class="alt" type="button" onclick="refreshEmployeeRoster()">Retry</button></div>`;
    }
    return '';
  }

  function requireRoster(team, mode) {
    if (androidEmployee && mode === 'Group' && (employeeRosterLoading || employeeRosterError)) {
      notice('The active employee list is unavailable. Retry loading the team before saving a group entry.');
      return false;
    }
    if (androidEmployee && !owner() && mode === 'Individual' && team.length === 1 && team[0] === current) {
      return true;
    }
    if (androidEmployee && !team.every((phone) =>
      appEmployees.some((employee) => employee.phone === phone)
    )) {
      notice('Choose employees from the active employee roster.');
      return false;
    }
    return true;
  }

  function dateAllowed(date) {
    return financeEntryDateAllowed(date, owner(), today());
  }

  function validHistoricalDate(date) {
    return financeEntryDateAllowed(date, true, today());
  }

  function tripsForPicker() {
    return tripRows().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  function selectedTrip() {
    return tripsForPicker().find((trip) => trip.id === selectedTripId) || null;
  }

  function tripOptionList(id, includeGeneral) {
    const choices = includeGeneral ? [{ value: '', label: 'General / not linked to a trip' }] : [];
    tripsForPicker().forEach((trip) => choices.push({
      value: trip.id,
      label: `${trip.tripTitle || 'Trip'} · ${trip.date || 'No date'}`
    }));
    return selectField('Trip', id, choices, selectedTripId);
  }

  function shareText(record) {
    return recordShares(record)
      .map((share) => `${people[share.employee] || share.employee}: ${money(share.amount)}`)
      .join(' · ');
  }

  function summaryDateMatches(record) {
    const date = String(record.date || '');
    return (!summaryDateFrom || date >= summaryDateFrom) &&
      (!summaryDateTo || date <= summaryDateTo);
  }

  function ownerEntryActions(type, id) {
    if (!owner() || !id) return '';
    const safeId = esc(id);
    return `<div class="finance-row-actions">
      <button class="alt" type="button" onclick="editFinanceEntry('${type}','${safeId}')">Edit</button>
      <button class="danger" type="button" onclick="deleteFinanceEntry('${type}','${safeId}')">Delete</button>
    </div>`;
  }

  function appendFinanceAudit(action, type, record, before) {
    db.financeAudit.push({
      id: uid(),
      action,
      recordType: type,
      recordId: record.id,
      before: before || null,
      after: action === 'DELETE' ? null : JSON.parse(JSON.stringify(record)),
      actor: current,
      at: Date.now()
    });
  }

  function duplicateSubmission(records, submissionKey, editingId) {
    return records.some((record) =>
      activeFinanceRecord(record) && record.id !== editingId &&
      record.submissionKey === submissionKey
    );
  }

  function syncExpenseLedger(record, actor) {
    if (!Array.isArray(db.employeeLedgerTransactions)) db.employeeLedgerTransactions = [];
    const allocations = record.status === 'Approved' ? record.allocations || [] : [];
    const employeeIds = new Set(allocations.map((allocation) => allocation.employeePhone));
    db.employeeLedgerTransactions.forEach((transaction) => {
      if (transaction.referenceDocumentId === record.id && !employeeIds.has(transaction.employeePhone)) {
        transaction.status = 'Voided';
        transaction.updatedAt = Date.now();
      }
    });
    allocations.forEach((allocation) => {
      const transactionId = `expense_${record.id}_${allocation.employeePhone}`;
      const existing = db.employeeLedgerTransactions.find((transaction) => transaction.id === transactionId);
      const transaction = {
        id: transactionId,
        employeePhone: allocation.employeePhone,
        tripId: record.tripId || '',
        transactionType: allocation.advanceId ? 'expense_charged_to_advance' : 'expense_reimbursement_due',
        amountCents: -allocation.amountCents,
        date: record.date,
        referenceDocumentId: record.id,
        createdBy: actor,
        status: 'Confirmed',
        createdAt: existing ? existing.createdAt : Date.now(),
        updatedAt: Date.now()
      };
      if (existing) Object.assign(existing, transaction);
      else db.employeeLedgerTransactions.push(transaction);
    });
  }

  function setAdvanceTab(tab) {
    advanceTab = ['issue', 'personal', 'settlement', 'employee-ledger'].includes(tab) ? tab : 'trip';
    advanceEditId = '';
    settlementEditId = '';
    page = 'ledger';
    render();
  }

  function tripEditRecord() {
    return advanceEditId ? db.trips.find((record) =>
      activeFinanceRecord(record) && record.id === advanceEditId
    ) : null;
  }

  function personalEditRecord() {
    return advanceEditId ? db.advances.find((record) =>
      activeFinanceRecord(record) && record.id === advanceEditId && !tripAdvance(record)
    ) : null;
  }

  function tripEntryForm() {
    const editing = tripEditRecord();
    const roster = activeEmployees();
    const team = editing
      ? editing.participantPhones || editing.members || []
      : [current];
    const mode = editing ? editing.mode || 'Individual' : 'Individual';
    const holder = editing ? team[0] : current;
    const tripChoices = tripsForPicker();
    const rows = tripChoices.map((trip) => [
      esc(trip.date || '—'),
      `<b>${esc(trip.tripTitle || 'Trip')}</b><br>${esc(trip.tripSite || '')}`,
      esc(trip.tripType || '—'),
      esc((trip.participantPhones || trip.members || [trip.holder]).filter(Boolean).map((id) => people[id] || id).join(', ')),
      money(tripAdvanceTotal(trip.id)),
      `<button class="alt" type="button" onclick="openTripSummary('${esc(trip.id)}')">Trip Summary</button>${ownerEntryActions('trip', trip.id)}`
    ]);

    return `<div class="finance-tabs" role="tablist" aria-label="Trip and advance sections">
      <button class="${advanceTab === 'trip' ? 'selected' : ''}" type="button" onclick="setFinanceAdvanceTab('trip')">Trips</button>
      <button class="${advanceTab === 'issue' ? 'selected' : ''}" type="button" onclick="setFinanceAdvanceTab('issue')">Issue Trip Advance</button>
      <button class="${advanceTab === 'personal' ? 'selected' : ''}" type="button" onclick="setFinanceAdvanceTab('personal')">Salary Advance</button>
      <button class="${advanceTab === 'employee-ledger' ? 'selected' : ''}" type="button" onclick="setFinanceAdvanceTab('employee-ledger')">Employee Ledger</button>
    </div>
    <div class="card finance-form-card">
      <h2>${editing ? 'Edit Trip' : 'Trip Details'}</h2>
      <div class="fields">
        ${field('Trip ID', 'financeTripId', 'text', editing ? editing.id : 'Generated when saved', 'readonly')}
        ${field('Trip / Work Title *', 'financeTripTitle', 'text', editing ? editing.tripTitle : '', 'maxlength="120"')}
        ${field('Linked Job ID', 'financeTripJobId', 'text', editing ? editing.jobId : '', 'maxlength="80"')}
        ${selectField('Trip Type *', 'financeTripType', ['Headquarter', 'Outstation'], editing ? editing.tripType : 'Outstation')}
        ${dateField('Trip Date *', 'financeTripDate', editing ? editing.date : today(), false)}
        ${field('Destination *', 'financeTripSite', 'text', editing ? editing.tripSite : '', 'maxlength="160"')}
        ${field('Starting Location', 'financeTripStart', 'text', editing ? editing.startingLocation : '', 'maxlength="160"')}
        ${field('Purpose', 'financeTripPurpose', 'text', editing ? editing.purpose : '', 'maxlength="240"')}
        ${dateField('Expected Return Date', 'financeTripReturnDate', editing ? editing.expectedReturnDate : '', false)}
        ${selectField('Trip Status', 'financeTripStatus', ['Planned', 'In Progress', 'Completed', 'Cancelled'], editing ? editing.status || 'Planned' : 'Planned')}
        ${selectField('Trip Mode', 'financeTripMode', ['Individual', 'Group'], mode)}
        <div id="financeTripHolderWrap" class="${mode === 'Group' ? 'hidden' : ''}"><label for="financeTripHolder">Employee</label><select id="financeTripHolder">${employeeChoices(roster.length ? roster : (!owner() ? [current] : []), holder).map((choice) => `<option value="${esc(choice.value)}" ${choice.value === holder ? 'selected' : ''}>${esc(choice.label)}</option>`).join('')}</select></div>
      </div>
      <div id="financeTripMembersWrap" class="${mode === 'Group' ? '' : 'hidden'}">
        <h3>Trip Employees</h3>${teamChecks('financeTripMembers', roster, team)}
      </div>
      <p class="muted">A group trip has one Trip ID shared by all participants. Trip advances are issued separately to the employee who receives the money.</p>
      ${rosterMessage()}
      <div class="actions">
        <button type="button" onclick="saveAdvance()">${editing ? 'Update Trip' : 'Create Trip'}</button>
        ${editing ? '<button class="alt" type="button" onclick="cancelFinanceEdit()">Cancel</button>' : ''}
      </div>
    </div>
    <div class="card"><h3>Saved Trips</h3>${table(['Trip Date', 'Trip', 'Type', 'Employees', 'Advance', 'Action'], rows)}</div>`;
  }

  function tripAdvanceEntryForm() {
    const editing = advanceEditId
      ? db.advances.find((record) => activeFinanceRecord(record) && record.id === advanceEditId && tripAdvance(record) && owner())
      : null;
    const tripChoices = tripsForPicker().map((trip) => ({
      value: trip.id,
      label: `${trip.tripTitle || 'Trip'} · ${trip.date || ''}`
    }));
    const selectedTripRecord = tripsForPicker().find((trip) => trip.id === (editing ? editing.tripId : selectedTripId));
    const employees = selectedTripRecord ? tripMembers(selectedTripRecord) : activeEmployees();
    const selectedRecipient = editing ? editing.recipientPhone || editing.holder : employees[0];
    const rows = db.advances.filter((record) => activeFinanceRecord(record) && tripAdvance(record) && visible(record))
      .slice().reverse().map((record) => [
        esc(record.date || '—'),
        esc(record.tripTitle || tripsForPicker().find((trip) => trip.id === record.tripId)?.tripTitle || '—'),
        esc(people[record.recipientPhone || record.holder] || record.recipientPhone || record.holder || '—'),
        money(amountCents(record) / 100),
        esc(record.paymentMethod || '—'),
        esc(record.status || 'Issued'),
        ownerEntryActions('advance', record.id)
      ]);
    return `<div class="finance-tabs" role="tablist" aria-label="Trip and advance sections">
      <button type="button" onclick="setFinanceAdvanceTab('trip')">Trips</button>
      <button class="selected" type="button" onclick="setFinanceAdvanceTab('issue')">Issue Trip Advance</button>
      <button type="button" onclick="setFinanceAdvanceTab('personal')">Salary Advance</button>
      <button type="button" onclick="setFinanceAdvanceTab('employee-ledger')">Employee Ledger</button>
    </div>
    <div class="card finance-form-card">
      <h2>${editing ? 'Edit Trip Advance' : 'Issue Trip Advance'}</h2>
      ${owner() ? `<div class="fields">
        ${selectField('Trip *', 'financeAdvanceTrip', tripChoices, editing ? editing.tripId : selectedTripId)}
        ${selectField('Actual Recipient *', 'financeAdvanceRecipient', employeeChoices(employees, selectedRecipient), selectedRecipient)}
        ${field('Advance Amount (₹) *', 'financeAdvanceAmount', 'number', editing ? amountCents(editing) / 100 : '', 'min="0.01" step="0.01"')}
        ${dateField('Date *', 'financeAdvanceDate', editing ? editing.date : today(), false)}
        ${selectField('Payment Method *', 'financeAdvancePaymentMethod', ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other'], editing ? editing.paymentMethod || 'Cash' : 'Cash')}
        ${field('Reference Number', 'financeAdvanceReference', 'text', editing ? editing.referenceNumber : '', 'maxlength="100"')}
        ${field('Remarks', 'financeAdvanceRemarks', 'text', editing ? editing.remarks : '', 'maxlength="300"')}
      </div>
      <p class="muted">Each advance is recorded in full against its actual recipient. You can issue multiple advances and record partial returns separately.</p>
      <div class="actions"><button type="button" onclick="saveAdvance()">${editing ? 'Update Advance' : 'Record Advance'}</button>${editing ? '<button class="alt" type="button" onclick="cancelFinanceEdit()">Cancel</button>' : ''}</div>`
      : '<p class="muted">Only the Owner can issue trip advances. Your received advances are visible in your ledger.</p>'}
    </div>
    <div class="card"><h3>Trip Advances</h3>${table(['Date', 'Trip', 'Actual Recipient', 'Amount', 'Payment Method', 'Status', 'Action'], rows)}</div>`;
  }

  function personalAdvanceForm() {
    const editing = personalEditRecord();
    const kinds = owner()
      ? ['Salary Advance Received', 'Return to Owner', 'Transfer Trip Balance to Salary Advance']
      : ['Salary Advance Request'];
    const employees = owner() ? activeEmployees() : [current];
    const tripOptions = [{ value: '', label: 'Not linked to a trip' }].concat(
      tripsForPicker().map((trip) => ({
        value: trip.id,
        label: `${trip.tripTitle || 'Trip'} · ${trip.date || ''}`
      }))
    );
    const records = db.advances.filter((record) => activeFinanceRecord(record) && visible(record) && !tripAdvance(record));
    const rows = records.slice().reverse().map((record) => [
      esc(record.date || '—'),
      esc(people[record.holder] || record.holder || '—'),
      esc(record.kind || '—'),
      money(record.amount),
      esc(record.status || '—'),
      ownerEntryActions('advance', record.id)
    ]);

    return `<div class="finance-tabs" role="tablist" aria-label="Advance type">
      <button type="button" onclick="setFinanceAdvanceTab('trip')">Trips</button>
      <button type="button" onclick="setFinanceAdvanceTab('issue')">Issue Trip Advance</button>
      <button class="selected" type="button" onclick="setFinanceAdvanceTab('personal')">Advance<br><small>Personal</small></button>
      <button type="button" onclick="setFinanceAdvanceTab('employee-ledger')">Employee Ledger</button>
    </div>
    <div class="card finance-form-card">
      <h2>${editing ? 'Edit Salary Advance' : owner() ? 'Salary Advance / Return' : 'Request Salary Advance'}</h2>
      <div class="fields">
        ${selectField('Transaction Type', 'financePersonalKind', kinds, editing ? editing.kind : kinds[0])}
        ${selectField('Employee', 'financePersonalEmployee', employeeChoices(employees, editing ? editing.holder : current), editing ? editing.holder : current)}
        ${field('Amount (₹) *', 'financePersonalAmount', 'number', editing ? editing.amount : '', 'min="0.01" step="0.01"')}
        ${dateField('Date *', 'financePersonalDate', editing ? editing.date : today(), true)}
        ${selectField('Optional Trip', 'financePersonalTrip', tripOptions, editing ? editing.tripId || '' : '')}
        ${field('Reason / Remarks', 'financePersonalReason', 'text', editing ? editing.reason : '', 'maxlength="300"')}
      </div>
      <p class="muted">Technicians can request a salary advance. Only the Owner can issue advances, record returns, or apply salary adjustments.</p>
      <div class="actions">
        <button type="button" onclick="saveAdvance()">${editing ? 'Update Entry' : 'Save Entry'}</button>
        ${editing ? '<button class="alt" type="button" onclick="cancelFinanceEdit()">Cancel</button>' : ''}
      </div>
    </div>
    <div class="card"><h3>Personal Advance Ledger</h3>${table(['Date', 'Employee', 'Type', 'Amount', 'Status', 'Action'], rows)}</div>`;
  }

  function settlementForm() {
    const editing = settlementEditId
      ? db.settlements.find((entry) => activeFinanceRecord(entry) && entry.id === settlementEditId && owner())
      : null;
    if (editing) selectedTripId = editing.tripId;
    const trips = tripsForPicker();
    const trip = trips.find((entry) => entry.id === selectedTripId);
    const participants = trip ? (trip.participantPhones || trip.members || []) : [];
    const advances = trip
      ? db.advances.filter((entry) => activeFinanceRecord(entry) && tripAdvance(entry) && entry.tripId === trip.id)
      : [];
    const employeeChoicesForSettlement = participants.map((phone) => ({
      value: phone,
      label: people[phone] || phone
    }));
    const advanceChoices = [{ value: '', label: 'No advance (reimbursement)' }].concat(
      advances.map((entry) => ({
        value: entry.id,
        label: `${people[entry.recipientPhone || entry.holder] || entry.recipientPhone || entry.holder} · ${money(amountCents(entry) / 100)} · ${entry.date || ''}`
      }))
    );
    return `<div class="finance-tabs" role="tablist" aria-label="Settlement">
      <button type="button" onclick="setFinanceAdvanceTab('trip')">Trips</button>
      <button type="button" onclick="setFinanceAdvanceTab('issue')">Issue Trip Advance</button>
      <button class="selected" type="button">Record Settlement</button>
      <button type="button" onclick="setFinanceAdvanceTab('personal')">Salary Advance</button>
      <button type="button" onclick="setFinanceAdvanceTab('employee-ledger')">Employee Ledger</button>
    </div>
    <div class="card finance-form-card">
      <h2>Record Actual Settlement</h2>
      ${owner() ? `<div class="fields">
        ${selectField('Trip *', 'financeSettlementTrip', trips.map((entry) => ({
          value: entry.id,
          label: `${entry.tripTitle || 'Trip'} · ${entry.date || ''}`
        })), selectedTripId)}
        ${selectField('Employee *', 'financeSettlementEmployee', employeeChoicesForSettlement, editing ? editing.employeePhone : participants[0] || '')}
        ${selectField('Settlement Type', 'financeSettlementKind', [
          { value: 'trip_return', label: 'Actual return to Owner' },
          { value: 'reimbursement_paid', label: 'Reimbursement paid to employee' },
          { value: 'salary_advance_adjustment', label: 'Transfer to salary advance' }
        ], editing ? editing.kind : 'trip_return')}
        ${selectField('Advance (for return / adjustment)', 'financeSettlementAdvance', advanceChoices, editing ? editing.advanceId || '' : '')}
        ${field('Actual Amount (₹) *', 'financeSettlementAmount', 'number', editing ? amountCents(editing) / 100 : '', 'min="0.01" step="0.01"')}
        ${dateField('Actual Payment / Return Date *', 'financeSettlementDate', editing ? editing.date : today(), false)}
        ${selectField('Payment Method', 'financeSettlementPaymentMethod', ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other'], editing ? editing.paymentMethod || 'Cash' : 'Cash')}
        ${field('Reference Number', 'financeSettlementReference', 'text', editing ? editing.referenceNumber : '', 'maxlength="100"')}
        ${field('Remarks', 'financeSettlementRemarks', 'text', editing ? editing.remarks : '', 'maxlength="300"')}
      </div>
      <p class="muted">A settlement is recorded only after the actual return, reimbursement payment, or Owner-authorized salary adjustment.</p>
      <div class="actions"><button type="button" onclick="settleTripBalance('${esc(trip ? trip.id : '')}')">${editing ? 'Update Settlement' : 'Record Settlement'}</button>${editing ? '<button class="alt" type="button" onclick="cancelFinanceEdit()">Cancel</button>' : ''}</div>`
      : '<p class="muted">Only the Owner can record an actual return, reimbursement, or salary adjustment.</p>'}
    </div>`;
  }

  function employeeLedgerMarkup() {
    const roster = owner() ? activeEmployees() : [current];
    const employee = owner()
      ? $('financeLedgerEmployee')?.value || roster[0] || ''
      : current;
    const openingBalances = db.employeeLedgerOpeningBalances || {};
    const openingCents = cents(openingBalances[employee] || 0);
    const transactions = (db.employeeLedgerTransactions || []).filter((entry) =>
      entry.employeePhone === employee && entry.status !== 'Voided'
    ).slice().sort((left, right) =>
      String(left.date || '').localeCompare(String(right.date || '')) ||
      Number(left.createdAt || 0) - Number(right.createdAt || 0)
    );
    const closingCents = transactions.reduce((balance, entry) =>
      balance + Number(entry.amountCents || 0), openingCents
    );
    const rows = transactions.slice().reverse().map((entry) => [
      esc(entry.date || '—'),
      esc(entry.transactionType || '—'),
      esc(entry.tripId || '—'),
      money(Number(entry.amountCents || 0) / 100),
      esc(entry.status || '—'),
      esc(entry.referenceDocumentId || '—')
    ]);
    return `<div class="finance-tabs" role="tablist" aria-label="Employee ledger sections">
      <button type="button" onclick="setFinanceAdvanceTab('trip')">Trips</button>
      <button type="button" onclick="setFinanceAdvanceTab('issue')">Issue Trip Advance</button>
      <button type="button" onclick="setFinanceAdvanceTab('personal')">Salary Advance</button>
      <button class="selected" type="button">Employee Ledger</button>
    </div>
    <div class="card">
      <h2>Employee Financial Ledger</h2>
      ${owner() ? `${selectField('Employee', 'financeLedgerEmployee', employeeChoices(roster, employee), employee)}` : `<p>${esc(people[current] || current)}</p>`}
      <div class="finance-balance-grid">
        <div><small>Opening Balance</small><b>${money(openingCents / 100)}</b></div>
        <div><small>Closing Balance</small><b>${money(closingCents / 100)}</b></div>
      </div>
      ${table(['Date', 'Transaction', 'Trip ID', 'Amount', 'Status', 'Reference'], rows)}
    </div>`;
  }

  window.ledger = function ledger() {
    const content = advanceTab === 'trip'
      ? tripEntryForm()
      : advanceTab === 'issue'
        ? tripAdvanceEntryForm()
        : advanceTab === 'settlement'
          ? settlementForm()
          : advanceTab === 'employee-ledger'
            ? employeeLedgerMarkup()
          : personalAdvanceForm();
    $('screen').innerHTML = `${rosterMessage()}${content}`;
    const ledgerEmployee = $('financeLedgerEmployee');
    if (ledgerEmployee) ledgerEmployee.addEventListener('change', () => render());
    const mode = $('financeTripMode');
    if (mode) mode.addEventListener('change', updateTripMode);
    const selectedTrip = $('financeAdvanceTrip');
    if (selectedTrip) selectedTrip.addEventListener('change', (event) => {
      selectedTripId = event.target.value || '';
      render();
    });
    const settlementTrip = $('financeSettlementTrip');
    if (settlementTrip) settlementTrip.addEventListener('change', (event) => {
      selectedTripId = event.target.value || '';
      render();
    });
  };

  function updateTripMode() {
    const mode = $('financeTripMode').value;
    $('financeTripHolderWrap').classList.toggle('hidden', mode === 'Group');
    $('financeTripMembersWrap').classList.toggle('hidden', mode !== 'Group');
  }

  function selectedTripTeam() {
    const mode = $('financeTripMode').value;
    return mode === 'Group'
      ? checked('financeTripMembers')
      : [$('financeTripHolder').value].filter(Boolean);
  }

  function tripAdvanceTotal(tripId) {
    return db.advances.filter((entry) => activeFinanceRecord(entry) && tripAdvance(entry) && entry.tripId === tripId)
      .reduce((sum, entry) => sum + amountCents(entry), 0) / 100;
  }

  function saveTripAdvance() {
    const editing = tripEditRecord();
    const before = editing ? JSON.parse(JSON.stringify(editing)) : null;
    const mode = $('financeTripMode').value;
    const team = selectedTripTeam();
    const date = $('financeTripDate').value;
    const title = $('financeTripTitle').value.trim();
    const site = $('financeTripSite').value.trim();
    const returnDate = $('financeTripReturnDate').value;
    if (!title || !site || !date || !team.length) {
      return notice('Enter the trip title, date, destination, and employee(s).');
    }
    if (returnDate && returnDate < date) return notice('Expected return date cannot be before the trip date.');
    if (mode === 'Group' && !requireRoster(team, mode)) return;
    if (!requireRoster(team, mode)) return;
    if (editing) {
      const linked = db.expenses.concat(db.purchases).filter((entry) => entry.tripId === editing.id);
      if (linked.some((entry) => (entry.members || []).some((id) => !team.includes(id)))) {
        return notice('This trip already has entries for a selected employee. Keep those employees on the trip or remove the linked entries first.');
      }
    }
    const submissionKey = JSON.stringify([
      current, mode, team.slice().sort(), date, $('financeTripJobId').value.trim(),
      title, $('financeTripType').value, site, $('financeTripStart').value.trim()
    ]);
    if (duplicateSubmission(db.trips, submissionKey, editing?.id)) {
      return notice('This trip has already been submitted.');
    }
    const entry = editing || { id: uid(), type: 'trip' };
    Object.assign(entry, {
      employee: editing ? editing.employee : current,
      members: team,
      participantPhones: team,
      mode,
      date,
      jobId: $('financeTripJobId').value.trim(),
      tripTitle: title,
      tripType: $('financeTripType').value,
      tripSite: site,
      startingLocation: $('financeTripStart').value.trim(),
      purpose: $('financeTripPurpose').value.trim(),
      expectedReturnDate: returnDate,
      submissionKey,
      status: $('financeTripStatus').value,
      createdBy: editing ? editing.createdBy : current,
      createdAt: editing ? editing.createdAt : Date.now(),
      updatedAt: Date.now()
    });
    if (!editing) db.trips.push(entry);
    else appendFinanceAudit('EDIT', 'trip', entry, before);
    selectedTripId = entry.id;
    advanceEditId = '';
    save();
    render();
  }

  function saveIssuedTripAdvance() {
    if (!owner()) return notice('Only the Owner can issue trip advances.');
    const editing = advanceEditId
      ? db.advances.find((record) => activeFinanceRecord(record) && record.id === advanceEditId && tripAdvance(record))
      : null;
    const before = editing ? JSON.parse(JSON.stringify(editing)) : null;
    const tripId = $('financeAdvanceTrip').value;
    const trip = tripsForPicker().find((entry) => entry.id === tripId);
    const recipient = $('financeAdvanceRecipient').value;
    const amount = Number($('financeAdvanceAmount').value);
    const date = $('financeAdvanceDate').value;
    if (!trip || !recipient || !Number.isFinite(amount) || amount <= 0 || !date) {
      return notice('Select a trip and recipient, then enter a valid amount and date.');
    }
    if (!tripMembers(trip).includes(recipient)) {
      return notice('The advance recipient must be a participant in the selected trip.');
    }
    if (!dateAllowed(date)) return notice('Advance date cannot be in the future.');
    const totalCents = cents(amount);
    const submissionKey = JSON.stringify([
      trip.id, recipient, totalCents, date, $('financeAdvancePaymentMethod').value,
      $('financeAdvanceReference').value.trim(), $('financeAdvanceRemarks').value.trim()
    ]);
    if (duplicateSubmission(db.advances, submissionKey, editing?.id)) {
      return notice('This advance has already been submitted.');
    }
    const record = editing || { id: uid(), type: 'advance' };
    if (!editing && db.advances.some((entry) => entry.id === record.id)) {
      return notice('This advance was already submitted.');
    }
    Object.assign(record, {
      type: 'advance',
      kind: 'Trip Advance Received',
      tripId: trip.id,
      tripTitle: trip.tripTitle,
      recipientPhone: recipient,
      holder: recipient,
      employee: current,
      members: [recipient],
      shares: [{ employee: recipient, amount: fromCents(totalCents) }],
      amount: fromCents(totalCents),
      amountCents: totalCents,
      submissionKey,
      date,
      paymentMethod: $('financeAdvancePaymentMethod').value,
      referenceNumber: $('financeAdvanceReference').value.trim(),
      remarks: $('financeAdvanceRemarks').value.trim(),
      issuedBy: current,
      status: 'Issued',
      createdBy: editing ? editing.createdBy : current,
      createdAt: editing ? editing.createdAt : Date.now(),
      updatedAt: Date.now()
    });
    if (!editing) db.advances.push(record);
    else appendFinanceAudit('EDIT', 'advance', record, before);
    if (!Array.isArray(db.employeeLedgerTransactions)) db.employeeLedgerTransactions = [];
    const ledgerId = `advance_${record.id}`;
    const ledger = db.employeeLedgerTransactions.find((entry) => entry.id === ledgerId);
    const transaction = {
      id: ledgerId,
      employeePhone: recipient,
      tripId: trip.id,
      transactionType: 'advance_received',
      amountCents: totalCents,
      date,
      referenceDocumentId: record.id,
      createdBy: current,
      status: 'Confirmed',
      createdAt: Date.now()
    };
    if (ledger) Object.assign(ledger, transaction);
    else db.employeeLedgerTransactions.push(transaction);
    advanceEditId = '';
    selectedTripId = trip.id;
    save();
    render();
  }

  function savePersonalAdvance() {
    const editing = personalEditRecord();
    const before = editing ? JSON.parse(JSON.stringify(editing)) : null;
    const kind = $('financePersonalKind').value;
    const holder = $('financePersonalEmployee').value;
    const amount = Number($('financePersonalAmount').value);
    const date = $('financePersonalDate').value;
    if (!holder || !Number.isFinite(amount) || amount <= 0 || !date) {
      return notice('Select an employee, date, and a valid amount.');
    }
    if (!dateAllowed(date)) {
      return notice(owner() ? 'Date cannot be in the future.' : 'Employees can submit personal entries for today only.');
    }
    if (kind === 'Transfer Trip Balance to Salary Advance' && !owner()) {
      return notice('Only the Owner can transfer a trip balance to salary advance.');
    }
    const submissionKey = JSON.stringify([
      kind, holder, cents(amount), date, $('financePersonalTrip').value || '',
      $('financePersonalReason').value.trim()
    ]);
    if (duplicateSubmission(db.advances, submissionKey, editing?.id)) {
      return notice('This salary advance entry has already been submitted.');
    }
    const entry = editing || { id: uid() };
    Object.assign(entry, {
      employee: editing ? editing.employee : current,
      holder,
      members: [holder],
      shares: equalShares(amount, [holder]),
      mode: 'Individual',
      date,
      kind,
      amount,
      reason: $('financePersonalReason').value.trim(),
      tripId: $('financePersonalTrip').value || '',
      submissionKey,
      status: owner() ? 'Confirmed' : editing ? editing.status : 'Pending Owner Verification',
      createdBy: editing ? editing.createdBy : current,
      createdAt: editing ? editing.createdAt : Date.now(),
      updatedAt: Date.now()
    });
    if (!editing) db.advances.push(entry);
    else appendFinanceAudit('EDIT', 'advance', entry, before);
    if (entry.status === 'Confirmed' && ['Salary Advance Received', 'Return to Owner'].includes(kind)) {
      if (!Array.isArray(db.employeeLedgerTransactions)) db.employeeLedgerTransactions = [];
      const transactionId = `personal_${entry.id}`;
      const existing = db.employeeLedgerTransactions.find((transaction) => transaction.id === transactionId);
      const transaction = {
        id: transactionId,
        employeePhone: holder,
        tripId: entry.tripId || '',
        transactionType: kind === 'Salary Advance Received' ? 'salary_advance_received' : 'salary_advance_returned',
        amountCents: (kind === 'Salary Advance Received' ? 1 : -1) * cents(amount),
        date,
        referenceDocumentId: entry.id,
        createdBy: current,
        status: 'Confirmed',
        createdAt: existing ? existing.createdAt : Date.now(),
        updatedAt: Date.now()
      };
      if (existing) Object.assign(existing, transaction);
      else db.employeeLedgerTransactions.push(transaction);
    }
    advanceEditId = '';
    save();
    render();
  }

  window.saveAdvance = function saveAdvance() {
    if (advanceTab === 'trip') saveTripAdvance();
    else if (advanceTab === 'issue') saveIssuedTripAdvance();
    else savePersonalAdvance();
  };

  window.setFinanceAdvanceTab = setAdvanceTab;

  window.openTripSummary = function openTripSummary(id) {
    const trip = tripRows().find((record) => record.id === id);
    if (!trip) return notice('This trip is unavailable for your account.');
    selectedTripId = id;
    expenseTab = 'summary';
    page = 'expenses';
    render();
  };

  function tripSummaryMarkup(trip) {
    const expenses = db.expenses.filter((entry) =>
      entry.tripId === trip.id && summaryDateMatches(entry) &&
      (!summaryCategory || entry.category === summaryCategory ||
        summaryCategory === 'Food' && entry.category === 'Fooding')
    );
    const purchases = db.purchases.filter((entry) =>
      entry.tripId === trip.id && summaryDateMatches(entry) &&
      (!summaryCategory || summaryCategory === 'Material')
    );
    const allTransactions = db.advances.concat(db.settlements).filter((entry) =>
      entry.tripId === trip.id && summaryDateMatches(entry)
    );
    const summary = tripBreakdown(trip, expenses, purchases, allTransactions);
    const settlementStatus = summary.balance > 0
      ? 'Employee return due'
      : summary.balance < 0
        ? 'Reimbursement due'
        : 'Settled';
    const team = (trip.participantPhones || trip.members || [trip.holder]).filter(Boolean);
    const categoryRows = ['Travel', 'Food', 'Hotel', 'Fuel', 'Parking / Toll', 'Local Transport', 'Other']
      .map((category) => [esc(category), money(summary.categories[category] || 0)]);
    categoryRows.push(['Material Purchases (company cost)', money(summary.materialTotal)]);
    const memberRows = summary.employees.map((employee) => [
      esc(people[employee.employee] || employee.employee),
      money(employee.advance),
      money(employee.spent),
      money(employee.settled),
      money(employee.balance)
    ]);
    const advanceRows = db.advances.filter((entry) =>
      activeFinanceRecord(entry) && tripAdvance(entry) && entry.tripId === trip.id && summaryDateMatches(entry)
    )
      .map((entry) => [
        esc(people[entry.recipientPhone || entry.holder] || entry.recipientPhone || entry.holder || '—'),
        esc(entry.date || '—'),
        money(amountCents(entry) / 100),
        esc(entry.paymentMethod || '—'),
        esc(entry.referenceNumber || '—')
      ]);
    const settlementRows = db.settlements.filter((entry) =>
      activeFinanceRecord(entry) && entry.tripId === trip.id && summaryDateMatches(entry)
    ).map((entry) => [
      esc(people[entry.employeePhone] || entry.employeePhone || '—'),
      esc(entry.date || '—'),
      esc(entry.kind || '—'),
      money(amountCents(entry) / 100),
      ownerEntryActions('settlement', entry.id)
    ]);
    return `<div class="card finance-trip-summary">
      <div class="finance-summary-heading">
        <button class="alt" type="button" onclick="go('ledger')">← Trips</button>
        <h2>Trip Summary</h2>
      </div>
      <div class="finance-trip-meta">
        <div><small>Trip</small><b>${esc(trip.tripTitle || '—')}</b></div>
        <div><small>Trip Date</small><b>${esc(trip.date || '—')}</b></div>
        <div><small>Trip Type</small><b>${esc(trip.tripType || '—')}</b></div>
        <div><small>Employees</small><b>${esc(team.map((id) => people[id] || id).join(', '))}</b></div>
        <div><small>Job ID</small><b>${esc(trip.jobId || '—')}</b></div>
        <div><small>Destination</small><b>${esc(trip.tripSite || '—')}</b></div>
        <div><small>Starting Location</small><b>${esc(trip.startingLocation || '—')}</b></div>
        <div><small>Purpose</small><b>${esc(trip.purpose || '—')}</b></div>
        <div><small>Expected Return</small><b>${esc(trip.expectedReturnDate || '—')}</b></div>
        <div><small>Status</small><b>${esc(trip.status || 'Planned')}</b></div>
      </div>
      <h3>Advances Issued</h3>
      ${table(['Actual Recipient', 'Date', 'Amount', 'Payment Method', 'Reference'], advanceRows)}
      <h3>Settlements</h3>
      ${table(['Employee', 'Date', 'Type', 'Amount', 'Action'], settlementRows)}
      <h3>Expense Summary</h3>
      <div class="fields">
        ${field('From date', 'financeSummaryDateFrom', 'date', summaryDateFrom, '')}
        ${field('To date', 'financeSummaryDateTo', 'date', summaryDateTo, '')}
        ${selectField('Category', 'financeSummaryCategory', [
          { value: '', label: 'All categories' },
          ...['Travel', 'Food', 'Hotel', 'Fuel', 'Parking / Toll', 'Local Transport', 'Other', 'Material'].map((value) => ({ value, label: value }))
        ], summaryCategory)}
      </div>
      ${table(['Category', 'Total'], categoryRows)}
      <div class="finance-balance-grid">
        <div><small>Advances Issued</small><b>${money(summary.advance)}</b></div>
        <div><small>Approved Trip Expenses</small><b>${money(summary.spent)}</b></div>
        <div><small>Material Purchases (separate)</small><b>${money(summary.materialTotal)}</b></div>
        <div><small>Settlement Recorded</small><b>${money(summary.settled)}</b></div>
        <div class="${summary.balance < 0 ? 'is-over' : ''}"><small>Net Advance Balance</small><b>${money(summary.balance)}</b></div>
        <div><small>Settlement Status</small><b>${esc(settlementStatus)}</b></div>
      </div>
      <h3>Employee Balance</h3>
      ${table(['Employee / Recipient', 'Advances Received', 'Approved Allocations', 'Settled', 'Balance / Reimbursement'], memberRows)}
      <div class="actions">
        <button type="button" onclick="addExpenseForTrip('${esc(trip.id)}')">Add Expense</button>
        <button class="alt" type="button" onclick="addPurchaseForTrip('${esc(trip.id)}')">Material Purchase</button>
        ${owner() ? `<button class="alt" type="button" onclick="addSettlementForTrip('${esc(trip.id)}')">Record Settlement</button>` : ''}
      </div>
      ${ownerEntryActions('trip', trip.id)}
    </div>`;
  }

  function goExpenseEntry(tripId) {
    selectedTripId = tripId || '';
    expenseTab = 'entry';
    expenseEditId = '';
    page = 'expenses';
    render();
  }

  window.addExpenseForTrip = function addExpenseForTrip(id) {
    goExpenseEntry(id);
  };

  window.addPurchaseForTrip = function addPurchaseForTrip(id) {
    selectedTripId = id || '';
    purchaseEditId = '';
    loadedPurchaseId = null;
    page = 'purchases';
    render();
  };

  window.addSettlementForTrip = function addSettlementForTrip(id) {
    if (!owner()) return notice('Only the Owner can record a settlement.');
    selectedTripId = id || '';
    advanceTab = 'settlement';
    page = 'ledger';
    render();
  };

  window.setFinanceExpenseTab = function setFinanceExpenseTab(tab) {
    expenseTab = tab === 'summary' ? 'summary' : 'entry';
    expenseEditId = '';
    render();
  };

  window.selectFinanceTrip = function selectFinanceTrip(id) {
    selectedTripId = id || '';
    expenseEditId = '';
    render();
  };

  function expenseEntryMarkup(trip, editing) {
    const roster = trip ? tripMembers(trip) : activeEmployees();
    const defaultTeam = editing && Array.isArray(editing.members)
      ? editing.members
      : trip ? (tripMembers(trip).includes(current) ? [current] : []) : [current];
    const mode = editing ? editing.mode || 'Individual' : 'Individual';
    const individualId = editing ? (editing.members || [current])[0] : defaultTeam[0] || current;
    const category = editing ? editing.category : 'Travel';
    const categories = ['Travel', 'Food', 'Hotel', 'Fuel', 'Parking / Toll', 'Local Transport', 'Other'];
    const detailFields = trip ? '' : `
      ${field('Trip / Work Title', 'financeExpenseTitle', 'text', editing ? editing.title : '', 'maxlength="120"')}
      ${field('Site / City', 'financeExpenseSite', 'text', editing ? editing.site : '', 'maxlength="160"')}`;
    const tripHeader = trip
      ? `<div class="finance-selected-trip"><b>${esc(trip.tripTitle || 'Trip')}</b><span>${esc(trip.tripType || '')} · ${esc(trip.tripSite || '')}</span><small>Employees: ${esc((trip.participantPhones || trip.members || [trip.holder]).filter(Boolean).map((id) => people[id] || id).join(', '))}</small></div>`
      : '<p class="muted">Choose an existing trip or record a general expense.</p>';
    const memberControl = `
      <div id="financeExpenseIndividualWrap" class="${mode === 'Group' ? 'hidden' : ''}">
        ${selectField('Employee', 'financeExpenseEmployee', employeeChoices(roster.length ? roster : [current], individualId), individualId)}
      </div>
      <div id="financeExpenseMembersWrap" class="${mode === 'Group' ? '' : 'hidden'}">
        <h3>Split Among Employees</h3>${teamChecks('financeExpenseMembers', roster, defaultTeam)}
      </div>`;
    return `<div class="card finance-form-card">
      <h2>${editing ? 'Edit Trip Expense' : 'Trip Expense Entry'}</h2>
      ${tripOptionList('financeExpenseTrip', true)}
      ${tripHeader}
      <div class="fields">
        ${detailFields}
        ${selectField('Expense Type *', 'financeExpenseCategory', categories, category)}
        ${selectField('Entry Mode', 'financeExpenseMode', ['Individual', 'Group'], mode)}
        ${field('Amount (₹) *', 'financeExpenseAmount', 'number', editing ? editing.amount : '', 'min="0.01" step="0.01"')}
        ${field('Description / Bus / Train / Fuel', 'financeExpenseDescription', 'text', editing ? editing.description : '', 'maxlength="240"')}
        ${dateField('Expense Date *', 'financeExpenseDate', editing ? editing.date : today(), false)}
        ${selectField('Paid By *', 'financeExpensePaidBy', employeeChoices(
          owner() ? Array.from(new Set(roster.concat(defaultTeam, [current]).filter(Boolean))) : [current],
          editing ? editing.paidBy || current : current
        ), editing ? editing.paidBy || current : current)}
        ${selectField('Payment Method', 'financeExpensePaymentMethod', ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Other'], editing ? editing.paymentMethod || 'Cash' : 'Cash')}
      </div>
      ${memberControl}
      <div id="financeExpenseAdvanceAssignments"></div>
      <div><label for="financeExpenseReceipt">Receipt image (optional)</label><input id="financeExpenseReceipt" type="file" accept="image/*"></div>
      ${rosterMessage()}
      <p id="financeExpenseSplitPreview" class="muted" aria-live="polite"></p>
      <p class="muted">Group expenses are split only among selected employees. Historical dates are allowed. Technician submissions require Owner approval before they affect balances.</p>
      <div class="actions">
        <button type="button" onclick="saveExpense()">${editing ? 'Update Expense' : 'Add Expense'}</button>
        ${editing ? '<button class="alt" type="button" onclick="cancelFinanceEdit()">Cancel</button>' : ''}
      </div>
    </div>`;
  }

  function visibleExpenses() {
    return db.expenses.filter((record) => activeFinanceRecord(record) && visible(record));
  }

  function expenseTableRows(records) {
    return records.slice().reverse().map((entry) => [
      esc(entry.date || '—'),
      esc(entry.category || '—'),
      esc(entry.tripTitle || entry.title || 'General'),
      money(entry.amount),
      esc((entry.members || []).map((id) => people[id] || id).join(', ')),
      esc(shareText(entry)),
      `${esc(entry.status || 'Recorded')}${owner() && entry.status === 'Pending Approval'
        ? `<div class="finance-row-actions"><button type="button" onclick="reviewFinanceExpense('${esc(entry.id)}','Approved')">Approve</button><button class="danger" type="button" onclick="reviewFinanceExpense('${esc(entry.id)}','Rejected')">Reject</button></div>`
        : ''}${ownerEntryActions('expense', entry.id)}`
    ]);
  }

  function updateExpensePreview() {
    const preview = $('financeExpenseSplitPreview');
    if (!preview) return;
    const mode = $('financeExpenseMode').value;
    const team = mode === 'Group'
      ? checked('financeExpenseMembers')
      : [$('financeExpenseEmployee') ? $('financeExpenseEmployee').value : current].filter(Boolean);
    const amount = Number($('financeExpenseAmount').value);
    preview.textContent = !team.length || !Number.isFinite(amount) || amount <= 0
      ? 'Select employee(s) and enter an amount to preview the split.'
      : `${mode} · ${money(amount)} total · ${shareText({ amount, members: team })}`;
  }

  function updateExpenseMode() {
    const group = $('financeExpenseMode').value === 'Group';
    const memberWrap = $('financeExpenseMembersWrap');
    const individualWrap = $('financeExpenseIndividualWrap');
    memberWrap.classList.toggle('hidden', !group);
    individualWrap.classList.toggle('hidden', group);
    updateExpensePreview();
    updateExpenseAdvanceAssignments();
  }

  function updateExpenseAdvanceAssignments() {
    const container = $('financeExpenseAdvanceAssignments');
    if (!container) return;
    const editing = expenseEditId
      ? db.expenses.find((entry) => activeFinanceRecord(entry) && entry.id === expenseEditId && owner())
      : null;
    const team = expenseTeam();
    container.innerHTML = team.map((employee, index) => {
      const currentAllocation = editing?.allocations?.find((allocation) =>
        (allocation.employeePhone || allocation.employee) === employee
      );
      const advances = db.advances.filter((entry) =>
        activeFinanceRecord(entry) && tripAdvance(entry) &&
        (entry.recipientPhone || entry.holder) === employee &&
        (!selectedTripId || entry.tripId === selectedTripId)
      );
      return `<div class="fields">
        <div><label for="financeExpenseAdvance${index}">Charge ${esc(people[employee] || employee)}'s share against</label>
        <select id="financeExpenseAdvance${index}">
          <option value="">No advance (reimbursement balance)</option>
          ${advances.map((advance) => `<option value="${esc(advance.id)}" ${currentAllocation?.advanceId === advance.id ? 'selected' : ''}>${esc(advance.tripTitle || 'Trip')} · ${esc(advance.date || '')} · ${money(amountCents(advance) / 100)}</option>`).join('')}
        </select></div>
      </div>`;
    }).join('');
  }

  window.expenses = function expenses() {
    const editing = expenseEditId
      ? db.expenses.find((entry) => activeFinanceRecord(entry) && entry.id === expenseEditId && owner())
      : null;
    if (editing && editing.tripId) selectedTripId = editing.tripId;
    const trip = selectedTrip();
    if (expenseTab === 'summary') {
      const summaryChoices = [{ value: '', label: 'Choose a trip' }].concat(
        tripsForPicker().map((entry) => ({
          value: entry.id,
          label: `${entry.tripTitle || 'Trip'} · ${entry.date || ''}`
        }))
      );
      $('screen').innerHTML = `<div class="finance-tabs" role="tablist" aria-label="Expense view">
        <button type="button" onclick="setFinanceExpenseTab('entry')">Add Expense</button>
        <button class="selected" type="button" onclick="setFinanceExpenseTab('summary')">Expense Summary</button>
      </div>
      ${trip ? tripSummaryMarkup(trip) : `<div class="card"><h2>Expense Summary</h2><p class="muted">Select a trip to see its advance, category totals, employee shares, and remaining balance.</p>${selectField('Trip', 'financeSummaryTrip', summaryChoices, selectedTripId)}<div class="actions"><button type="button" onclick="selectFinanceTrip(document.getElementById('financeSummaryTrip').value)">Show Summary</button></div></div>`}
      <div class="card"><h3>Expense Entries</h3>${table(['Date', 'Type', 'Trip', 'Total', 'Employees', 'Per-person split', 'Action'], expenseTableRows(trip ? visibleExpenses().filter((entry) =>
        entry.tripId === trip.id && summaryDateMatches(entry) &&
        (!summaryCategory || entry.category === summaryCategory ||
          summaryCategory === 'Food' && entry.category === 'Fooding')
      ) : visibleExpenses()))}</div>`;
      const summaryTrip = $('financeSummaryTrip');
      if (summaryTrip) summaryTrip.addEventListener('change', () => { selectedTripId = summaryTrip.value; });
      const dateFrom = $('financeSummaryDateFrom');
      const dateTo = $('financeSummaryDateTo');
      const category = $('financeSummaryCategory');
      if (dateFrom) dateFrom.addEventListener('change', () => { summaryDateFrom = dateFrom.value; render(); });
      if (dateTo) dateTo.addEventListener('change', () => { summaryDateTo = dateTo.value; render(); });
      if (category) category.addEventListener('change', () => { summaryCategory = category.value; render(); });
      return;
    }
    const records = visibleExpenses();
    $('screen').innerHTML = `<div class="finance-tabs" role="tablist" aria-label="Expense view">
      <button class="selected" type="button" onclick="setFinanceExpenseTab('entry')">Add Expense</button>
      <button type="button" onclick="setFinanceExpenseTab('summary')">Expense Summary</button>
    </div>
    ${expenseEntryMarkup(trip, editing)}
    <div class="card"><h3>Expenses</h3>${table(['Date', 'Type', 'Trip', 'Total', 'Employees', 'Per-person split', 'Action'], expenseTableRows(records))}</div>`;
    const tripSelect = $('financeExpenseTrip');
    tripSelect.addEventListener('change', () => {
      selectedTripId = tripSelect.value;
      expenseEditId = '';
      render();
    });
    $('financeExpenseMode').addEventListener('change', updateExpenseMode);
    $('financeExpenseAmount').addEventListener('input', updateExpensePreview);
    document.querySelectorAll('input[name="financeExpenseMembers"]').forEach((input) =>
      input.addEventListener('change', () => {
        updateExpensePreview();
        updateExpenseAdvanceAssignments();
      })
    );
    const individual = $('financeExpenseEmployee');
    if (individual) individual.addEventListener('change', () => {
      updateExpensePreview();
      updateExpenseAdvanceAssignments();
    });
    updateExpensePreview();
    updateExpenseAdvanceAssignments();
  };

  function expenseTeam() {
    const mode = $('financeExpenseMode').value;
    const trip = selectedTrip();
    const team = mode === 'Group'
      ? checked('financeExpenseMembers')
      : [$('financeExpenseEmployee') ? $('financeExpenseEmployee').value : current].filter(Boolean);
    if (trip && team.some((employee) => !tripMembers(trip).includes(employee))) {
      notice('Choose only employees assigned to this trip.');
      return [];
    }
    return team;
  }

  window.saveExpense = function saveExpense() {
    const editing = expenseEditId
      ? db.expenses.find((entry) => activeFinanceRecord(entry) && entry.id === expenseEditId && owner())
      : null;
    const before = editing ? JSON.parse(JSON.stringify(editing)) : null;
    const trip = selectedTrip();
    const mode = $('financeExpenseMode').value;
    const team = expenseTeam();
    const amount = Number($('financeExpenseAmount').value);
    const date = $('financeExpenseDate').value;
    const category = $('financeExpenseCategory').value;
    if (!team.length || !Number.isFinite(amount) || amount <= 0 || !date) {
      return notice('Select employee(s), date, and a valid amount.');
    }
    if (!validHistoricalDate(date)) {
      return notice('Enter a valid expense date that is not in the future.');
    }
    if (mode === 'Group' && !requireRoster(team, mode)) return;
    if (!requireRoster(team, mode)) return;
    const title = trip ? trip.tripTitle : $('financeExpenseTitle').value.trim();
    const site = trip ? trip.tripSite : $('financeExpenseSite').value.trim();
    const totalCents = cents(amount);
    const description = $('financeExpenseDescription').value.trim();
    const paidBy = $('financeExpensePaidBy').value;
    const record = editing || { id: uid(), type: 'expense' };
    if (!editing && db.expenses.some((entry) => entry.id === record.id)) {
      return notice('This expense was already submitted.');
    }
    const allocations = equalShares(fromCents(totalCents), team).map((share) => {
      const advanceId = $(`financeExpenseAdvance${team.indexOf(share.employee)}`)?.value || '';
      if (advanceId) {
        const advance = db.advances.find((entry) =>
          activeFinanceRecord(entry) && entry.id === advanceId && tripAdvance(entry) &&
          entry.tripId === (trip ? trip.id : '') &&
          (entry.recipientPhone || entry.holder) === share.employee
        );
        if (!advance) return null;
      }
      return {
        employeePhone: share.employee,
        amountCents: cents(share.amount),
        advanceId
      };
    });
    if (allocations.some((allocation) => !allocation)) {
      return notice('Each selected advance must belong to the employee and trip receiving that expense allocation.');
    }
    const paymentMethod = $('financeExpensePaymentMethod').value;
    const submissionKey = JSON.stringify([
      current, trip?.id || '', mode, team, date, category, totalCents,
      description, paidBy, paymentMethod, allocations.map((allocation) => allocation.advanceId)
    ]);
    if (duplicateSubmission(db.expenses, submissionKey, editing?.id)) {
      return notice('This expense has already been submitted.');
    }
    Object.assign(record, {
      type: 'expense',
      employee: editing ? editing.employee : current,
      members: team,
      allocations,
      shares: allocations.map((allocation) => ({
        employee: allocation.employeePhone,
        amount: fromCents(allocation.amountCents)
      })),
      entryMode: mode,
      mode,
      date,
      tripId: trip ? trip.id : '',
      site,
      title,
      tripTitle: title,
      category,
      amount: fromCents(totalCents),
      totalCents,
      paidBy: $('financeExpensePaidBy').value,
      paymentMethod,
      receiptPath: editing ? editing.receiptPath || '' : '',
      description,
      submissionKey,
      status: owner() ? 'Approved' : editing ? editing.status : 'Pending Approval',
      createdBy: editing ? editing.createdBy : current,
      createdAt: editing ? editing.createdAt : Date.now(),
      updatedAt: Date.now()
    });
    if (!editing) db.expenses.push(record);
    else appendFinanceAudit('EDIT', 'expense', record, before);
    if (!Array.isArray(db.expenseAllocations)) db.expenseAllocations = [];
    db.expenseAllocations = db.expenseAllocations.filter((allocation) =>
      allocation.expenseId !== record.id
    ).concat(allocations.map((allocation) => ({
      id: `${record.id}_${allocation.employeePhone}`,
      expenseId: record.id,
      tripId: record.tripId,
      employeePhone: allocation.employeePhone,
      amountCents: allocation.amountCents,
      advanceId: allocation.advanceId,
      status: record.status
    })));
    if (record.status === 'Approved') syncExpenseLedger(record, current);
    expenseEditId = '';
    expenseTab = 'entry';
    save();
    render();
  };

  window.reviewFinanceExpense = function reviewFinanceExpense(id, status) {
    if (!owner()) return notice('Only the Owner can approve or reject expenses.');
    if (!['Approved', 'Rejected'].includes(status)) return notice('Choose a valid expense decision.');
    const record = db.expenses.find((entry) => activeFinanceRecord(entry) && entry.id === id);
    if (!record || record.status !== 'Pending Approval') {
      return notice('This expense is no longer awaiting review.');
    }
    const before = JSON.parse(JSON.stringify(record));
    record.status = status;
    record.reviewedBy = current;
    record.reviewedAt = Date.now();
    record.updatedAt = Date.now();
    if (status === 'Approved') {
      syncExpenseLedger(record, current);
    }
    (db.expenseAllocations || []).forEach((allocation) => {
      if (allocation.expenseId === record.id) allocation.status = status;
    });
    appendFinanceAudit(status === 'Approved' ? 'APPROVE' : 'REJECT', 'expense', record, before);
    save();
    render();
  };

  window.updateExpenseMode = updateExpenseMode;
  window.updateExpenseSplitPreview = updateExpensePreview;

  function centsTotalForLines(lines) {
    return lines.reduce((sum, line) => {
      const qty = Number(line.qty);
      const price = Number(line.price);
      return sum + Math.round(qty * price * 100);
    }, 0);
  }

  function purchaseValues() {
    if ($('financePurchaseMode').value === 'Cumulative') {
      const amount = Number($('financePurchaseCumulative').value);
      const tax = Number($('financePurchaseTax')?.value || 0);
      return {
        mode: 'Cumulative',
        subtotalCents: Number.isFinite(amount) ? cents(amount) : 0,
        taxCents: Number.isFinite(tax) ? cents(tax) : 0,
        amountCents: Number.isFinite(amount) && Number.isFinite(tax)
          ? cents(amount) + cents(tax)
          : 0,
        items: $('financePurchaseDescription').value.trim()
          ? [{ description: $('financePurchaseDescription').value.trim(), qty: 1, price: amount, total: fromCents(cents(amount)) }]
          : []
      };
    }
    const items = purchaseLines.map((line, index) => {
      const description = $(`financePurchaseItem${index}`)?.value.trim() || '';
      const qty = Number($(`financePurchaseQty${index}`)?.value);
      const unit = $(`financePurchaseUnit${index}`)?.value.trim() || '';
      const price = Number($(`financePurchasePrice${index}`)?.value);
      return { description, qty, unit, price, total: fromCents(Math.round(qty * price * 100)) };
    });
    const tax = Number($('financePurchaseTax')?.value || 0);
    return {
      mode: 'Item-wise',
      items,
      subtotalCents: centsTotalForLines(items),
      taxCents: Number.isFinite(tax) ? cents(tax) : 0,
      amountCents: centsTotalForLines(items) + (Number.isFinite(tax) ? cents(tax) : 0)
    };
  }

  function purchaseTeam() {
    return [$('financePurchaseEmployee').value].filter(Boolean);
  }

  function updatePurchasePreview() {
    const preview = $('financePurchaseSplitPreview');
    if (!preview) return;
    const purchase = purchaseValues();
    const team = purchaseTeam();
    const amount = fromCents(purchase.amountCents);
    purchase.items.forEach((item, index) => {
      const lineTotal = $(`financePurchaseLineTotal${index}`);
      if (lineTotal) lineTotal.textContent = money(item.total);
    });
    preview.textContent = !team.length || amount <= 0
      ? 'Add item details and select a purchaser to preview the company cost.'
      : `${money(amount)} company/project cost · no personal employee split`;
    $('financePurchaseTotal').textContent = money(amount);
  }

  function purchaseItemRows() {
    return purchaseLines.map((line, index) => `
      <tr>
        <td>${index + 1}</td>
        <td><input id="financePurchaseItem${index}" aria-label="Item ${index + 1} description" value="${esc(line.description || '')}" maxlength="160"></td>
        <td><input id="financePurchaseQty${index}" aria-label="Item ${index + 1} quantity" type="number" min="0.01" step="0.01" value="${esc(line.qty ?? 1)}"></td>
        <td><input id="financePurchaseUnit${index}" aria-label="Item ${index + 1} unit" value="${esc(line.unit || '')}" maxlength="30"></td>
        <td><input id="financePurchasePrice${index}" aria-label="Item ${index + 1} unit price" type="number" min="0" step="0.01" value="${esc(line.price ?? 0)}"></td>
        <td><span id="financePurchaseLineTotal${index}">${money(Math.round(Number(line.qty || 0) * Number(line.price || 0) * 100) / 100)}</span></td>
        <td><button class="danger" type="button" onclick="removePurchaseItem(${index})" ${purchaseLines.length < 2 ? 'disabled' : ''} aria-label="Remove item ${index + 1}">×</button></td>
      </tr>`).join('');
  }

  function setPurchaseMode(mode) {
    purchaseMode = mode === 'Cumulative' ? 'Cumulative' : 'Item-wise';
    const selection = $('financePurchaseMode');
    if (selection) selection.value = purchaseMode;
    const itemSection = $('financePurchaseItemsWrap');
    const cumulativeSection = $('financePurchaseCumulativeWrap');
    if (itemSection) itemSection.classList.toggle('hidden', purchaseMode !== 'Item-wise');
    if (cumulativeSection) cumulativeSection.classList.toggle('hidden', purchaseMode !== 'Cumulative');
    $('financeItemWiseTab')?.classList.toggle('selected', purchaseMode === 'Item-wise');
    $('financeCumulativeTab')?.classList.toggle('selected', purchaseMode === 'Cumulative');
    updatePurchasePreview();
  }

  function drawPurchaseLines() {
    const body = $('financePurchaseItems');
    if (body) body.innerHTML = purchaseItemRows();
    purchaseLines.forEach((line, index) => {
      [`financePurchaseItem${index}`, `financePurchaseQty${index}`, `financePurchaseUnit${index}`, `financePurchasePrice${index}`]
        .forEach((id) => $(id).addEventListener('input', updatePurchasePreview));
    });
    updatePurchasePreview();
  }

  window.addPurchaseItem = function addPurchaseItem() {
    const values = purchaseValues();
    if (values.mode === 'Item-wise') {
      purchaseLines.push({ description: '', qty: 1, price: 0 });
      drawPurchaseLines();
    }
  };

  window.removePurchaseItem = function removePurchaseItem(index) {
    if (purchaseLines.length <= 1) return;
    purchaseLines.splice(index, 1);
    drawPurchaseLines();
  };

  window.setPurchaseMode = setPurchaseMode;
  window.updatePurchaseSplitPreview = updatePurchasePreview;

  function purchaseEditRecord() {
    return purchaseEditId
      ? db.purchases.find((record) => activeFinanceRecord(record) && record.id === purchaseEditId && owner())
      : null;
  }

  function purchaseItems(record) {
    if (Array.isArray(record.items) && record.items.length) {
      return record.items.map((item) => ({
        description: item.description || '',
        qty: Number(item.qty || 1),
        unit: item.unit || '',
        price: Number(item.price || 0)
      }));
    }
    if (record.mode === 'Item-wise') {
      return [{ description: record.item || '', qty: Number(record.qty || 1), unit: record.unit || '', price: Number(record.price || 0) }];
    }
    return [];
  }

  window.purchases = function purchases() {
    const editing = purchaseEditRecord();
    if (editing && loadedPurchaseId !== editing.id) {
      purchaseLines = purchaseItems(editing);
      if (!purchaseLines.length) purchaseLines = [{ description: '', qty: 1, price: 0 }];
      purchaseMode = editing.mode === 'Cumulative' ? 'Cumulative' : 'Item-wise';
      selectedTripId = editing.tripId || '';
      loadedPurchaseId = editing.id;
    } else if (!editing) {
      purchaseLines = [{ description: '', qty: 1, price: 0 }];
      purchaseMode = 'Item-wise';
      loadedPurchaseId = null;
    }
    const roster = activeEmployees();
    const employees = owner() ? roster : [current];
    const selectedEmployee = editing ? editing.purchaser || current : current;
    const records = db.purchases.filter((record) => activeFinanceRecord(record) && visible(record)).slice().reverse().map((record) => [
      esc(record.date || '—'),
      esc(record.vendor || '—'),
      esc((Array.isArray(record.items) && record.items.length
        ? record.items.map((item) => `${item.description} (${item.qty} ${item.unit || ''} × ${money(item.price)})`).join('; ')
        : record.item || '—')),
      money(record.total),
      esc(people[record.purchaser] || record.purchaser || '—'),
      ownerEntryActions('purchase', record.id)
    ]);
    const tripChoices = [{ value: '', label: 'Not linked to a trip' }].concat(
      tripsForPicker().map((trip) => ({
        value: trip.id,
        label: `${trip.tripTitle || 'Trip'} · ${trip.date || ''}`
      }))
    );
    $('screen').innerHTML = `${rosterMessage()}
      <div class="card finance-form-card">
        <h2>${editing ? 'Edit Material Purchase' : 'Material Purchase'}</h2>
        <div class="finance-tabs" role="tablist" aria-label="Purchase entry type">
          <button id="financeItemWiseTab" type="button" class="${purchaseMode === 'Item-wise' ? 'selected' : ''}" onclick="setPurchaseMode('Item-wise')">Item-wise Entry</button>
          <button id="financeCumulativeTab" type="button" class="${purchaseMode === 'Cumulative' ? 'selected' : ''}" onclick="setPurchaseMode('Cumulative')">Cumulative Entry<br><small>Total Only</small></button>
        </div>
        <input id="financePurchaseMode" type="hidden" value="${esc(purchaseMode)}">
        <h3>Purchase Details</h3>
        <div class="fields">
          ${field('Job ID', 'financePurchaseJobId', 'text', editing ? editing.jobId : '', 'maxlength="80"')}
          ${field('Shop / Vendor Name *', 'financePurchaseVendor', 'text', editing ? editing.vendor : '', 'maxlength="160"')}
          ${field('Address *', 'financePurchaseAddress', 'text', editing ? editing.address : '', 'maxlength="240"')}
          ${field('Bill / Invoice No.', 'financePurchaseBill', 'text', editing ? editing.bill : '', 'maxlength="100"')}
          ${dateField('Purchase Date *', 'financePurchaseDate', editing ? editing.date : today(), false)}
          ${selectField('Trip (optional)', 'financePurchaseTrip', tripChoices, editing ? editing.tripId || '' : selectedTripId)}
          ${selectField('Purchaser Employee', 'financePurchaseEmployee', employeeChoices(employees, selectedEmployee), selectedEmployee)}
        </div>
        <div id="financePurchaseItemsWrap" class="${purchaseMode === 'Item-wise' ? '' : 'hidden'}">
          <h3>Items</h3>
          <div class="scroll"><table class="finance-item-table"><thead><tr><th>S.No.</th><th>Item / Description *</th><th>Qty *</th><th>Unit</th><th>Unit Price (₹) *</th><th>Line Total (₹)</th><th></th></tr></thead><tbody id="financePurchaseItems"></tbody></table></div>
          <div class="actions"><button class="alt" type="button" onclick="addPurchaseItem()">+ Add Another Item</button></div>
        </div>
        <div id="financePurchaseCumulativeWrap" class="${purchaseMode === 'Cumulative' ? '' : 'hidden'}">
          <div class="fields">
            ${field('Item / Description', 'financePurchaseDescription', 'text', editing ? editing.item : '', 'maxlength="240"')}
            ${field('Cumulative Total before tax (₹) *', 'financePurchaseCumulative', 'number', editing && editing.mode === 'Cumulative' ? editing.subtotal ?? Number(editing.total || 0) - Number(editing.tax || 0) : '', 'min="0.01" step="0.01"')}
          </div>
        </div>
        <div class="fields">
          ${field('Tax / Additional Charge (₹)', 'financePurchaseTax', 'number', editing ? editing.tax : '0', 'min="0" step="0.01"')}
          ${field('Remarks', 'financePurchaseRemarks', 'text', editing ? editing.remarks : '', 'maxlength="300"')}
          <div><label for="financePurchaseInvoice">Invoice photograph (optional)</label><input id="financePurchaseInvoice" type="file" accept="image/*"></div>
        </div>
        <div class="finance-total">Total Amount (₹) <b id="financePurchaseTotal">₹0</b></div>
        <p id="financePurchaseSplitPreview" class="muted" aria-live="polite"></p>
        <p class="muted">Material purchases are company/project costs and are not split into personal employee expenses. Historical purchase dates are allowed.</p>
        <div class="actions">
          <button type="button" onclick="savePurchase()">${editing ? 'Update Purchase' : 'Save Purchase'}</button>
          ${editing ? '<button class="alt" type="button" onclick="cancelFinanceEdit()">Cancel</button>' : ''}
        </div>
      </div>
      <div class="card"><h3>Material Purchases</h3>${table(['Date', 'Shop', 'Items', 'Total', 'Purchaser', 'Action'], records)}</div>`;
    $('financePurchaseEmployee').addEventListener('change', updatePurchasePreview);
    $('financePurchaseCumulative').addEventListener('input', updatePurchasePreview);
    $('financePurchaseTax').addEventListener('input', updatePurchasePreview);
    $('financePurchaseTrip').addEventListener('change', (event) => {
      selectedTripId = event.target.value || '';
    });
    if (editing) purchaseLines = purchaseItems(editing);
    drawPurchaseLines();
    setPurchaseMode(purchaseMode);
  };

  window.savePurchase = function savePurchase() {
    const editing = purchaseEditRecord();
    const before = editing ? JSON.parse(JSON.stringify(editing)) : null;
    const vendor = $('financePurchaseVendor').value.trim();
    const address = $('financePurchaseAddress').value.trim();
    const bill = $('financePurchaseBill').value.trim();
    const date = $('financePurchaseDate').value;
    const purchaser = $('financePurchaseEmployee').value;
    const values = purchaseValues();
    if (!vendor || !address || !date || !purchaser || values.amountCents <= 0) {
      return notice('Enter the vendor, address, date, purchaser, and a valid purchase total.');
    }
    if (!validHistoricalDate(date)) {
      return notice('Enter a valid purchase date that is not in the future.');
    }
    if (values.mode === 'Item-wise' && values.items.some((item) =>
      !item.description || !Number.isFinite(item.qty) || item.qty <= 0 ||
      !Number.isFinite(item.price) || item.price < 0
    )) {
      return notice('Each item needs a description, positive quantity, and valid unit price.');
    }
    if (values.subtotalCents <= 0 || values.taxCents < 0) {
      return notice('Enter a positive subtotal and a non-negative tax amount.');
    }
    const trip = tripsForPicker().find((entry) => entry.id === $('financePurchaseTrip').value) || null;
    if (trip && !tripMembers(trip).includes(purchaser)) {
      return notice('Choose a purchaser assigned to the selected trip.');
    }
    const amount = fromCents(values.amountCents);
    const submissionKey = JSON.stringify([
      current, trip?.id || '', purchaser, vendor, bill, date, values.mode,
      values.items, values.amountCents, $('financePurchaseJobId').value.trim()
    ]);
    if (duplicateSubmission(db.purchases, submissionKey, editing?.id)) {
      return notice('This purchase has already been submitted.');
    }
    const record = editing || { id: uid(), type: 'purchase' };
    if (!editing && db.purchases.some((entry) => entry.id === record.id)) {
      return notice('This purchase was already submitted.');
    }
    Object.assign(record, {
      type: 'purchase',
      employee: editing ? editing.employee : current,
      purchaser,
      members: [],
      shares: [],
      date,
      vendor,
      address,
      bill,
      mode: values.mode,
      items: values.items,
      item: values.items.map((item) => item.description).filter(Boolean).join(', '),
      qty: values.items.map((item) => item.qty).join(', '),
      unit: values.items.map((item) => item.unit || '').join(', '),
      price: values.items.map((item) => item.price).join(', '),
      subtotal: fromCents(values.subtotalCents),
      subtotalCents: values.subtotalCents,
      tax: fromCents(values.taxCents),
      taxCents: values.taxCents,
      total: amount,
      totalCents: values.amountCents,
      jobId: $('financePurchaseJobId').value.trim(),
      tripId: trip ? trip.id : '',
      invoicePath: editing ? editing.invoicePath || '' : '',
      remarks: $('financePurchaseRemarks').value.trim(),
      companyCost: true,
      submissionKey,
      status: 'Recorded',
      createdBy: editing ? editing.createdBy : current,
      createdAt: editing ? editing.createdAt : Date.now(),
      updatedAt: Date.now()
    });
    if (!editing) db.purchases.push(record);
    else appendFinanceAudit('EDIT', 'purchase', record, before);
    purchaseEditId = '';
    loadedPurchaseId = null;
    purchaseLines = [];
    save();
    render();
  };

  window.editFinanceEntry = function editFinanceEntry(type, id) {
    if (!owner()) return notice('Only the Owner can edit finance entries.');
    advanceEditId = '';
    expenseEditId = '';
    purchaseEditId = '';
    settlementEditId = '';
    if (type === 'trip') {
      advanceEditId = id;
      advanceTab = 'trip';
      page = 'ledger';
    } else if (type === 'advance') {
      advanceEditId = id;
      advanceTab = 'personal';
      page = 'ledger';
    } else if (type === 'expense') {
      expenseEditId = id;
      expenseTab = 'entry';
      page = 'expenses';
    } else if (type === 'purchase') {
      purchaseEditId = id;
      loadedPurchaseId = null;
      page = 'purchases';
    } else if (type === 'settlement') {
      settlementEditId = id;
      advanceTab = 'settlement';
      page = 'ledger';
    } else {
      return;
    }
    render();
  };

  window.deleteFinanceEntry = function deleteFinanceEntry(type, id) {
    if (!owner()) return notice('Only the Owner can delete finance entries.');
    const collections = {
      trip: db.trips,
      advance: db.advances,
      expense: db.expenses,
      purchase: db.purchases,
      settlement: db.settlements
    };
    const collection = collections[type];
    const record = collection && collection.find((entry) => activeFinanceRecord(entry) && entry.id === id);
    if (!record) return notice('This finance entry is no longer available.');
    if (type === 'trip' && db.expenses.concat(db.purchases, db.advances, db.settlements).some((entry) =>
      activeFinanceRecord(entry) && entry.id !== id && entry.tripId === id
    )) {
      return notice('Delete or unlink this trip’s expenses, purchases, and settlements before deleting the trip.');
    }
    if (type === 'advance' && (
      (db.expenseAllocations || []).some((allocation) =>
        allocation.advanceId === id && allocation.status === 'Approved'
      ) ||
      db.settlements.some((entry) => activeFinanceRecord(entry) && entry.advanceId === id)
    )) {
      return notice('This advance has approved expenses or settlements. Preserve it and record a correcting transaction instead.');
    }
    if (!confirm(`Delete this ${type} entry? This cannot be undone.`)) return;
    const before = JSON.parse(JSON.stringify(record));
    record.deleted = true;
    record.status = 'Voided';
    record.deletedBy = current;
    record.deletedAt = Date.now();
    appendFinanceAudit('DELETE', type, record, before);
    if (type === 'expense') {
      (db.expenseAllocations || []).forEach((allocation) => {
        if (allocation.expenseId === id) allocation.status = 'Voided';
      });
    }
    (db.employeeLedgerTransactions || []).forEach((transaction) => {
      if (transaction.referenceDocumentId === id) {
        transaction.status = 'Voided';
        transaction.updatedAt = Date.now();
      }
    });
    if (type === 'trip' && selectedTripId === id) selectedTripId = '';
    save();
    render();
  };

  window.cancelFinanceEdit = function cancelFinanceEdit() {
    advanceEditId = '';
    expenseEditId = '';
    purchaseEditId = '';
    settlementEditId = '';
    loadedPurchaseId = null;
    purchaseLines = [];
    render();
  };

  function advanceOutstanding(advanceId, ignoreSettlementId) {
    const advance = db.advances.find((entry) => activeFinanceRecord(entry) && entry.id === advanceId && tripAdvance(entry));
    if (!advance) return 0;
    const charged = (db.expenseAllocations || []).filter((allocation) =>
      allocation.advanceId === advanceId && allocation.status === 'Approved'
    ).reduce((sum, allocation) => sum + Number(allocation.amountCents || 0), 0);
    const settled = db.settlements.filter((entry) =>
      activeFinanceRecord(entry) && entry.id !== ignoreSettlementId && entry.advanceId === advanceId &&
      ['trip_return', 'salary_advance_adjustment'].includes(entry.kind)
    ).reduce((sum, entry) => sum + amountCents(entry), 0);
    return amountCents(advance) - charged - settled;
  }

  window.settleTripBalance = function settleTripBalance(id) {
    if (!owner()) return notice('Only the Owner can record a settlement.');
    const editing = settlementEditId
      ? db.settlements.find((entry) => activeFinanceRecord(entry) && entry.id === settlementEditId)
      : null;
    const before = editing ? JSON.parse(JSON.stringify(editing)) : null;
    const trip = tripRows().find((record) => record.id === id);
    if (!trip) return notice('This trip is unavailable.');
    const employee = $('financeSettlementEmployee').value;
    const kind = $('financeSettlementKind').value;
    const amount = Number($('financeSettlementAmount').value);
    const date = $('financeSettlementDate').value;
    const advanceId = $('financeSettlementAdvance').value;
    const amountValueCents = cents(amount);
    if (!employee || !Number.isFinite(amount) || amountValueCents <= 0 || !date) {
      return notice('Select an employee and enter the actual settlement amount and date.');
    }
    if (!dateAllowed(date)) return notice('Settlement date cannot be in the future.');
    const otherSettlements = db.settlements.filter((entry) => entry.id !== editing?.id);
    const summary = tripBreakdown(trip, db.expenses, db.purchases, db.advances.concat(otherSettlements));
    const employeeBalance = summary.employees.find((entry) => entry.employee === employee)?.balance || 0;
    if (kind === 'reimbursement_paid') {
      if (employeeBalance >= 0 || amountValueCents > Math.abs(cents(employeeBalance))) {
        return notice('Reimbursement cannot exceed the recorded amount payable to this employee.');
      }
    } else {
      if (!advanceId) return notice('Select the advance being returned or adjusted.');
      const advance = db.advances.find((entry) =>
        entry.id === advanceId && tripAdvance(entry) &&
        entry.tripId === trip.id &&
        (entry.recipientPhone || entry.holder) === employee
      );
      if (!advance) return notice('The selected advance does not belong to this employee and trip.');
      const remaining = advanceOutstanding(advanceId, editing?.id);
      if (remaining <= 0 || amountValueCents > remaining) {
        return notice('Settlement amount exceeds the remaining amount for this advance.');
      }
      if (employeeBalance <= 0 || amountValueCents > cents(employeeBalance)) {
        return notice('Settlement amount exceeds the positive balance owed by this employee.');
      }
    }
    const referenceNumber = $('financeSettlementReference').value.trim();
    const paymentMethod = $('financeSettlementPaymentMethod').value;
    const submissionKey = JSON.stringify([
      trip.id, employee, kind, advanceId, amountValueCents, date,
      referenceNumber, paymentMethod
    ]);
    if (duplicateSubmission(db.settlements, submissionKey, editing?.id)) {
      return notice('This settlement has already been recorded.');
    }
    const record = editing || { id: uid(), type: 'settlement' };
    Object.assign(record, {
      type: 'settlement',
      kind,
      tripId: trip.id,
      advanceId,
      employeePhone: employee,
      holder: employee,
      employee: current,
      members: [employee],
      shares: [{ employee, amount: fromCents(amountValueCents) }],
      amount: fromCents(amountValueCents),
      amountCents: amountValueCents,
      date,
      paymentMethod,
      referenceNumber,
      submissionKey,
      remarks: $('financeSettlementRemarks').value.trim(),
      createdBy: editing ? editing.createdBy : current,
      createdAt: editing ? editing.createdAt : Date.now(),
      updatedAt: Date.now(),
      status: 'Recorded'
    });
    if (!Array.isArray(db.settlements)) db.settlements = [];
    if (!editing) db.settlements.push(record);
    else appendFinanceAudit('EDIT', 'settlement', record, before);
    if (!Array.isArray(db.employeeLedgerTransactions)) db.employeeLedgerTransactions = [];
    const transactionId = `settlement_${record.id}`;
    const existing = db.employeeLedgerTransactions.find((entry) => entry.id === transactionId);
    const transaction = {
      id: transactionId,
      employeePhone: employee,
      tripId: trip.id,
      transactionType: kind,
      amountCents: kind === 'reimbursement_paid' ? amountValueCents : -amountValueCents,
      date,
      referenceDocumentId: record.id,
      createdBy: current,
      status: 'Confirmed',
      createdAt: existing ? existing.createdAt : Date.now(),
      updatedAt: Date.now()
    };
    if (existing) Object.assign(existing, transaction);
    else db.employeeLedgerTransactions.push(transaction);
    settlementEditId = '';
    save();
    advanceTab = 'trip';
    page = 'expenses';
    expenseTab = 'summary';
    selectedTripId = trip.id;
    render();
  };

  const previousRender = window.render;
  window.render = function renderFinancePages() {
    if (page === 'expenses' || page === 'ledger' || page === 'purchases') {
      if (page === 'expenses') window.expenses();
      else if (page === 'ledger') window.ledger();
      else window.purchases();
      const bottomNav = $('bottomnav');
      if (bottomNav) {
        bottomNav.innerHTML = [['Home', '⌂', 'dashboard'], ['Report', '▥', 'reports'], ['Ledger', '▤', 'ledger'], ['Profile', '●', 'profile']]
          .map(([label, icon, destination]) => `<button class="${page === destination ? 'selected' : ''}" onclick="go('${destination}')"><span>${icon}</span>${label}</button>`)
          .join('');
      }
      const who = $('who');
      if (who) who.textContent = ({ expenses: 'Trip Expense', purchases: 'Material Purchase', ledger: 'Trip / Advance' })[page] || people[current];
      employeeRosterStatus();
      return;
    }
    previousRender();
  };

  const style = document.createElement('style');
  style.textContent = `
    .finance-tabs{display:flex;gap:8px;margin:10px 0}
    .finance-tabs button{flex:1;min-width:0;border:1px solid #d5e1f3;background:#f4f7fc;color:#213b60}
    .finance-tabs button.selected{background:#ffd02d!important;color:#092451}
    .finance-tabs small{font-size:11px;font-weight:600}
    .finance-form-card h2{margin-bottom:14px}
    .finance-member{display:flex;align-items:center;gap:8px;min-height:38px;padding:7px 10px;border:1px solid #e0e8f3;border-radius:9px;background:#fbfcff}
    .finance-member input{flex:0 0 auto}
    .finance-roster-note{margin:8px 0}
    .finance-selected-trip{display:grid;gap:4px;margin:10px 0;padding:12px;border:1px solid #d8e6fa;border-radius:11px;background:#f2f7ff}
    .finance-selected-trip span,.finance-selected-trip small{color:#51647f}
    .finance-trip-meta,.finance-balance-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:12px 0}
    .finance-trip-meta>div,.finance-balance-grid>div{min-width:0;padding:10px;border:1px solid #e1e9f4;border-radius:10px;background:#f8faff}
    .finance-trip-meta small,.finance-balance-grid small{display:block;color:#61718a;font-size:11px}
    .finance-trip-meta b,.finance-balance-grid b{display:block;margin-top:4px;overflow-wrap:anywhere;color:#102b53}
    .finance-balance-grid>div:last-child{background:#e8f8ee;border-color:#c4e7cf}
    .finance-balance-grid>div.is-over{background:#fff0f1;border-color:#f0c4c8}
    .finance-summary-heading{display:flex;align-items:center;gap:10px}
    .finance-summary-heading h2{margin:0}
    .finance-settlement{display:grid;gap:8px;margin-top:14px;padding:12px;border:1px solid #dce7f5;border-radius:12px;background:#f9fbff}
    .finance-total{display:flex;justify-content:space-between;margin:12px 0;padding:12px;border-radius:10px;background:#eaf2ff;font-weight:700}
    .finance-total b{color:#082e67;font-size:18px}
    .finance-item-table input{min-width:74px;padding:7px}
    .finance-item-table td:nth-child(2){min-width:150px}
    .finance-row-actions{display:flex;gap:5px;flex-wrap:wrap;margin-top:5px}
    .finance-row-actions button{min-height:34px;padding:6px 9px;font-size:12px}
    @media(max-width:420px){
      .finance-tabs{gap:5px}
      .finance-tabs button{padding:9px 5px;font-size:12px}
      .finance-trip-meta,.finance-balance-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
      .finance-summary-heading{align-items:flex-start;flex-direction:column}
    }
  `;
  document.head.appendChild(style);
})();
