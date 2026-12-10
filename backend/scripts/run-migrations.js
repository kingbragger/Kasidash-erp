import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables');
  process.exit(1);
}

const fs = await import('fs');
const path = await import('path');

const admin = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const migrationDir = path.resolve(process.cwd(), 'supabase/migrations');
const files = fs.readdirSync(migrationDir).filter((f) => f.endsWith('.sql')).sort();

async function run() {
  console.log(`[Migrate] Found ${files.length} migration file(s)`);
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationDir, file), 'utf8');
    console.log(`[Migrate] Applying ${file}...`);
    const { error } = await admin.rpc('pg_exec', { sql }).catch(async () => {
      // Fallback: split and run statements individually via the REST API is not
      // supported directly. Instead we use the /rest/v1/ path is not available
      // for arbitrary SQL, so we instruct the user to run via Supabase SQL Editor.
      return { error: new Error('Use Supabase SQL Editor to apply migrations') };
    });
    if (error) {
      console.error(`[Migrate] Error in ${file}:`, error.message);
    } else {
      console.log(`[Migrate] Applied ${file}`);
    }
  }
  console.log('[Migrate] Done. Note: apply the SQL in /supabase/migrations via Supabase Dashboard > SQL Editor.');
}

run().catch((err) => {
  console.error('[Migrate] Fatal:', err.message);
  process.exit(1);
});
