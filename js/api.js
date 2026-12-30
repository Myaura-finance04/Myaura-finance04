/* Aura Finance — Supabase PostgreSQL API Layer
 * Every query is automatically scoped to the signed-in user by Postgres RLS
 * (user_id = auth.uid()).
 */
(function () {
  function db() {
    if (!window.AuraAuth || !window.AuraAuth.client) {
      throw new Error('Not connected to Supabase.');
    }
    return window.AuraAuth.client;
  }

  function uid() {
    if (!window.AuraAuth || !window.AuraAuth.user) {
      throw new Error('Please sign in first.');
    }
    return window.AuraAuth.user.id;
  }

  function check(res) {
    if (res.error) throw res.error;
    return res.data;
  }

  function cleanNum(v) {
    var n = parseFloat(String(v == null ? '' : v).replace(/[₹,\s]/g, ''));
    return isNaN(n) ? 0 : n;
  }

  function normKey(v) {
    return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function formatTimestamp(d) {
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  window.AuraAPI = {
    async getDashboardData() {
      var userId = uid();
      var [profRes, expRes, holdRes, budRes, budItemsRes, loansRes, instRes, statusRes] = await Promise.all([
        db().from('profiles').select('*').eq('id', userId).maybeSingle(),
        db().from('expenses').select('*').order('date', { ascending: false }),
        db().from('holdings').select('*').order('date', { ascending: false }),
        db().from('monthly_budgets').select('*'),
        db().from('monthly_budget_items').select('*').order('created_at', { ascending: true }),
        db().from('loans').select('*').order('created_at', { ascending: true }),
        db().from('loan_installments').select('*').order('due_date', { ascending: true }),
        db().from('payment_statuses').select('*')
      ]);

      var profile = check(profRes);
      if (!profile) {
        var inserted = check(await db().from('profiles').insert({
          id: userId,
          email: window.AuraAuth.user.email || '',
          full_name: (window.AuraAuth.user.user_metadata && window.AuraAuth.user.user_metadata.full_name) || ''
        }).select().single());
        profile = inserted;
      }

      var expenses = (check(expRes) || []).map(function (r) {
        return {
          id: r.id,
          date: r.date,
          category: r.category,
          amount: Number(r.amount),
          note: r.note || ''
        };
      });

      var holdings = (check(holdRes) || []).map(function (r) {
        return {
          id: r.id,
          type: r.type,
          item: r.item,
          date: r.date,
          amount: Number(r.amount),
          currentValue: Number(r.current_value)
        };
      });

      var budgets = check(budRes) || [];
      var budgetItems = check(budItemsRes) || [];
      var monthMap = {};
      budgets.forEach(function (b) {
        monthMap[b.month_key] = { name: b.month_key, receivedAmount: Number(b.received_amount || 0), rows: [] };
      });
      budgetItems.forEach(function (bi) {
        if (!monthMap[bi.month_key]) {
          monthMap[bi.month_key] = { name: bi.month_key, receivedAmount: 0, rows: [] };
        }
        monthMap[bi.month_key].rows.push({
          id: bi.id,
          item: bi.item,
          amount: Number(bi.amount),
          include: !!bi.include
        });
      });

      var paymentStatuses = (check(statusRes) || []).map(function (s) {
        return {
          date: s.date,
          itemKey: s.item_key,
          category: s.item_label,
          status: s.status
        };
      });

      var statusLookup = {};
      paymentStatuses.forEach(function (s) {
        statusLookup[s.date + '|' + s.itemKey] = s.status;
      });

      var loansRaw = check(loansRes) || [];
      var instRaw = check(instRes) || [];
      var todayStr = new Date().toISOString().slice(0, 10);

      var loans = loansRaw.map(function (loan) {
        var rows = instRaw.filter(function (i) { return i.loan_id === loan.id; });
        var s = {
          totalDue: 0, paidAmount: 0, monthsPaid: 0,
          interestPaid: 0, interestYetToPay: 0,
          principalPaid: 0, principalYetToPay: 0,
          yetToPay: 0, nextLabel: 'All paid', nextAmount: 0, nextDate: ''
        };
        var next = null;
        var mappedRows = rows.map(function (r) {
          var amt = Number(r.amount);
          var prin = Number(r.principal || 0);
          var intr = Number(r.interest || 0);
          var saved = statusLookup[r.due_date + '|' + loan.emi_key];
          var paid = saved ? saved === 'PAID' : (!!profile.loan_auto_paid && r.due_date <= todayStr);
          s.totalDue += amt;
          if (paid) {
            s.paidAmount += amt;
            s.monthsPaid++;
            s.interestPaid += intr;
            s.principalPaid += prin;
          } else {
            s.interestYetToPay += intr;
            s.principalYetToPay += prin;
            if (!next) {
              var d = new Date(r.due_date + 'T12:00:00');
              next = {
                amount: amt,
                dateKey: r.due_date,
                label: d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
              };
            }
          }
          return {
            id: r.id,
            paid: paid,
            dateKey: r.due_date,
            amount: amt,
            principal: prin,
            interest: intr
          };
        });
        s.yetToPay = Math.max(s.totalDue - s.paidAmount, 0);
        if (next) {
          s.nextLabel = next.label;
          s.nextAmount = next.amount;
          s.nextDate = next.dateKey;
        }
        return {
          id: loan.id,
          name: loan.name,
          shortCode: loan.short_code,
          emiKey: loan.emi_key,
          summary: s,
          rows: mappedRows
        };
      });

      return {
        updated: formatTimestamp(new Date()),
        profile: profile,
        config: {
          homeExpAmount: Number(profile.home_exp_amount),
          homeExpDay: Number(profile.home_exp_day),
          tightThreshold: Number(profile.tight_threshold),
          alertPercent: Number(profile.alert_percent),
          loanAutoPaid: !!profile.loan_auto_paid,
          reminderDays: Number(profile.reminder_days || 7),
          currencySymbol: profile.currency_symbol || '₹'
        },
        monthly: { months: Object.values(monthMap) },
        expenses: expenses,
        holdings: holdings,
        loans: loans,
        paymentStatuses: paymentStatuses
      };
    },

    /* Expenses */
    async addExpense(date, category, amount, note) {
      check(await db().from('expenses').insert({
        user_id: uid(),
        date: date,
        category: category.trim(),
        amount: Math.round(cleanNum(amount) * 100) / 100,
        note: String(note || '').trim()
      }));
    },

    async updateExpense(id, date, category, amount, note) {
      check(await db().from('expenses').update({
        date: date,
        category: category.trim(),
        amount: Math.round(cleanNum(amount) * 100) / 100,
        note: String(note || '').trim()
      }).eq('id', id));
    },

    async deleteExpense(id) {
      check(await db().from('expenses').delete().eq('id', id));
    },

    async bulkInsertExpenses(rows) {
      var userId = uid();
      var payload = rows.map(function (r) {
        return { user_id: userId, date: r.date, category: r.category, amount: r.amount, note: r.note || '' };
      });
      check(await db().from('expenses').insert(payload));
    },

    /* Holdings */
    async addHolding(type, item, date, amount, currentValue) {
      var amt = Math.round(cleanNum(amount) * 100) / 100;
      var cv = (currentValue === '' || currentValue === null || currentValue === undefined)
        ? amt
        : Math.round(cleanNum(currentValue) * 100) / 100;
      check(await db().from('holdings').insert({
        user_id: uid(),
        type: type,
        item: item.trim(),
        date: date,
        amount: amt,
        current_value: cv
      }));
    },

    async updateHolding(id, type, item, date, amount, currentValue) {
      var amt = Math.round(cleanNum(amount) * 100) / 100;
      var cv = (currentValue === '' || currentValue === null || currentValue === undefined)
        ? amt
        : Math.round(cleanNum(currentValue) * 100) / 100;
      check(await db().from('holdings').update({
        type: type,
        item: item.trim(),
        date: date,
        amount: amt,
        current_value: cv,
        updated_at: new Date().toISOString()
      }).eq('id', id));
    },

    async updateInvestmentCurrentValue(id, value) {
      check(await db().from('holdings').update({
        current_value: Math.round(cleanNum(value) * 100) / 100,
        updated_at: new Date().toISOString()
      }).eq('id', id));
    },

    async deleteHolding(id) {
      check(await db().from('holdings').delete().eq('id', id));
    },

    async bulkInsertHoldings(rows) {
      var userId = uid();
      var payload = rows.map(function (r) {
        return {
          user_id: userId,
          type: r.type,
          item: r.item,
          date: r.date,
          amount: r.amount,
          current_value: r.currentValue
        };
      });
      check(await db().from('holdings').insert(payload));
    },

    /* Monthly Budgets */
    async upsertMonthlyReceived(monthKey, amount) {
      check(await db().from('monthly_budgets').upsert({
        user_id: uid(),
        month_key: monthKey,
        received_amount: Math.max(0, Math.round(cleanNum(amount) * 100) / 100),
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id,month_key' }));
    },

    async addBudgetItem(monthKey, item, amount, include) {
      check(await db().from('monthly_budget_items').insert({
        user_id: uid(),
        month_key: monthKey,
        item: item.trim(),
        amount: Math.max(0, Math.round(cleanNum(amount) * 100) / 100),
        include: !!include
      }));
    },

    async deleteBudgetItem(id) {
      check(await db().from('monthly_budget_items').delete().eq('id', id));
    },

    /* Loans & Installments */
    async addLoan(name, shortCode) {
      var clean = name.trim();
      var code = (shortCode || clean.charAt(0) || 'L').toUpperCase().slice(0, 3);
      var key = normKey(clean) + 'EMI';
      check(await db().from('loans').insert({
        user_id: uid(),
        name: clean,
        short_code: code,
        emi_key: key
      }));
    },

    async deleteLoan(id) {
      check(await db().from('loans').delete().eq('id', id));
    },

    async addInstallment(loanId, dueDate, amount, principal, interest) {
      check(await db().from('loan_installments').insert({
        user_id: uid(),
        loan_id: loanId,
        due_date: dueDate,
        amount: Math.round(cleanNum(amount) * 100) / 100,
        principal: Math.max(0, Math.round(cleanNum(principal) * 100) / 100),
        interest: Math.max(0, Math.round(cleanNum(interest) * 100) / 100)
      }));
    },

    async deleteInstallment(id) {
      check(await db().from('loan_installments').delete().eq('id', id));
    },

    /* Scheduled Payment Statuses */
    async setPaymentStatus(date, itemKey, itemLabel, status) {
      check(await db().from('payment_statuses').upsert({
        user_id: uid(),
        date: date,
        item_key: itemKey,
        item_label: itemLabel,
        status: status,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id,date,item_key' }));
    },

    /* Settings / Profile */
    async updateProfile(fields) {
      fields.updated_at = new Date().toISOString();
      check(await db().from('profiles').update(fields).eq('id', uid()));
    }
  };
})();
