import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'recruitment' }));

// ---------------------------------------------------------------------------
// Job postings
// ---------------------------------------------------------------------------

router.get('/jobs', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('job_postings')
      .select(`
        *,
        applications:job_applications(id, status, created_at)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ jobs: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/jobs', authenticate, requirePermission('recruitment.jobs.manage'), async (req, res) => {
  try {
    const payload = z.object({
      title: z.string().min(1).max(200),
      departmentId: z.string().uuid().optional().nullable(),
      description: z.string().max(5000).optional(),
      requirements: z.string().max(5000).optional(),
      location: z.string().max(200).optional(),
      employmentType: z.string().max(50).optional().default('Full-time'),
      salaryMin: z.number().min(0).optional().nullable(),
      salaryMax: z.number().min(0).optional().nullable(),
      closingDate: z.string().optional().nullable(),
      minAssessmentScore: z.number().int().min(0).max(100).optional().default(0),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('job_postings')
      .insert({
        company_id: req.companyId,
        title: payload.title,
        department_id: payload.departmentId,
        description: payload.description || null,
        requirements: payload.requirements || null,
        location: payload.location || null,
        employment_type: payload.employmentType,
        salary_min: payload.salaryMin,
        salary_max: payload.salaryMax,
        closing_date: payload.closingDate || null,
        min_assessment_score: payload.minAssessmentScore,
        status: 'open',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'recruitment:job_create',
      resource: 'job_postings',
      resourceId: data.id,
      details: { title: data.title },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ job: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create job posting' });
  }
});

// ---------------------------------------------------------------------------
// Job applications
// ---------------------------------------------------------------------------

router.get('/applications', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('job_applications')
      .select(`
        *,
        job:job_postings(id, title),
        employee:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ applications: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/applications', authenticate, requirePermission('recruitment.applications.manage'), async (req, res) => {
  try {
    const payload = z.object({
      jobId: z.string().uuid(),
      applicantName: z.string().min(1).max(200),
      email: z.string().email(),
      phone: z.string().max(50).optional().nullable(),
      coverLetter: z.string().max(5000).optional().nullable(),
      resumeUrl: z.string().max(500).optional().nullable(),
    }).parse(req.body);

    const { data: job } = await supabase.from('job_postings').select('company_id').eq('id', payload.jobId).single();
    if (!job) return res.status(404).json({ error: 'Job posting not found' });

    const { data, error } = await supabase
      .from('job_applications')
      .insert({
        job_id: payload.jobId,
        company_id: job.company_id,
        applicant_name: payload.applicantName,
        email: payload.email,
        phone: payload.phone || null,
        cover_letter: payload.coverLetter,
        resume_url: payload.resumeUrl,
        stage: 'applied',
        status: 'pending',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: job.company_id,
      action: 'recruitment:application_create',
      resource: 'job_applications',
      resourceId: data.id,
      details: { jobId: payload.jobId, applicant: payload.applicantName },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ application: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create application' });
  }
});

// ---------------------------------------------------------------------------
// Update application stage (screening, interview, assessment, approval, rejection, onboarding)
// ---------------------------------------------------------------------------

router.post('/applications/:id/stage', authenticate, requirePermission('recruitment.applications.manage'), async (req, res) => {
  try {
    const { stage, status, assessmentScore, notes } = z.object({
      stage: z.string().max(100),
      status: z.string().max(50),
      assessmentScore: z.number().int().min(0).max(100).optional().nullable(),
      notes: z.string().max(2000).optional().nullable(),
    }).parse(req.body);

    const { data: app } = await supabase.from('job_applications').select('id, company_id, job_id').eq('id', req.params.id).single();
    if (!app) return res.status(404).json({ error: 'Application not found' });

    const updates = { stage, status, updated_at: new Date().toISOString() };
    if (assessmentScore !== undefined) updates.assessment_score = assessmentScore;
    if (notes !== undefined) updates.notes = notes;

    // Auto-convert to employee when onboarding authorized
    if (stage === 'onboarding' && status === 'approved') {
      // Create employee record from applicant
      const { data: newEmp } = await supabase
        .from('employees')
        .insert({
          company_id: app.company_id,
          first_name: payloadName(app),
          last_name: '',
          email: app.email || null,
          phone: app.phone || null,
          position: 'New Hire',
          department_id: null,
          status: 'active',
          is_verified: false,
          must_change_password: true,
          role: 'employee',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();
      updates.employee_id = newEmp.id;
    }

    const { data, error } = await supabase
      .from('job_applications')
      .update(updates)
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Application not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: app.company_id,
      action: 'recruitment:application_stage',
      resource: 'job_applications',
      resourceId: app.id,
      details: { stage, status, assessmentScore },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ application: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update application stage' });
  }
});

// ---------------------------------------------------------------------------
// Recruitment statistics
// ---------------------------------------------------------------------------

router.get('/stats', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('job_applications').select('stage, status');
    if (error) throw error;
    const stats = (data || []).reduce((acc, a) => {
      acc.total = (acc.total || 0) + 1;
      acc[a.stage] = (acc[a.stage] || 0) + 1;
      acc[a.status] = (acc[a.status] || 0) + 1;
      return acc;
    }, {});
    return res.json({ stats });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to get recruitment stats' });
  }
});

function payloadName(app) {
  return (app && app.applicant_name) || 'Employee';
}

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase.from('employees').select('is_platform_owner').eq('user_id', userId).single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
