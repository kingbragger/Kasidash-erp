import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const initPassword = process.env.INITIAL_ADMIN_PASSWORD;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables');
  process.exit(1);
}

if (!initPassword) {
  console.error('INITIAL_ADMIN_PASSWORD environment variable is not set');
  console.error('Set it in your .env file before running the admin seed.');
  process.exit(1);
}

const admin = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function seed() {
  console.log('[Seed] Creating platform owner account...');

  const email = 'cto@kasidash.co.za';
  const fullName = 'Henry Ndlovu';
  const employeeNumber = 'KD0001';

  // 1. Create auth user (email confirmed)
  const { data: createdUser, error: createError } = await admin.auth.admin.createUser({
    email,
    password: initPassword,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      role: 'platform_owner',
      position: 'Founder, Chief Executive Officer and Chief Technology Officer',
    },
  });

  if (createError) {
    if (createError.message.includes('already registered')) {
      console.log('[Seed] Auth user already exists, updating password...');
      // Extract user id from error message if possible
      const match = createError.message.match(/user "([^"]+)"/);
      const uid = match ? match[1] : null;
      if (uid) {
        await admin.auth.admin.updateUserById(uid, { password: initPassword, email_confirm: true });
      }
      // Find the user id
      const { data: users } = await admin.auth.admin.listUsers();
      const found = users.users.find((u) => u.email === email);
      if (!found) throw new Error('Could not locate existing admin user');
      createdUser.user = found;
    } else {
      throw createError;
    }
  }

  const authUserId = createdUser.user.id;
  console.log('[Seed] Auth user created:', authUserId);

  // 2. Ensure default company exists
  let companyId;
  const { data: existingCo } = await admin.from('companies').select('id').eq('name', "KasiDash & BuildForge (Pty) Ltd").single();
  if (existingCo) {
    companyId = existingCo.id;
  } else {
    const { data: newCo, error: coErr } = await admin.from('companies').insert({
      name: "KasiDash & BuildForge (Pty) Ltd",
      trading_name: 'KasiDash',
      registration_number: 'KP-2024-0001',
      tax_number: 'ZAPENDING',
      industry: 'Information Technology',
      country: 'South Africa',
      currency: 'ZAR',
      timezone: 'Africa/Johannesburg',
      status: 'active',
      plan: 'enterprise',
      subscription_status: 'active',
      settings: {
        branding: { primaryColor: '#2563eb', logoUrl: null },
        modules: { crm: true, whatsapp: true, finance: true, hr: true, payroll: true, inventory: true, procurement: true, manufacturing: true, projects: true, support: true, documents: true, ai: true },
      },
    }).select('id').single();
    if (coErr) throw coErr;
    companyId = newCo.id;
    console.log('[Seed] Default company created:', companyId);
  }

  // 3. Create employee record
  const { data: employee, error: empErr } = await admin.from('employees').insert({
    user_id: authUserId,
    company_id: companyId,
    employee_number: employeeNumber,
    first_name: 'Henry',
    last_name: 'Ndlovu',
    email,
    position: 'Founder, Chief Executive Officer and Chief Technology Officer',
    role: 'platform_owner',
    status: 'active',
    is_verified: true,
    verification_status: 'verified',
    is_platform_owner: true,
    must_change_password: true,
    mfa_enabled: false,
    verification_date: new Date().toISOString(),
    verified_by: authUserId,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).select().single();

  if (empErr) {
    await admin.auth.admin.deleteUser(authUserId).catch(() => {});
    throw empErr;
  }
  console.log('[Seed] Employee created:', employee.id, employeeNumber);

  // 4. Grant Platform Owner role if it exists
  const { data: role } = await admin.from('roles').select('id').eq('name', 'Platform Owner').eq('company_id', companyId).single();
  if (role) {
    await admin.from('employee_roles').insert({
      employee_id: employee.id,
      role_id: role.id,
      assigned_by: authUserId,
      assigned_at: new Date().toISOString(),
    });
    console.log('[Seed] Platform Owner role assigned');
  }

  // 5. Grant verification badge
  await admin.from('verification_badges').insert({
    employee_id: employee.id,
    company_id: companyId,
    badge_type: 'employee',
    status: 'active',
    verified_at: new Date().toISOString(),
    verified_by: authUserId,
    created_at: new Date().toISOString(),
  });
  console.log('[Seed] Verification badge granted');

  console.log('[Seed] Platform owner account ready.');
  console.log('[Seed] Email:', email);
  console.log('[Seed] Employee Number:', employeeNumber);
  console.log('[Seed] MUST CHANGE PASSWORD on first login.');
  console.log('[Seed] Configure MFA for this account.');
}

seed().catch((err) => {
  console.error('[Seed] Fatal:', err.message);
  process.exit(1);
});
