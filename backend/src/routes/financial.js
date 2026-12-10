import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'financial' }));

// ---------------------------------------------------------------------------
// Chart of Accounts
// ---------------------------------------------------------------------------

router.get('/chart-of-accounts', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('chart_of_accounts').select('*').order('account_code', { ascending: true });
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error) throw error;
    return res.json({ accounts: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

const accountSchema = z.object({
  accountCode: z.string().min(1).max(50),
  name: z.string().min(1).max(200),
  type: z.enum(['asset', 'liability', 'equity', 'revenue', 'expense']),
  subtype: z.string().max(100).optional(),
  description: z.string().max(1000).optional(),
  currency: z.string().max(10).optional().default('ZAR'),
  isReconciliation: z.boolean().optional().default(false),
});

router.post('/chart-of-accounts', authenticate, requirePermission('financial.accounts.create'), async (req, res) => {
  try {
    const payload = accountSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    const { data, error } = await supabase
      .from('chart_of_accounts')
      .insert({
        company_id: companyId,
        account_code: payload.accountCode,
        name: payload.name,
        type: payload.type,
        subtype: payload.subtype || null,
        description: payload.description || null,
        currency: payload.currency,
        is_reconciliation: payload.isReconciliation,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'financial:account_create',
      resource: 'chart_of_accounts',
      resourceId: data.id,
      details: { accountCode: data.account_code, name: data.name },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ account: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create account' });
  }
});

// ---------------------------------------------------------------------------
// Journal entries (double entry)
// ---------------------------------------------------------------------------

const insertJournalSchema = z.object({
  reference: z.string().max(200).optional(),
  description: z.string().min(1).max(1000),
  transactionDate: z.string(),
  lines: z.array(z.object({
    accountId: z.string().uuid(),
    debit: z.number().min(0).default(0),
    credit: z.number().min(0).default(0),
    description: z.string().max(1000).optional().nullable(),
  })).min(2),
});

router.post('/journal-entries', authenticate, requirePermission('financial.journals.create'), async (req, res) => {
  try {
    const payload = insertJournalSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    // Validate double entry: total debits == total credits
    const totalDebit = payload.lines.reduce((sum, l) => sum + (l.debit || 0), 0);
    const totalCredit = payload.lines.reduce((sum, l) => sum + (l.credit || 0), 0);
    if (Math.abs(totalDebit - totalCredit) > 0.001) {
      return res.status(400).json({ error: 'Journal entry is not balanced: total debits must equal total credits' });
    }

    // Auto-generate journal number
    const { data: last } = await supabase
      .from('journal_entries')
      .select('journal_number')
      .eq('company_id', companyId)
      .order('journal_number', { ascending: false })
      .limit(1)
      .single();
    let next = 1;
    if (last && last.journal_number) {
      const m = last.journal_number.match(/JE-(\d+)/);
      if (m) next = parseInt(m[1], 10) + 1;
    }
    const journalNumber = `JE-${String(next).padStart(6, '0')}`;

    const { data: journal, error: jErr } = await supabase
      .from('journal_entries')
      .insert({
        company_id: companyId,
        journal_number: journalNumber,
        reference: payload.reference || null,
        description: payload.description,
        transaction_date: payload.transactionDate,
        total_debit: totalDebit,
        total_credit: totalCredit,
        status: 'posted',
        created_by: req.employeeId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (jErr) throw jErr;

    const linesWithJournal = payload.lines.map((l) => ({
      journal_entry_id: journal.id,
      account_id: l.accountId,
      debit: l.debit,
      credit: l.credit,
      description: l.description || null,
      created_at: new Date().toISOString(),
    }));

    const { error: lErr } = await supabase.from('journal_entry_lines').insert(linesWithJournal);
    if (lErr) throw lErr;

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'financial:journal_post',
      resource: 'journal_entries',
      resourceId: journal.id,
      details: { journalNumber, totalDebit, totalCredit, lineCount: payload.lines.length },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ journal: { ...journal, lines: linesWithJournal } });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to post journal entry' });
  }
});

router.get('/journal-entries', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('journal_entries')
      .select(`
        *,
        lines:journal_entry_lines(*),
        employee:employees(id, employee_number, first_name, last_name)
      `)
      .order('transaction_date', { ascending: false });

    if (!isOwner) query = query.eq('company_id', req.companyId);

    const { startDate, endDate, limit } = req.query;
    if (startDate) query = query.gte('transaction_date', startDate);
    if (endDate) query = query.lte('transaction_date', endDate);
    if (limit) query = query.limit(parseInt(limit, 10));
    else query = query.limit(100);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ journalEntries: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Trial balance
// ---------------------------------------------------------------------------

router.get('/trial-balance', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    const { asOfDate } = req.query;
    const companyId = req.companyId;

    let query = supabase.from('journal_entry_lines')
      .select(`
        account_id,
        debit,
        credit,
        journal_entry:journal_entries(transaction_date, status)
      `);

    if (!isOwner) {
      // join through journal_entries to filter by company
      query = query.eq('journal_entry.company_id', companyId);
    } else if (companyId) {
      query = query.eq('journal_entry.company_id', companyId);
    }

    if (asOfDate) {
      query = query.lte('journal_entry.transaction_date', asOfDate);
    }
    query = query.eq('journal_entry.status', 'posted');

    const { data, error } = await query;
    if (error) throw error;

    // Aggregate by account
    const accountMap = new Map();
    for (const line of (data || [])) {
      const key = line.account_id;
      if (!accountMap.has(key)) accountMap.set(key, { debit: 0, credit: 0 });
      const acc = accountMap.get(key);
      acc.debit += (line.debit || 0);
      acc.credit += (line.credit || 0);
    }

    // Fetch account names
    const accountIds = Array.from(accountMap.keys());
    let accounts = [];
    if (accountIds.length > 0) {
      const { data: accts } = await supabase.from('chart_of_accounts').select('id, account_code, name, type').in('id', accountIds);
      accounts = accts || [];
    }

    const trialBalance = accounts.map((acc) => {
      const line = accountMap.get(acc.id) || { debit: 0, credit: 0 };
      const balance = line.debit - line.credit;
      return {
        accountCode: acc.account_code,
        accountName: acc.name,
        type: acc.type,
        debit: line.debit,
        credit: line.credit,
        balance,
      };
    });

    const totalDebit = trialBalance.reduce((s, a) => s + a.debit, 0);
    const totalCredit = trialBalance.reduce((s, a) => s + a.credit, 0);

    return res.json({ trialBalance, totalDebit, totalCredit, asOfDate });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to generate trial balance' });
  }
});

// ---------------------------------------------------------------------------
// Income statement (profit & loss)
// ---------------------------------------------------------------------------

router.get('/income-statement', authenticate, resolveCompany, async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const companyId = req.companyId;
    const { data, error } = await supabase
      .from('journal_entry_lines')
      .select(`
        debit, credit,
        account:chart_of_accounts(id, name, type),
        journal_entry:journal_entries(transaction_date, status)
      `)
      .eq('journal_entry.status', 'posted')
      .gte('journal_entry.transaction_date', startDate)
      .lte('journal_entry.transaction_date', endDate);

    if (error) throw error;

    const accounts = {};
    for (const line of (data || [])) {
      if (!line.account || line.account.type !== 'revenue' && line.account.type !== 'expense') continue;
      const key = line.account.id;
      if (!accounts[key]) accounts[key] = { name: line.account.name, type: line.account.type, revenue: 0, expense: 0 };
      if (line.account.type === 'revenue') accounts[key].revenue += (line.credit - line.debit);
      if (line.account.type === 'expense') accounts[key].expense += (line.debit - line.credit);
    }

    let totalRevenue = 0, totalExpense = 0;
    const revenue = [], expenses = [];
    for (const acc of Object.values(accounts)) {
      if (acc.type === 'revenue') { revenue.push(acc); totalRevenue += acc.revenue; }
      else { expenses.push(acc); totalExpense += acc.expense; }
    }

    return res.json({
      startDate, endDate,
      revenue, totalRevenue,
      expenses, totalExpense,
      netProfit: totalRevenue - totalExpense,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to generate income statement' });
  }
});

// ---------------------------------------------------------------------------
// Balance sheet
// ---------------------------------------------------------------------------

router.get('/balance-sheet', authenticate, resolveCompany, async (req, res) => {
  try {
    const { asOfDate } = req.query;
    if (!asOfDate) return res.status(400).json({ error: 'asOfDate is required' });

    const companyId = req.companyId;
    const { data, error } = await supabase
      .from('journal_entry_lines')
      .select(`
        debit, credit,
        account:chart_of_accounts(id, name, type),
        journal_entry:journal_entries(transaction_date, status)
      `)
      .eq('journal_entry.status', 'posted')
      .lte('journal_entry.transaction_date', asOfDate);

    if (error) throw error;

    const accounts = {};
    for (const line of (data || [])) {
      if (!line.account || !['asset', 'liability', 'equity'].includes(line.account.type)) continue;
      const key = line.account.id;
      if (!accounts[key]) accounts[key] = { name: line.account.name, type: line.account.type, balance: 0 };
      accounts[key].balance += (line.debit - line.credit);
    }

    let totalAssets = 0, totalLiabilities = 0, totalEquity = 0;
    const assets = [], liabilities = [], equity = [];
    for (const acc of Object.values(accounts)) {
      if (acc.type === 'asset') { assets.push(acc); totalAssets += acc.balance; }
      else if (acc.type === 'liability') { liabilities.push(acc); totalLiabilities += acc.balance; }
      else { equity.push(acc); totalEquity += acc.balance; }
    }

    return res.json({
      asOfDate,
      assets, totalAssets,
      liabilities, totalLiabilities,
      equity, totalEquity,
      check: totalAssets - (totalLiabilities + totalEquity),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to generate balance sheet' });
  }
});

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase
    .from('employees')
    .select('is_platform_owner')
    .eq('user_id', userId)
    .single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
