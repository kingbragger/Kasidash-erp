import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'documents' }));

// ---------------------------------------------------------------------------
// Document categories
// ---------------------------------------------------------------------------

router.get('/categories', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('document_categories').select('*').order('name', { ascending: true });
    if (error) throw error;
    return res.json({ categories: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('documents')
      .select(`
        *,
        category:document_categories(id, name),
        uploader:employees(id, employee_number, first_name, last_name, is_verified)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ documents: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/', authenticate, requirePermission('documents.upload'), async (req, res) => {
  try {
    const payload = z.object({
      title: z.string().min(1).max(300),
      description: z.string().max(2000).optional().nullable(),
      categoryId: z.string().uuid().optional().nullable(),
      fileUrl: z.string().max(1000),
      fileType: z.string().max(100).optional().nullable(),
      fileSize: z.number().min(0).optional().nullable(),
      version: z.string().max(50).optional().default('1.0'),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('documents')
      .insert({
        company_id: req.companyId,
        title: payload.title,
        description: payload.description || null,
        category_id: payload.categoryId || null,
        file_url: payload.fileUrl,
        file_type: payload.fileType || null,
        file_size: payload.fileSize || null,
        version: payload.version,
        uploaded_by: req.user.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'documents:upload',
      resource: 'documents',
      resourceId: data.id,
      details: { title: data.title, fileType: data.file_type },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ document: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to upload document' });
  }
});

// ---------------------------------------------------------------------------
// Document versions
// ---------------------------------------------------------------------------

router.get('/:id/versions', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('document_versions')
      .select(`
        *,
        author:employees(id, employee_number, first_name, last_name)
      `)
      .eq('document_id', _req.params.id)
      .order('version_number', { ascending: false });
    if (error) throw error;
    return res.json({ versions: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase.from('employees').select('is_platform_owner').eq('user_id', userId).single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
