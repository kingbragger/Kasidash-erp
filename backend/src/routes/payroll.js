import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'payroll' }));

// NOTE: South African statutory rates (PAYE, UIF, SDL) are configured via env
// and must be independently verified before any claim of statutory compliance.

const UIF_RATE = parseFloat(process.env.ZA_UIF_RATE || '0.01');
const UIF_MAX_EARNINGS = parseFloat(process.env.ZA_UIF_MAX_EARNINGS || '17712');
const SDL_RATE = parseFloat(process.env.ZA_SDL_RATE || '0.01');
const SDL_THRESHOLD = parseFloat(process.env.ZA_SDL_THRESHOLD || '500000');

// ---------------------------------------------------------------------------
// Payroll components (earnings/deductions definitions)
// ---------------------------------------------------------------------------

router.get('/components', authenticate, resolveCompany, async (_req, res) => {
  try {
    const isOwner = await isPlatformOwner(_req.user.id);
    let query = supabase.from('payroll_components').select('*').order('name', { ascending: true });
    if (!isOwner) query = query.eq('company_id', _req.companyId);
    const { data, error } = await query;
    if (error) throw error;
    return res.json({ components: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Payroll runs
// ---------------------------------------------------------------------------

const runSchema = z.object({
  periodName: z.string().min(1).max(100),
  startDate: z.string(),
  endDate: z.string(),
  payDate: z.string(),
});

router.post('/runs', authenticate, requirePermission('payroll.runs.create'), async (req, res) => {
  try {
    const payload = runSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    const { data, error } = await supabase
      .from('payroll_runs')
      .insert({
        company_id: companyId,
        period_name: payload.periodName,
        start_date: payload.startDate,
        end_date: payload.endDate,
        pay_date: payload.payDate,
        status: 'draft',
        created_by: req.employeeId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'payroll:run_create',
      resource: 'payroll_runs',
      resourceId: data.id,
      details: { period: payload.periodName },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ payrollRun: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create payroll run' });
  }
});

router.get('/runs', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('payroll_runs').select('*').order('created_at', { ascending: true });
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error) throw error;
    return res.json({ payrollRuns: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Calculate payslip for an employee within a run
// ---------------------------------------------------------------------------

router.post('/runs/:runId/calculate', authenticate, requirePermission('payroll.runs.update'), async (req, res) => {
  try {
    const { employeeId, basicSalary, allowances = 0, overtime = 0, bonus = 0, commission = 0, deductions = 0 } = z.object({
      employeeId: z.string().uuid(),
      basicSalary: z.number().min(0),
      allowances: z.number().min(0).default(0),
      overtime: z.number().min(0).default(0),
      bonus: z.number().min(0).default(0),
      commission: z.number().min(0).default(0),
      deductions: z.number().min(0).default(0),
    }).parse(req.body);

    const runId = req.params.runId;

    const { data: run } = await supabase.from('payroll_runs').select('*').eq('id', runId).single();
    if (!run) return res.status(404).json({ error: 'Payroll run not found' });

    const grossEarnings = parseFloat((basicSalary + allowances + overtime + bonus + commission).toFixed(2));

    // UIF: 1% of remuneration capped at UIF_MAX_EARNINGS (employee + employer each 1%)
    const uifEarnings = Math.min(grossEarnings, UIF_MAX_EARNINGS);
    const uifEmployee = parseFloat((uifEarnings * UIF_RATE).toFixed(2));
    const uifEmployer = parseFloat((uifEarnings * UIF_RATE).toFixed(2));

    // PAYE placeholder: SARS progressive tables not implemented; mark for verification
    const paye = 0;

    const totalDeductions = parseFloat((deductions + uifEmployee + paye).toFixed(2));
    const netPay = parseFloat((grossEarnings - totalDeductions).toFixed(2));

    const payslip = {
      payroll_run_id: runId,
      employee_id: employeeId,
      period_name: run.period_name,
      basic_salary: basicSalary,
      allowances,
      overtime,
      bonus,
      commission,
      gross_earnings: grossEarnings,
      paye,
      uif_employee: uifEmployee,
      uif_employer: uifEmployer,
      total_deductions: totalDeductions,
      net_pay: netPay,
      status: 'calculated',
      statutory_note: 'PAYE calculation not yet implemented - verify against current SARS tables before use.',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase.from('payslips').insert(payslip).select().single();
    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: run.company_id,
      action: 'payroll:payslip_calculate',
      resource: 'payslips',
      resourceId: data.id,
      details: { employeeId, grossEarnings, netPay },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ payslip: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Payslip calculation failed' });
  }
});

router.get('/payslips', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('payslips')
      .select(`
        *,
        employee:employees(id, employee_number, first_name, last_name, email),
        payroll_run:payroll_runs(id, period_name, pay_date)
      `)
      .order('created_at', { ascending: false });

    if (!isOwner) query = query.eq('payroll_run.company_id', req.companyId);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ payslips: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Approve a payroll run
// ---------------------------------------------------------------------------

router.post('/runs/:runId/approve', authenticate, requirePermission('payroll.runs.approve'), async (req, res) => {
  try {
    const { data: run } = await supabase.from('payroll_runs').select('id, company_id, status').eq('id', req.params.runId).single();
    if (!run) return res.status(404).json({ error: 'Payroll run not found' });
    if (run.status !== 'draft') return res.status(400).json({ error: 'Only draft runs can be approved' });

    const { data, error } = await supabase
      .from('payroll_runs')
      .update({ status: 'approved', approved_by: req.user.id, approved_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', req.params.runId)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Payroll run not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: run.company_id,
      action: 'payroll:run_approve',
      resource: 'payroll_runs',
      resourceId: run.id,
      details: {},
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ payrollRun: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to approve payroll run' });
  }
});

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase.from('employees').select('is_platform_owner').eq('user_id', userId).single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
