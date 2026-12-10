-- =============================================================================
-- KasiDash Enterprise ERP - RLS Recursion Fix
-- =============================================================================
-- Fixes infinite recursion in the employees table RLS policy.
-- The original employee_company_access_employees policy queried public.employees
-- from within itself, causing "infinite recursion detected in policy".
-- Replaced with a direct user_id = auth.uid() check which avoids self-reference.
-- =============================================================================

-- Drop recursive policies on employees (both were self-referencing)
drop policy if exists employee_company_access_employees on public.employees;
drop policy if exists platform_owner_all_employees on public.employees;

-- Replace with non-recursive policy: employees see their own record via user_id
create policy employee_company_access_employees on public.employees
  for all using (
    user_id = auth.uid()
  );

-- =============================================================================
-- Fix: employee_company_memberships view/table does not exist in schema.
-- The resolveCompany middleware queries this, but the schema links employees
-- directly to companies via company_id. Create a view for compatibility.
-- =============================================================================

create or replace view public.employee_company_memberships as
select
  user_id as employee_id,
  company_id,
  true as is_primary,
  created_at,
  updated_at
from public.employees;
