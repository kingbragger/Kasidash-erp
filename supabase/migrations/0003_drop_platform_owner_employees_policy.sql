-- =============================================================================
-- KasiDash Enterprise ERP - Drop Self-Referencing Platform Owner Policy
-- =============================================================================
-- The platform_owner_all_%I loop in migration 0001 created a
-- platform_owner_all_employees policy on public.employees that queries
-- public.employees within itself, causing infinite recursion.
-- This policy is redundant (employee_company_access_employees covers
-- user_id = auth.uid()) and must be removed.
-- =============================================================================

drop policy if exists platform_owner_all_employees on public.employees;
