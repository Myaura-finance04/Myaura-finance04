/* Aura Finance — Multi-User Client Application */
var DATA = null, memo = {}, refreshTimer = null;
var calCursor = firstOfMonth(new Date()), expCursor = firstOfMonth(new Date());
var selectedDate = localKey(new Date()), editingExpenseId = null, editingHoldingId = null;
var budgetMonthName = '', holdingType = 'CHIT', activeLoanId = null, lastFocus = null;

/* ---------- helpers ---------- */
function $(id) { return document.getElementById(id); }
function pad(n) { return String(n).padStart(2, '0'); }
function firstOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function localKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function prefixOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
function monthKeyOf(d) {
  return ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][d.getMonth()] + '-' + String(d.getFullYear()).slice(-2);
}
function monthTitle(d) { return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }); }
function keyToDate(key) { return new Date(key + 'T12:00:00'); }
function currency() { return (DATA && DATA.config && DATA.config.currencySymbol) || '₹'; }
function money(v) { return currency() + Number(v || 0).toLocaleString('en-IN'); }
function compact(n) { return n >= 100000 ? (n / 100000).toFixed(1) + 'L' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(Math.round(n)); }
function sum(list, fn) { return list.reduce(function (a, x) { return a + Number(fn(x) || 0); }, 0); }
function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;'); }
function normKey(v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function errMsg(e) { return e && e.message ? e.message : String(e); }
function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

var toastTimer = null;
function toast(msg, isErr) {
  var t = $('toast');
  t.textContent = msg;
  t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.className = 'toast'; }, 3200);
}

/* ---------- auth shell switching ---------- */
function showAuthScreen() {
  clearInterval(refreshTimer);
  DATA = null;
  memo = {};
  $('appShell').style.display = 'none';
  $('authScreen').style.display = 'flex';
  closeModals();
  closeMenu();
}

function showAppShell(user) {
  $('authScreen').style.display = 'none';
  $('appShell').style.display = 'block';
  $('drawerUserEmail').textContent = user.email || 'Signed in';
  loadData();
  startAutoRefresh();
}

/* ---------- data loading ---------- */
async function loadData() {
  if (!window.AuraAuth || !window.AuraAuth.user) return;
  $('updated').textContent = 'Loading…';
  try {
    var data = await window.AuraAPI.getDashboardData();
    DATA = data;
    memo = {};
    if (!activeLoanId && data.loans.length) activeLoanId = data.loans[0].id;
    if (activeLoanId && !data.loans.some(function (l) { return l.id === activeLoanId; })) {
      activeLoanId = data.loans.length ? data.loans[0].id : null;
    }
    $('errorBanner').classList.remove('show');
    $('updated').textContent = 'Updated ' + data.updated;
    renderAll();
  } catch (e) {
    $('updated').textContent = 'Could not load';
    $('errorText').textContent = 'Could not load your data: ' + errMsg(e);
    $('errorBanner').classList.add('show');
  }
}

function reload(msg) { if (msg) toast(msg); return loadData(); }

function renderAll() {
  renderCalendar();
  renderExpenses();
  renderHoldings();
  renderReminders();
  renderLoans();
}

function anyModalOpen() { return !!document.querySelector('.modal.show'); }

function startAutoRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(function () {
    var a = document.activeElement;
    if (document.hidden || anyModalOpen() || !window.AuraAuth.user || (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))) return;
    loadData();
  }, 10 * 60 * 1000);
}

/* ---------- payment status ---------- */
function baseStatus(date) { var t = localKey(new Date()); return date < t ? 'OVERDUE' : date === t ? 'DUE TODAY' : 'UPCOMING'; }

function savedStatus(date, itemKey) {
  var s = DATA.paymentStatuses || [];
  for (var i = 0; i < s.length; i++) {
    if (s[i].date === date && s[i].itemKey === itemKey) return s[i].status;
  }
  return '';
}

function statusFor(p) {
  var saved = savedStatus(p.date, p.itemKey);
  if (saved) return saved === 'PAID' ? 'PAID' : baseStatus(p.date);
  return p.loanPaid ? 'PAID' : baseStatus(p.date);
}

function statusClass(s) { return s.toLowerCase().replace(' ', '-'); }

function scheduledFor(prefix) {
  if (memo[prefix]) return memo[prefix];
  var cfg = DATA.config, y = Number(prefix.slice(0, 4)), m = Number(prefix.slice(5, 7));
  var day = Math.min(Math.max(cfg.homeExpDay, 1), new Date(y, m, 0).getDate());
  var plan = [];
  if (cfg.homeExpAmount > 0) {
    plan.push({
      date: prefix + '-' + pad(day),
      itemKey: 'HOMEEXP',
      category: 'HOME EXP',
      amount: cfg.homeExpAmount,
      note: 'Recurring monthly home expense',
      scheduled: true,
      loanPaid: false
    });
  }
  (DATA.loans || []).forEach(function (loan) {
    (loan.rows || []).forEach(function (r) {
      if (r.dateKey && r.dateKey.indexOf(prefix) === 0 && r.amount > 0) {
        plan.push({
          date: r.dateKey,
          itemKey: loan.emiKey,
          category: loan.name + ' EMI',
          amount: r.amount,
          note: 'Scheduled from loan due date',
          scheduled: true,
          loanPaid: r.paid
        });
      }
    });
  });
  var actual = (DATA.expenses || []).filter(function (e) { return e.date.indexOf(prefix) === 0; });
  var out = plan.filter(function (p) {
    return !actual.some(function (e) {
      return normKey(e.category) === p.itemKey || normKey(e.category) === normKey(p.category);
    });
  }).map(function (p) { p.status = statusFor(p); return p; });
  memo[prefix] = out;
  return out;
}

function actualFor(prefix) { return (DATA.expenses || []).filter(function (e) { return e.date.indexOf(prefix) === 0; }); }

function expensesFor(key) {
  var actual = (DATA.expenses || []).filter(function (e) { return e.date === key; })
    .map(function (e) { return Object.assign({}, e, { scheduled: false }); });
  return actual.concat(scheduledFor(key.slice(0, 7)).filter(function (e) { return e.date === key; }));
}

function monthTotal(prefix) {
  return sum(actualFor(prefix), function (e) { return e.amount; }) +
         sum(scheduledFor(prefix), function (e) { return e.amount; });
}

/* ---------- navigation ---------- */
var TITLES = { home: 'Home', expenses: 'Expenses', loans: 'Loans', holdings: 'Holdings' };
function openSection(id) {
  $('returnHomeButton').classList.toggle('visible', id !== 'home');
  Object.keys(TITLES).forEach(function (k) {
    $(k).classList.toggle('active', k === id);
    $('menu-' + k).classList.toggle('active', k === id);
  });
  $('pageTitle').textContent = TITLES[id];
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function openMenu() { $('drawer').classList.add('open'); $('scrim').classList.add('show'); }
function closeMenu() { $('drawer').classList.remove('open'); $('scrim').classList.remove('show'); }

function openModal(id) {
  lastFocus = document.activeElement;
  var m = $(id);
  m.classList.add('show');
  var first = m.querySelector('input:not([type=hidden]):not([type=checkbox]),select');
  if (first) setTimeout(function () { first.focus(); }, 30);
}
function closeModals() {
  document.querySelectorAll('.modal.show').forEach(function (m) { m.classList.remove('show'); });
  editingExpenseId = null;
  editingHoldingId = null;
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}

/* ---------- calendar & day panel ---------- */
function renderCalendar() {
  $('calendarMonth').textContent = monthTitle(calCursor);
  var y = calCursor.getFullYear(), m = calCursor.getMonth(), prefix = prefixOf(calCursor);
  var start = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate(), todayKey = localKey(new Date());
  var totals = {};
  actualFor(prefix).concat(scheduledFor(prefix)).forEach(function (e) { totals[e.date] = (totals[e.date] || 0) + Number(e.amount || 0); });
  var html = '';
  for (var i = 0; i < start; i++) html += '<div class="calendar-cell outside"></div>';
  for (var d = 1; d <= days; d++) {
    var key = prefix + '-' + pad(d), t = totals[key] || 0;
    var cls = 'calendar-cell' + (key === selectedDate ? ' selected' : '') + (key === todayKey ? ' today' : '');
    var label = d + ' ' + monthTitle(calCursor) + (t ? ', ' + money(t) + ' spent' : ', no expenses');
    html += '<button class="' + cls + '" data-day="' + key + '" aria-label="' + esc(label) + '"' + (key === selectedDate ? ' aria-pressed="true"' : '') + '>' +
      '<span class="date-number">' + d + '</span>' + (t ? '<span class="day-amount">' + money(t) + '</span><i class="expense-dot"></i>' : '') + '</button>';
  }
  var blanks = (7 - ((start + days) % 7)) % 7;
  for (var j = 0; j < blanks; j++) html += '<div class="calendar-cell outside"></div>';
  $('calendarGrid').innerHTML = html;
  renderSelectedDay();
}

function changeCalendarMonth(delta) {
  calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + delta, 1);
  var now = new Date();
  selectedDate = (calCursor.getFullYear() === now.getFullYear() && calCursor.getMonth() === now.getMonth()) ? localKey(now) : localKey(calCursor);
  renderCalendar();
}

function paymentButton(e, status) {
  var next = status === 'PAID' ? 'OPEN' : 'PAID';
  return '<button class="payment-action" data-payment-action="' + next + '" data-date="' + e.date + '" data-item-key="' + esc(e.itemKey) + '" data-item="' + esc(e.category) + '">' + (status === 'PAID' ? 'Undo' : 'Mark paid') + '</button>';
}

function expenseButtons(e) {
  if (e.scheduled || !e.id) return '';
  return '<span class="expense-actions"><button data-expense-edit="' + esc(e.id) + '">Edit</button><button class="delete-btn" data-expense-delete="' + esc(e.id) + '">Delete</button></span>';
}

function renderSelectedDay() {
  $('selectedDateLabel').textContent = keyToDate(selectedDate).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  var entries = expensesFor(selectedDate);
  $('selectedDayTotal').textContent = money(sum(entries, function (e) { return e.amount; }));
  $('selectedExpenses').innerHTML = entries.length ? entries.map(function (e) {
    var extra = e.scheduled ? '<span class="payment-status ' + statusClass(e.status) + '">' + e.status + '</span>' + paymentButton(e, e.status) : '';
    return '<div class="day-entry"><span class="category-dot"></span><span class="entry-copy"><b>' + esc(e.category) + '</b><small>' +
      esc(e.scheduled ? 'Scheduled payment' : (e.note || 'Expense')) + '</small>' + extra + '</span><strong>' + money(e.amount) + '</strong>' + expenseButtons(e) + '</div>';
  }).join('') : '<div class="day-empty">No expenses on this day. Tap “Add expense” to record one.</div>';
}

/* ---------- reminders ---------- */
function renderReminders() {
  var host = $('paymentReminderPanel'), now = new Date(), list = [];
  for (var i = -1; i <= 1; i++) list = list.concat(scheduledFor(prefixOf(new Date(now.getFullYear(), now.getMonth() + i, 1))));
  var windowDays = (DATA.config && DATA.config.reminderDays) || 7;
  var limit = new Date();
  limit.setDate(limit.getDate() + windowDays);
  var limitKey = localKey(limit);
  var due = list.filter(function (p) { return p.status !== 'PAID' && p.date <= limitKey; })
    .sort(function (a, b) { return a.date.localeCompare(b.date); });
  host.innerHTML = '<div class="reminder-heading"><div><div class="eyebrow">Payment reminders</div><h2>Due soon</h2></div><span class="reminder-count">' + due.length + '</span></div>' +
    (due.length ? '<div class="reminder-list">' + due.map(function (p) {
      return '<div class="reminder-row"><div><b>' + esc(p.category) + '</b><small>' + keyToDate(p.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) + '</small></div>' +
        '<span class="payment-status ' + statusClass(p.status) + '">' + p.status + '</span><strong>' + money(p.amount) + '</strong>' + paymentButton(p, p.status) + '</div>';
    }).join('') + '</div>' : '<p class="reminder-empty">Nothing overdue or due in the next ' + windowDays + ' days.</p>');
}

/* ---------- expenses & budget ---------- */
function renderExpenses() {
  $('expenseMonthLabel').textContent = monthTitle(expCursor);
  var prefix = prefixOf(expCursor);
  var actualItems = actualFor(prefix).map(function (e) { return Object.assign({}, e, { scheduled: false }); });
  var scheduled = scheduledFor(prefix), items = actualItems.concat(scheduled);
  var actualTotal = sum(actualItems, function (e) { return e.amount; });
  var scheduledTotal = sum(scheduled, function (e) { return e.amount; });
  var total = actualTotal + scheduledTotal;
  var days = {}, cats = {};
  items.forEach(function (e) {
    days[e.date] = (days[e.date] || 0) + Number(e.amount);
    cats[e.category] = (cats[e.category] || 0) + Number(e.amount);
  });
  var keys = Object.keys(days).sort().reverse();
  var catKeys = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; });

  var now = new Date(), dim = new Date(expCursor.getFullYear(), expCursor.getMonth() + 1, 0).getDate();
  var isCurrent = expCursor.getFullYear() === now.getFullYear() && expCursor.getMonth() === now.getMonth();
  var isFuture = expCursor > now && !isCurrent, elapsed = isCurrent ? now.getDate() : isFuture ? 0 : dim;

  $('expenseActualTotal').textContent = money(actualTotal);
  $('expenseScheduledTotal').textContent = money(scheduledTotal);
  $('expenseMonthTotal').textContent = money(total);
  $('expenseMonthCount').textContent = items.length + (items.length === 1 ? ' entry' : ' entries');
  $('expenseDailyAverage').textContent = money(elapsed ? Math.round(total / elapsed) : 0);
  $('expenseAvgNote').textContent = elapsed ? 'Over ' + elapsed + ' day' + (elapsed === 1 ? '' : 's') : 'No days elapsed yet';
  $('expenseTopCategory').textContent = catKeys[0] || '—';
  $('expenseTopCategoryTotal').textContent = money(catKeys.length ? cats[catKeys[0]] : 0);

  renderBudget(total);
  renderTrend();

  var q = ($('expenseSearch').value || '').trim().toLowerCase(), host = $('expenseDailyList');
  if (!keys.length) { host.innerHTML = '<div class="day-empty">No expenses this month yet. Add one from the Home calendar or import a CSV.</div>'; return; }
  var visible = items.filter(function (e) { return !q || (e.category + ' ' + (e.note || '') + ' ' + e.date).toLowerCase().indexOf(q) >= 0; });
  var visKeys = keys.filter(function (k) { return visible.some(function (e) { return e.date === k; }); });
  if (!visKeys.length) { host.innerHTML = '<div class="day-empty">No expenses match “' + esc(q) + '”.</div>'; return; }
  host.innerHTML = visKeys.map(function (key) {
    var rows = visible.filter(function (e) { return e.date === key; });
    var detail = rows.map(function (e) {
      var label = esc(e.category) + (e.scheduled ? ' <span class="scheduled-badge">· Scheduled, ' + e.status.toLowerCase() + '</span>' : (e.note ? ' <span class="scheduled-badge">· ' + esc(e.note) + '</span>' : ''));
      return '<div class="daily-entry"><span>' + label + '</span><b>' + money(e.amount) + '</b>' + expenseButtons(e) + '</div>';
    }).join('');
    return '<div class="daily-group"><button class="daily-head" data-day-open="' + key + '"><span><b>' +
      keyToDate(key).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) + '</b><small>' + rows.length + (rows.length === 1 ? ' entry' : ' entries') +
      '</small></span><strong>' + money(sum(rows, function (e) { return e.amount; })) + '</strong></button><div class="daily-entries">' + detail + '</div></div>';
  }).join('');
}

function renderBudget(actualPlusScheduled) {
  var months = (DATA.monthly && DATA.monthly.months) || [], cfg = DATA.config;
  budgetMonthName = monthKeyOf(expCursor);
  var month = months.find(function (m) { return m.name === budgetMonthName; }) || { name: budgetMonthName, receivedAmount: 0, rows: [] };
  var status = $('monthlyBudgetStatus');
  $('monthlyBudgetTitle').textContent = monthTitle(expCursor) + ' · ' + budgetMonthName;

  var planned = sum(month.rows.filter(function (r) { return r.include; }), function (r) { return r.amount; });
  var received = Number(month.receivedAmount || 0), balance = received - planned;
  var pct = received > 0 ? planned / received * 100 : 0;

  $('monthlyBudgetReceived').textContent = money(received);
  $('monthlyBudgetPlanned').textContent = money(planned);
  $('monthlyBudgetBalance').textContent = money(balance);
  $('monthlyBudgetProgress').style.width = Math.min(Math.round(pct), 100) + '%';

  if (received === 0 && planned === 0) {
    status.className = 'budget-status unavailable';
    status.textContent = 'Not set yet';
  } else {
    status.className = 'budget-status ' + (balance < 0 ? 'over' : (balance < cfg.tightThreshold || pct >= cfg.alertPercent) ? 'tight' : '');
    status.textContent = balance < 0 ? 'Over by ' + money(Math.abs(balance)) : (balance < cfg.tightThreshold ? 'Low balance' : pct >= cfg.alertPercent ? Math.round(pct) + '% of income planned' : 'On track');
  }

  $('monthlyActualSpent').textContent = money(actualPlusScheduled);
  $('monthlyPlanReference').textContent = money(planned);
  $('actualPlanProgress').style.width = (planned > 0 ? Math.min(actualPlusScheduled / planned * 100, 100) : 0) + '%';
  $('actualPlanText').textContent = planned === 0
    ? 'Add planned items below to track spending against your budget.'
    : (actualPlusScheduled > planned ? 'Spending is ' + money(actualPlusScheduled - planned) + ' over the Monthly plan.' : money(planned - actualPlusScheduled) + ' of the Monthly plan is still unspent.');

  var prevDate = new Date(expCursor.getFullYear(), expCursor.getMonth() - 1, 1);
  var prevKey = monthKeyOf(prevDate);
  var prevMonth = months.find(function (m) { return m.name === prevKey; });
  if (prevMonth) {
    var diff = planned - sum(prevMonth.rows.filter(function (r) { return r.include; }), function (r) { return r.amount; });
    $('monthlyBudgetCompare').textContent = diff > 0 ? money(diff) + ' more planned than ' + prevKey : diff < 0 ? money(Math.abs(diff)) + ' less planned than ' + prevKey : 'Same planned total as ' + prevKey;
  } else {
    $('monthlyBudgetCompare').textContent = 'No previous month plan to compare';
  }

  $('monthlyBudgetItems').innerHTML = month.rows.length
    ? '<div class="budget-items-title">Planned items for ' + esc(budgetMonthName) + '</div>' +
      month.rows.map(function (r) {
        return '<div class="budget-item"><span>' + esc(r.item) + (r.include ? '' : ' <em>(excluded)</em>') + '</span>' +
          '<span class="budget-item-actions"><b>' + money(r.amount) + '</b><button class="received-edit-btn delete-btn" data-budget-delete="' + esc(r.id) + '" aria-label="Delete ' + esc(r.item) + '">×</button></span></div>';
      }).join('')
    : '<div class="budget-items-title">No planned items yet for ' + esc(budgetMonthName) + '.</div>';
}

function renderTrend() {
  var cols = [], max = 1;
  for (var i = 5; i >= 0; i--) {
    var d = new Date(expCursor.getFullYear(), expCursor.getMonth() - i, 1), t = monthTotal(prefixOf(d));
    cols.push({ label: d.toLocaleDateString('en-IN', { month: 'short' }), total: t, current: i === 0 });
    max = Math.max(max, t);
  }
  $('trendChart').innerHTML = cols.map(function (c) {
    return '<div class="trend-col' + (c.current ? ' current' : '') + '"><b>' + (c.total ? compact(c.total) : '') + '</b><div class="trend-bar" style="height:' + Math.round(c.total / max * 120) + 'px" title="' + esc(c.label) + ': ' + money(c.total) + '"></div><small>' + esc(c.label) + '</small></div>';
  }).join('');
}

/* ---------- expense modal ---------- */
function openExpenseModal() {
  editingExpenseId = null;
  $('expenseModalEyebrow').textContent = 'New entry';
  $('expenseModalHeading').textContent = 'Add expense';
  $('expenseSaveButton').textContent = 'Save expense';
  $('expenseDateInput').value = selectedDate;
  $('expenseAmountInput').value = '';
  $('expenseCategoryInput').value = '';
  $('expenseNoteInput').value = '';
  $('expenseSmsInput').value = '';
  $('smsParseStatus').textContent = '';
  $('smsParseStatus').className = 'sms-status';
  $('expenseSaveStatus').textContent = '';
  loadExpenseTemplates();
  openModal('expenseModal');
}

/* ---------- Smart Bank / UPI SMS Parser (100% client-side, private) ---------- */
function guessCategoryFromText(text) {
  var s = String(text || '').toLowerCase();
  var rules = [
    ['Food', ['swiggy', 'zomato', 'restaurant', 'cafe', 'pizza', 'burger', 'kfc', 'mcdonald', 'domino', 'starbucks', 'bakery', 'tea', 'coffee', 'biryani']],
    ['Groceries', ['blinkit', 'zepto', 'instamart', 'bigbasket', 'dmart', 'supermarket', 'grocery', 'milk', 'vegetable', 'jiomart', 'more retail']],
    ['Travel', ['uber', 'ola', 'rapido', 'irctc', 'redbus', 'petrol', 'diesel', 'fuel', 'hpcl', 'iocl', 'bpcl', 'metro', 'toll', 'fastag', 'flight', 'indigo', 'makemytrip']],
    ['Shopping', ['amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'mall', 'reliance', 'croma', 'tatacliq', 'decathlon', 'ikea']],
    ['Bills', ['airtel', 'jio', 'vodafone', 'bsnl', 'electricity', 'bescom', 'tangedco', 'gas', 'broadband', 'wifi', 'recharge', 'netflix', 'spotify', 'prime', 'hotstar', 'billdesk']],
    ['Health', ['apollo', 'medplus', 'pharmacy', 'hospital', 'clinic', 'doctor', 'lab', '1mg', 'pharmeasy', 'diagnostics']],
    ['Home', ['rent', 'maintenance', 'electrician', 'plumber', 'maid', 'society', 'urban company']]
  ];
  for (var i = 0; i < rules.length; i++) {
    for (var j = 0; j < rules[i][1].length; j++) {
      if (s.indexOf(rules[i][1][j]) >= 0) return rules[i][0];
    }
  }
  return '';
}

function parseSmsDate(text) {
  var months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  var m;
  // YYYY-MM-DD
  m = text.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
  if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
  // DD-MMM-YYYY or DD-MMM-YY
  m = text.match(/\b(0?[1-9]|[12]\d|3[01])[-\s/](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[-\s/'"]?(\d{2,4})\b/i);
  if (m) {
    var yr = m[3].length === 2 ? '20' + m[3] : m[3];
    return yr + '-' + pad(months[m[2].slice(0, 3).toLowerCase()]) + '-' + pad(m[1]);
  }
  // DD/MM/YYYY or DD-MM-YY
  m = text.match(/\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2}|\d{2})\b/);
  if (m) {
    var y = m[3].length === 2 ? '20' + m[3] : m[3];
    return y + '-' + pad(m[2]) + '-' + pad(m[1]);
  }
  return '';
}

function parseSmsText(raw) {
  var text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;

  var amount = 0;
  var amtMatch = text.match(/(?:rs\.?|inr|₹)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i) ||
                 text.match(/(?:debited|spent|paid|sent|withdrawn)(?:\s+(?:by|for|of|amt))?\s*(?:rs\.?|inr|₹)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i);
  if (amtMatch) amount = parseFloat(amtMatch[1].replace(/,/g, ''));

  var merchant = '';
  var merchPatterns = [
    /(?:to|at|towards|paid to|info\s*[:\-]\s*upi\/[^\/]+\/)\s*([A-Za-z0-9][A-Za-z0-9 &.\-_]{1,35}?)(?=\s+(?:on|via|ref|upi|avl|bal|not|for|from|txn|using)\b|[.,;]|$)/i,
    /\bVPA\s+([A-Za-z0-9.\-_]+@[A-Za-z0-9]+)/i
  ];
  for (var i = 0; i < merchPatterns.length; i++) {
    var mm = text.match(merchPatterns[i]);
    if (mm && mm[1]) {
      merchant = mm[1].replace(/[@._\-]+/g, ' ').trim();
      break;
    }
  }

  var date = parseSmsDate(text);
  var category = guessCategoryFromText(merchant + ' ' + text);
  return { amount: amount, merchant: merchant, date: date, category: category };
}

function applyParsedSms(raw) {
  var st = $('smsParseStatus');
  var parsed = parseSmsText(raw);
  if (!parsed || !(parsed.amount > 0)) {
    st.className = 'sms-status err';
    st.textContent = 'Could not detect an amount. Try pasting the full SMS.';
    return;
  }
  $('expenseAmountInput').value = parsed.amount;
  if (parsed.date) $('expenseDateInput').value = parsed.date;
  if (parsed.category) $('expenseCategoryInput').value = parsed.category;
  else if (parsed.merchant) $('expenseCategoryInput').value = parsed.merchant.slice(0, 40);
  if (parsed.merchant) $('expenseNoteInput').value = parsed.merchant.slice(0, 120);
  var summary = ['Detected ' + money(parsed.amount)];
  if (parsed.category || parsed.merchant) summary.push(parsed.category || parsed.merchant);
  if (parsed.date) summary.push(parsed.date);
  st.className = 'sms-status ok';
  st.textContent = summary.join(' · ');
  loadExpenseTemplates();
}

function parseSmsInput() {
  applyParsedSms($('expenseSmsInput').value);
}

async function pasteSmsClipboard() {
  var st = $('smsParseStatus');
  try {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      throw new Error('Clipboard access unavailable — paste directly into the box below.');
    }
    var txt = await navigator.clipboard.readText();
    if (!txt || !txt.trim()) {
      st.className = 'sms-status err';
      st.textContent = 'Clipboard is empty. Copy an SMS first.';
      return;
    }
    $('expenseSmsInput').value = txt.trim();
    applyParsedSms(txt);
  } catch (e) {
    st.className = 'sms-status err';
    st.textContent = 'Press Ctrl+V / long-press inside the box, then tap Auto-fill.';
    $('expenseSmsInput').focus();
  }
}

function openEditExpenseModal(id) {
  var item = (DATA.expenses || []).find(function (e) { return e.id === id; });
  if (!item) { toast('Expense not found.', true); return; }
  openExpenseModal();
  editingExpenseId = item.id;
  $('expenseModalEyebrow').textContent = 'Edit entry';
  $('expenseModalHeading').textContent = 'Edit expense';
  $('expenseSaveButton').textContent = 'Save changes';
  $('expenseDateInput').value = item.date;
  $('expenseCategoryInput').value = item.category;
  $('expenseAmountInput').value = item.amount;
  $('expenseNoteInput').value = item.note || '';
  loadExpenseTemplates();
}

function loadExpenseTemplates() {
  var dateText = $('expenseDateInput').value, select = $('expenseTemplateInput');
  select.innerHTML = '<option value="">Choose a planned item…</option>';
  if (!dateText || !DATA) return;
  var target = monthKeyOf(keyToDate(dateText));
  var month = (DATA.monthly.months || []).find(function (m) { return m.name === target; });
  if (!month) return;
  month.rows.forEach(function (r, i) {
    var o = document.createElement('option');
    o.value = String(i);
    o.textContent = r.item + ' · ' + money(r.amount) + (r.include ? '' : ' · excluded');
    o.dataset.item = r.item;
    o.dataset.amount = String(Number(r.amount) || 0);
    select.appendChild(o);
  });
}

function applyExpenseTemplate() {
  var s = $('expenseTemplateInput'), o = s.options[s.selectedIndex];
  if (!o || !o.dataset.item) return;
  $('expenseCategoryInput').value = o.dataset.item;
  $('expenseAmountInput').value = o.dataset.amount;
}

async function saveExpense() {
  var date = $('expenseDateInput').value, cat = $('expenseCategoryInput').value, amt = $('expenseAmountInput').value, note = $('expenseNoteInput').value;
  var st = $('expenseSaveStatus'), btn = $('expenseSaveButton'), id = editingExpenseId;
  if (!date || !cat.trim() || !(Number(amt) > 0)) {
    st.className = 'status err';
    st.textContent = 'Enter a date, an item name and an amount above zero.';
    return;
  }
  btn.disabled = true;
  st.className = 'status';
  st.textContent = 'Saving…';
  try {
    if (id) await window.AuraAPI.updateExpense(id, date, cat, amt, note);
    else await window.AuraAPI.addExpense(date, cat, amt, note);
    closeModals();
    selectedDate = date;
    calCursor = firstOfMonth(keyToDate(date));
    await reload(id ? 'Expense updated' : 'Expense added');
  } catch (e) {
    st.className = 'status err';
    st.textContent = 'Could not save: ' + errMsg(e);
  } finally {
    btn.disabled = false;
  }
}

/* ---------- received & budget item modals ---------- */
function openReceivedModal() {
  var m = (DATA.monthly.months || []).find(function (x) { return x.name === budgetMonthName; });
  $('receivedAmountInput').value = m ? Number(m.receivedAmount || 0) : 0;
  $('receivedAmountMonthLabel').textContent = 'Received amount for ' + budgetMonthName;
  $('receivedAmountSaveStatus').textContent = '';
  openModal('receivedAmountModal');
}

async function saveReceived() {
  var v = $('receivedAmountInput').value, st = $('receivedAmountSaveStatus'), btn = $('receivedSaveBtn');
  if (v === '' || Number(v) < 0) { st.className = 'status err'; st.textContent = 'Enter an amount of zero or more.'; return; }
  btn.disabled = true;
  st.className = 'status';
  st.textContent = 'Saving…';
  try {
    await window.AuraAPI.upsertMonthlyReceived(budgetMonthName, v);
    closeModals();
    await reload('Received amount updated');
  } catch (e) {
    st.className = 'status err';
    st.textContent = errMsg(e);
  } finally {
    btn.disabled = false;
  }
}

function openBudgetItemModal() {
  $('budgetItemNameInput').value = '';
  $('budgetItemAmountInput').value = '';
  $('budgetItemIncludeInput').checked = true;
  $('budgetItemSaveStatus').textContent = '';
  openModal('budgetItemModal');
}

async function saveBudgetItem() {
  var name = $('budgetItemNameInput').value.trim(), amt = $('budgetItemAmountInput').value, inc = $('budgetItemIncludeInput').checked;
  var st = $('budgetItemSaveStatus'), btn = $('budgetItemSaveBtn');
  if (!name || amt === '' || Number(amt) < 0) { st.className = 'status err'; st.textContent = 'Enter an item name and valid amount.'; return; }
  btn.disabled = true;
  st.className = 'status';
  st.textContent = 'Saving…';
  try {
    await window.AuraAPI.addBudgetItem(budgetMonthName, name, amt, inc);
    closeModals();
    await reload('Planned item added');
  } catch (e) {
    st.className = 'status err';
    st.textContent = errMsg(e);
  } finally {
    btn.disabled = false;
  }
}

/* ---------- holdings ---------- */
function showHoldingType(type) {
  holdingType = type;
  var chit = type === 'CHIT';
  $('holdingTab-chit').classList.toggle('active', chit);
  $('holdingTab-investment').classList.toggle('active', !chit);
  $('holdingTab-chit').setAttribute('aria-selected', chit);
  $('holdingTab-investment').setAttribute('aria-selected', !chit);
  $('holdingPanel-chit').classList.toggle('active', chit);
  $('holdingPanel-investment').classList.toggle('active', !chit);
}

function renderHoldings() {
  var all = DATA.holdings || [], chit = all.filter(function (r) { return r.type === 'CHIT'; }), inv = all.filter(function (r) { return r.type === 'INVESTMENT'; });
  var invested = sum(inv, function (r) { return r.amount; }), current = sum(inv, function (r) { return r.currentValue; }), gain = current - invested;
  $('chitHoldingTotal').textContent = money(sum(chit, function (r) { return r.amount; }));
  $('investmentInvested').textContent = money(invested);
  $('investmentTotal').textContent = money(current);
  var g = $('investmentGainLoss');
  g.textContent = (gain > 0 ? '+' : gain < 0 ? '−' : '') + money(Math.abs(gain));
  g.className = gain < 0 ? 'negative-value' : 'positive-value';

  function rows(list, hostId, isInv) {
    var host = $(hostId);
    if (!list.length) { host.innerHTML = '<div class="day-empty">No entries yet. Add your first item.</div>'; return; }
    list = list.slice().sort(function (a, b) { return b.date.localeCompare(a.date); });
    host.innerHTML = '<div class="holding-list-head' + (isInv ? ' investment-columns' : '') + '"><span>Item</span><span>Date</span><span>Invested</span>' + (isInv ? '<span>Current value</span>' : '') + '<span></span></div>' +
      list.map(function (r) {
        var date = keyToDate(r.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        var editVal = isInv ? '<span class="current-value-edit"><input type="number" min="0" step="0.01" value="' + Number(r.currentValue) + '" aria-label="Current value for ' + esc(r.item) + '"><button data-value-save="' + esc(r.id) + '">Save</button></span>' : '';
        var actions = '<span class="holding-actions"><button data-holding-edit="' + esc(r.id) + '">Edit</button><button class="delete-btn" data-holding-delete="' + esc(r.id) + '">Delete</button></span>';
        return '<div class="holding-row' + (isInv ? ' investment-columns' : '') + '"><b>' + esc(r.item) + '</b><span>' + date + '</span><strong>' + money(r.amount) + '</strong>' + editVal + actions + '</div>';
      }).join('');
  }
  rows(chit, 'chitHoldingList', false);
  rows(inv, 'investmentList', true);
}

function openHoldingModal(type) {
  editingHoldingId = null;
  holdingType = type;
  $('holdingModalEyebrow').textContent = 'Holdings entry';
  $('holdingModalTitle').textContent = type === 'CHIT' ? 'Add CHIT holding' : 'Add investment';
  $('holdingSaveBtn').textContent = 'Save item';
  ['holdingItemInput', 'holdingAmountInput', 'holdingCurrentValueInput'].forEach(function (id) { $(id).value = ''; });
  $('holdingDateInput').value = localKey(new Date());
  $('holdingCurrentValueWrap').style.display = type === 'INVESTMENT' ? 'block' : 'none';
  $('holdingSaveStatus').textContent = '';
  openModal('holdingModal');
}

function openEditHoldingModal(id) {
  var item = (DATA.holdings || []).find(function (h) { return h.id === id; });
  if (!item) return;
  openHoldingModal(item.type);
  editingHoldingId = item.id;
  $('holdingModalEyebrow').textContent = 'Edit entry';
  $('holdingModalTitle').textContent = item.type === 'CHIT' ? 'Edit CHIT holding' : 'Edit investment';
  $('holdingSaveBtn').textContent = 'Save changes';
  $('holdingItemInput').value = item.item;
  $('holdingDateInput').value = item.date;
  $('holdingAmountInput').value = item.amount;
  $('holdingCurrentValueInput').value = item.currentValue;
}

async function saveHolding() {
  var st = $('holdingSaveStatus'), btn = $('holdingSaveBtn');
  var item = $('holdingItemInput').value, date = $('holdingDateInput').value, amt = $('holdingAmountInput').value, cv = $('holdingCurrentValueInput').value;
  if (!item.trim() || !date || !(Number(amt) > 0)) {
    st.className = 'status err';
    st.textContent = 'Enter an item name, a date and an amount above zero.';
    return;
  }
  btn.disabled = true;
  st.className = 'status';
  st.textContent = 'Saving…';
  try {
    if (editingHoldingId) await window.AuraAPI.updateHolding(editingHoldingId, holdingType, item, date, amt, cv);
    else await window.AuraAPI.addHolding(holdingType, item, date, amt, cv);
    closeModals();
    await reload(editingHoldingId ? 'Holding updated' : 'Holding added');
  } catch (e) {
    st.className = 'status err';
    st.textContent = errMsg(e);
  } finally {
    btn.disabled = false;
  }
}

/* ---------- dynamic loans ---------- */
function renderLoans() {
  var loans = DATA.loans || [];
  var tabs = $('loanTabs'), panels = $('loanPanels');
  if (!loans.length) {
    tabs.innerHTML = '';
    panels.innerHTML = '<article class="glass-panel" style="padding:28px;text-align:center"><div class="empty">No loans added yet. Click <b>+ Add loan</b> above to start tracking a loan and its EMI schedule.</div></article>';
    return;
  }
  if (!activeLoanId || !loans.some(function (l) { return l.id === activeLoanId; })) activeLoanId = loans[0].id;

  tabs.innerHTML = loans.map(function (l) {
    var on = l.id === activeLoanId;
    return '<button class="loan-tab' + (on ? ' active' : '') + '" role="tab" aria-selected="' + on + '" data-loan-id="' + esc(l.id) + '">' +
      '<span class="bank-icon">' + esc(l.shortCode) + '</span><span>' + esc(l.name) + '</span></button>';
  }).join('');

  panels.innerHTML = loans.map(function (d) {
    var on = d.id === activeLoanId, s = d.summary;
    var pct = s.totalDue > 0 ? Math.round(s.paidAmount / s.totalDue * 100) : 0;
    function stat(label, val) { return '<div class="loan-stat"><div class="loan-label">' + esc(label) + '</div><div class="loan-value">' + esc(val) + '</div></div>'; }
    var tableHtml = d.rows.length
      ? '<div class="scroll"><table><thead><tr><th>Due Date</th><th>Amount</th><th>Principal</th><th>Interest</th><th>Status</th><th></th></tr></thead><tbody>' +
        d.rows.map(function (r) {
          return '<tr class="' + (r.paid ? 'paid' : '') + '"><td>' + esc(r.dateKey) + '</td><td>' + money(r.amount) + '</td><td>' + money(r.principal) + '</td><td>' + money(r.interest) + '</td><td>' + (r.paid ? 'Paid' : 'Open') + '</td>' +
            '<td><button class="received-edit-btn delete-btn" data-inst-delete="' + esc(r.id) + '">Delete</button></td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty">No installments yet. Click <b>+ Add installment</b> to add EMI due dates.</div>';

    return '<article class="glass-panel loan-bank' + (on ? ' active' : '') + '" role="tabpanel">' +
      '<div class="loan-panel-head"><div class="meta">' + d.rows.length + ' installments</div>' +
      '<div class="loan-panel-actions"><button class="secondary-action" data-add-inst="' + esc(d.id) + '">＋ Add installment</button>' +
      '<button class="secondary-action delete-btn" data-loan-delete="' + esc(d.id) + '">Delete loan</button></div></div>' +
      '<div class="loan-progress"><div class="footer-row"><span>Repayment progress</span><span>' + pct + '%</span></div><div class="progress-bar"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="progress-text"><span>' + money(s.paidAmount) + ' paid</span><span>' + money(s.yetToPay) + ' left</span></div></div>' +
      '<div class="loan-summary">' + stat('Total due', money(s.totalDue)) + stat('Paid', money(s.paidAmount)) + stat('Yet to pay', money(s.yetToPay)) + stat('Months paid', s.monthsPaid) +
      stat('Interest paid', money(s.interestPaid)) + stat('Interest to pay', money(s.interestYetToPay)) + stat('Principal paid', money(s.principalPaid)) + stat('Principal to pay', money(s.principalYetToPay)) +
      stat('Next month', s.nextLabel) + stat('Next amount', money(s.nextAmount)) + '</div>' +
      tableHtml + '</article>';
  }).join('');
}

function openLoanModal() {
  $('loanNameInput').value = '';
  $('loanShortCodeInput').value = '';
  $('loanSaveStatus').textContent = '';
  openModal('loanModal');
}

async function saveLoan() {
  var name = $('loanNameInput').value.trim(), code = $('loanShortCodeInput').value.trim();
  var st = $('loanSaveStatus'), btn = $('loanSaveBtn');
  if (!name) { st.className = 'status err'; st.textContent = 'Enter a loan name.'; return; }
  btn.disabled = true;
  st.className = 'status';
  st.textContent = 'Saving…';
  try {
    await window.AuraAPI.addLoan(name, code);
    closeModals();
    await reload('Loan added');
  } catch (e) {
    st.className = 'status err';
    st.textContent = errMsg(e);
  } finally {
    btn.disabled = false;
  }
}

var currentInstLoanId = null;
function openInstallmentModal(loanId) {
  currentInstLoanId = loanId;
  $('instDateInput').value = localKey(new Date());
  $('instAmountInput').value = '';
  $('instPrincipalInput').value = '';
  $('instInterestInput').value = '';
  $('instSaveStatus').textContent = '';
  openModal('installmentModal');
}

async function saveInstallment() {
  var date = $('instDateInput').value, amt = $('instAmountInput').value, prin = $('instPrincipalInput').value, intr = $('instInterestInput').value;
  var st = $('instSaveStatus'), btn = $('instSaveBtn');
  if (!currentInstLoanId || !date || !(Number(amt) > 0)) { st.className = 'status err'; st.textContent = 'Enter a due date and EMI amount above zero.'; return; }
  btn.disabled = true;
  st.className = 'status';
  st.textContent = 'Saving…';
  try {
    await window.AuraAPI.addInstallment(currentInstLoanId, date, amt, prin || 0, intr || 0);
    closeModals();
    await reload('Installment added');
  } catch (e) {
    st.className = 'status err';
    st.textContent = errMsg(e);
  } finally {
    btn.disabled = false;
  }
}

/* ---------- settings modal ---------- */
function openSettingsModal() {
  closeMenu();
  if (!DATA || !DATA.profile) return;
  var p = DATA.profile;
  $('setFullName').value = p.full_name || '';
  $('setHomeExpAmount').value = Number(p.home_exp_amount || 0);
  $('setHomeExpDay').value = Number(p.home_exp_day || 1);
  $('setTightThreshold').value = Number(p.tight_threshold || 5000);
  $('setAlertPercent').value = Number(p.alert_percent || 80);
  $('setReminderDays').value = Number(p.reminder_days || 7);
  $('setLoanAutoPaid').checked = !!p.loan_auto_paid;
  $('settingsSaveStatus').textContent = '';
  openModal('settingsModal');
}

async function saveSettings() {
  var st = $('settingsSaveStatus'), btn = $('settingsSaveBtn');
  btn.disabled = true;
  st.className = 'status';
  st.textContent = 'Saving…';
  try {
    await window.AuraAPI.updateProfile({
      full_name: $('setFullName').value.trim(),
      home_exp_amount: Math.max(0, Number($('setHomeExpAmount').value || 0)),
      home_exp_day: Math.min(31, Math.max(1, parseInt($('setHomeExpDay').value, 10) || 1)),
      tight_threshold: Math.max(0, Number($('setTightThreshold').value || 0)),
      alert_percent: Math.min(100, Math.max(1, Number($('setAlertPercent').value || 80))),
      reminder_days: Math.min(60, Math.max(0, parseInt($('setReminderDays').value, 10) || 7)),
      loan_auto_paid: $('setLoanAutoPaid').checked
    });
    closeModals();
    await reload('Settings saved');
  } catch (e) {
    st.className = 'status err';
    st.textContent = errMsg(e);
  } finally {
    btn.disabled = false;
  }
}

/* ---------- CSV Export (with formula-injection protection) & Import ---------- */
function safeCsvCell(v) {
  var s = String(v == null ? '' : v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function csvDownload(name, rows) {
  var csv = rows.map(function (r) { return r.map(safeCsvCell).join(','); }).join('\r\n');
  var url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' }));
  var a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function exportExpensesCsv() {
  var p = prefixOf(expCursor);
  csvDownload('Aura-Finance-Expenses-' + p + '.csv', [['Date', 'Item', 'Amount', 'Status', 'Note']]
    .concat(actualFor(p).map(function (e) { return [e.date, e.category, e.amount, 'RECORDED', e.note || '']; }))
    .concat(scheduledFor(p).map(function (e) { return [e.date, e.category, e.amount, e.status, e.note || '']; })));
}

function exportHoldingsCsv() {
  csvDownload('Aura-Finance-Holdings.csv', [['Type', 'Item', 'Date', 'Invested Amount', 'Current Value']]
    .concat((DATA.holdings || []).map(function (r) { return [r.type, r.item, r.date, r.amount, r.currentValue]; })));
}

function parseCsvLines(text) {
  var rows = [], row = [], field = '', inQuotes = false;
  for (var i = 0; i < text.length; i++) {
    var c = text[i], next = text[i + 1];
    if (inQuotes) {
      if (c === '"' && next === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field.trim()); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && next === '\n') i++;
        row.push(field.trim());
        if (row.some(function (x) { return x !== ''; })) rows.push(row);
        row = []; field = '';
      } else field += c;
    }
  }
  row.push(field.trim());
  if (row.some(function (x) { return x !== ''; })) rows.push(row);
  return rows;
}

async function handleImportExpenses(file) {
  if (!file) return;
  try {
    var text = await file.text();
    var lines = parseCsvLines(text);
    if (lines.length < 2) throw new Error('CSV needs a header row and at least one data row.');
    var headers = lines[0].map(function (h) { return h.toLowerCase(); });
    var iDate = headers.findIndex(function (h) { return h.includes('date'); });
    var iCat = headers.findIndex(function (h) { return h.includes('item') || h.includes('category'); });
    var iAmt = headers.findIndex(function (h) { return h.includes('amount'); });
    var iNote = headers.findIndex(function (h) { return h.includes('note'); });
    if (iDate < 0 || iCat < 0 || iAmt < 0) throw new Error('CSV must include Date, Category/Item, and Amount columns.');
    var rows = [];
    for (var i = 1; i < lines.length; i++) {
      var r = lines[i];
      var d = (r[iDate] || '').slice(0, 10);
      var amt = parseFloat(String(r[iAmt] || '').replace(/[₹,\s]/g, ''));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !r[iCat] || !(amt > 0)) continue;
      rows.push({ date: d, category: r[iCat].slice(0, 80), amount: amt, note: (iNote >= 0 ? r[iNote] : '').slice(0, 200) });
    }
    if (!rows.length) throw new Error('No valid rows found (use YYYY-MM-DD dates).');
    await window.AuraAPI.bulkInsertExpenses(rows);
    await reload('Imported ' + rows.length + ' expenses');
  } catch (e) {
    toast(errMsg(e), true);
  }
}

async function handleImportHoldings(file) {
  if (!file) return;
  try {
    var text = await file.text();
    var lines = parseCsvLines(text);
    if (lines.length < 2) throw new Error('CSV needs a header row and at least one data row.');
    var headers = lines[0].map(function (h) { return h.toLowerCase(); });
    var iType = headers.findIndex(function (h) { return h.includes('type'); });
    var iItem = headers.findIndex(function (h) { return h.includes('item'); });
    var iDate = headers.findIndex(function (h) { return h.includes('date'); });
    var iAmt = headers.findIndex(function (h) { return h.includes('invest') || h.includes('amount'); });
    var iCur = headers.findIndex(function (h) { return h.includes('current'); });
    if (iType < 0 || iItem < 0 || iDate < 0 || iAmt < 0) throw new Error('CSV must include Type, Item, Date, and Amount columns.');
    var rows = [];
    for (var i = 1; i < lines.length; i++) {
      var r = lines[i];
      var type = String(r[iType] || '').toUpperCase().trim();
      var d = (r[iDate] || '').slice(0, 10);
      var amt = parseFloat(String(r[iAmt] || '').replace(/[₹,\s]/g, ''));
      var cur = iCur >= 0 ? parseFloat(String(r[iCur] || '').replace(/[₹,\s]/g, '')) : amt;
      if ((type !== 'CHIT' && type !== 'INVESTMENT') || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !r[iItem] || !(amt > 0)) continue;
      rows.push({ type: type, item: r[iItem].slice(0, 80), date: d, amount: amt, currentValue: isNaN(cur) ? amt : cur });
    }
    if (!rows.length) throw new Error('No valid holding rows found.');
    await window.AuraAPI.bulkInsertHoldings(rows);
    await reload('Imported ' + rows.length + ' holdings');
  } catch (e) {
    toast(errMsg(e), true);
  }
}

/* ---------- theme ---------- */
function setDark(on) { document.body.classList.toggle('dark', on); $('darkToggle').textContent = on ? '☀' : '☾'; }
function toggleDark() { var on = !document.body.classList.contains('dark'); setDark(on); store('auraDark', on ? '1' : '0'); }
function initTheme() {
  var saved = store('auraDark');
  setDark(saved !== null ? saved === '1' : !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches));
}

/* ---------- events ---------- */
var ACTIONS = {
  openMenu: openMenu, closeMenu: closeMenu, loadData: loadData, toggleDark: toggleDark,
  calPrev: function () { changeCalendarMonth(-1); }, calNext: function () { changeCalendarMonth(1); },
  expPrev: function () { expCursor = new Date(expCursor.getFullYear(), expCursor.getMonth() - 1, 1); renderExpenses(); },
  expNext: function () { expCursor = new Date(expCursor.getFullYear(), expCursor.getMonth() + 1, 1); renderExpenses(); },
  openExpense: openExpenseModal, saveExpense: saveExpense,
  parseSmsInput: parseSmsInput, pasteSmsClipboard: pasteSmsClipboard,
  openReceived: openReceivedModal, saveReceived: saveReceived,
  openBudgetItem: openBudgetItemModal, saveBudgetItem: saveBudgetItem,
  exportExpenses: exportExpensesCsv, exportHoldings: exportHoldingsCsv,
  importExpensesTrigger: function () { $('importExpensesFile').click(); },
  importHoldingsTrigger: function () { $('importHoldingsFile').click(); },
  addChit: function () { openHoldingModal('CHIT'); }, addInvestment: function () { openHoldingModal('INVESTMENT'); },
  saveHolding: saveHolding,
  openLoanModal: openLoanModal, saveLoan: saveLoan, saveInstallment: saveInstallment,
  openSettings: openSettingsModal, saveSettings: saveSettings,
  showReset: function () { window.AuraAuth.setMode('reset'); },
  signInGoogle: function () { window.AuraAuth.signInWithGoogle(); },
  signOut: function () { window.AuraAuth.signOut(); }
};

document.addEventListener('click', async function (ev) {
  var el = ev.target;
  if (el.classList && el.classList.contains('modal')) { closeModals(); return; }
  if (el.id === 'scrim') { closeMenu(); return; }
  var t = el.closest('[data-auth-mode],[data-action],[data-quick-cat],[data-section],[data-close],[data-loan-id],[data-add-inst],[data-loan-delete],[data-inst-delete],[data-holding],[data-payment-action],[data-expense-edit],[data-expense-delete],[data-budget-delete],[data-holding-edit],[data-holding-delete],[data-value-save],[data-day],[data-day-open]');
  if (!t) return;

  if (t.dataset.authMode) return window.AuraAuth.setMode(t.dataset.authMode);
  if (t.dataset.quickCat) { $('expenseCategoryInput').value = t.dataset.quickCat; $('expenseAmountInput').focus(); return; }
  if (t.hasAttribute('data-close')) return closeModals();
  if (t.dataset.action) return ACTIONS[t.dataset.action] && ACTIONS[t.dataset.action]();
  if (t.dataset.section) { openSection(t.dataset.section); closeMenu(); return; }
  if (t.dataset.loanId) { activeLoanId = t.dataset.loanId; return renderLoans(); }
  if (t.dataset.addInst) return openInstallmentModal(t.dataset.addInst);
  if (t.dataset.holding) return showHoldingType(t.dataset.holding);
  if (t.dataset.day) { selectedDate = t.dataset.day; renderCalendar(); return; }
  if (t.dataset.dayOpen) { selectedDate = t.dataset.dayOpen; calCursor = firstOfMonth(keyToDate(selectedDate)); openSection('home'); renderCalendar(); return; }

  try {
    if (t.dataset.paymentAction) {
      t.disabled = true;
      await window.AuraAPI.setPaymentStatus(t.dataset.date, t.dataset.itemKey, t.dataset.item, t.dataset.paymentAction);
      await reload(t.dataset.paymentAction === 'PAID' ? 'Marked as paid' : 'Marked as open');
    } else if (t.dataset.expenseEdit) {
      openEditExpenseModal(t.dataset.expenseEdit);
    } else if (t.dataset.expenseDelete) {
      if (!confirm('Delete this expense? This cannot be undone.')) return;
      t.disabled = true;
      await window.AuraAPI.deleteExpense(t.dataset.expenseDelete);
      await reload('Expense deleted');
    } else if (t.dataset.budgetDelete) {
      t.disabled = true;
      await window.AuraAPI.deleteBudgetItem(t.dataset.budgetDelete);
      await reload('Planned item deleted');
    } else if (t.dataset.holdingEdit) {
      openEditHoldingModal(t.dataset.holdingEdit);
    } else if (t.dataset.holdingDelete) {
      if (!confirm('Delete this holding entry? This cannot be undone.')) return;
      t.disabled = true;
      await window.AuraAPI.deleteHolding(t.dataset.holdingDelete);
      await reload('Holding deleted');
    } else if (t.dataset.valueSave) {
      var input = t.parentElement.querySelector('input');
      t.disabled = true;
      await window.AuraAPI.updateInvestmentCurrentValue(t.dataset.valueSave, input.value);
      await reload('Value updated');
    } else if (t.dataset.loanDelete) {
      if (!confirm('Delete this loan and all its installments? This cannot be undone.')) return;
      t.disabled = true;
      await window.AuraAPI.deleteLoan(t.dataset.loanDelete);
      await reload('Loan deleted');
    } else if (t.dataset.instDelete) {
      t.disabled = true;
      await window.AuraAPI.deleteInstallment(t.dataset.instDelete);
      await reload('Installment deleted');
    }
  } catch (e) {
    t.disabled = false;
    toast(errMsg(e), true);
  }
});

document.addEventListener('keydown', function (ev) {
  if (ev.key === 'Escape') { closeModals(); closeMenu(); return; }
  if (ev.key === 'Tab') {
    var m = document.querySelector('.modal.show');
    if (!m) return;
    var f = m.querySelectorAll('button,input:not([type=hidden]),select');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  }
});

$('authForm').addEventListener('submit', function (ev) {
  ev.preventDefault();
  window.AuraAuth.submit();
});
$('expenseDateInput').addEventListener('change', loadExpenseTemplates);
$('expenseTemplateInput').addEventListener('change', applyExpenseTemplate);
$('expenseSearch').addEventListener('input', renderExpenses);
$('importExpensesFile').addEventListener('change', function (e) { handleImportExpenses(e.target.files[0]); e.target.value = ''; });
$('importHoldingsFile').addEventListener('change', function (e) { handleImportHoldings(e.target.files[0]); e.target.value = ''; });

/* pull to refresh */
(function () {
  var startY = 0, pulling = false;
  document.addEventListener('touchstart', function (e) {
    if (window.scrollY === 0 && !anyModalOpen() && !$('drawer').classList.contains('open')) {
      startY = e.touches[0].clientY;
      pulling = true;
    }
  }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (pulling && e.changedTouches[0].clientY - startY > 90 && window.AuraAuth.user) {
      toast('Refreshing…');
      loadData();
    }
    pulling = false;
  }, { passive: true });
})();

/* ---------- bootstrap ---------- */
initTheme();
window.AuraAuth.init(showAppShell, showAuthScreen);
