-- =============================================================================
--  KasiDash Enterprise ERP - Database Schema
--  Supabase PostgreSQL
-- 
--  Apply this migration to your Supabase project via the SQL Editor or
--  the Supabase CLI:
--    supabase db push
-- 
--  Owner: KasiDash & BuildForge (Pty) Ltd
--  =============================================================================

-- Enable extensions
create extension if not exists pgcrypto;
create extension if not exists "uuid-ossp";

-- -----------------------------------------------------------------------------
-- companies
-- -----------------------------------------------------------------------------
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  trading_name text,
  registration_number text,
  tax_number text,
  industry text,
  country text default 'South Africa',
  currency text default 'ZAR',
  timezone text default 'Africa/Johannesburg',
  status text default 'active' check (status in ('active','suspended','inactive')),
  plan text default 'starter',
  subscription_status text default 'active',
  logo_url text,
  settings jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- branches
-- -----------------------------------------------------------------------------
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  address text,
  city text,
  country text,
  phone text,
  email text,
  is_headquarters boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- departments
-- -----------------------------------------------------------------------------
create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  description text,
  head_employee_id uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- employees (links to Supabase auth.users via user_id)
-- -----------------------------------------------------------------------------
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  company_id uuid not null references public.companies(id) on delete cascade,
  employee_number text not null,
  first_name text not null,
  last_name text not null,
  email text,
  phone text,
  position text,
  department_id uuid references public.departments(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  status text default 'active' check (status in ('active','suspended','terminated','on_leave')),
  role text default 'employee',
  is_verified boolean default false,
  verification_status text default 'unverified',
  verification_date timestamptz,
  verified_by uuid,
  is_platform_owner boolean default false,
  must_change_password boolean default false,
  mfa_enabled boolean default false,
  hire_date date,
  salary numeric,
  bank_account text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(company_id, employee_number),
  unique(company_id, email)
);

-- -----------------------------------------------------------------------------
-- roles
-- -----------------------------------------------------------------------------
create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete cascade,
  name text not null,
  description text,
  level integer default 0,
  is_system boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- permissions
-- -----------------------------------------------------------------------------
create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  codename text not null unique,
  resource text not null,
  action text not null,
  description text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- role_permissions
-- -----------------------------------------------------------------------------
create table if not exists public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  created_at timestamptz default now(),
  unique(role_id, permission_id)
);

-- -----------------------------------------------------------------------------
-- employee_roles (many-to-many employee <-> role)
-- -----------------------------------------------------------------------------
create table if not exists public.employee_roles (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete cascade,
  assigned_by uuid,
  assigned_at timestamptz default now(),
  unique(employee_id, role_id)
);

-- -----------------------------------------------------------------------------
-- employee_role_permissions (direct permission grants to employee, overrides)
-- -----------------------------------------------------------------------------
create table if not exists public.employee_role_permissions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  granted_by uuid,
  granted_at timestamptz default now(),
  unique(employee_id, permission_id)
);

-- -----------------------------------------------------------------------------
-- verification_badges
-- -----------------------------------------------------------------------------
create table if not exists public.verification_badges (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  badge_type text default 'employee' check (badge_type in ('employee','company')),
  status text default 'active' check (status in ('active','revoked','expired')),
  verified_at timestamptz default now(),
  verified_by uuid,
  expires_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- audit_logs
-- -----------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid references public.employees(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  action text not null,
  resource text not null,
  resource_id uuid,
  details jsonb default '{}'::jsonb,
  ip_address text,
  user_agent text,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- customers
-- -----------------------------------------------------------------------------
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  company_name text,
  first_name text,
  last_name text,
  email text,
  phone text,
  address text,
  city text,
  country text,
  tax_number text,
  customer_type text default 'individual' check (customer_type in ('individual','business')),
  status text default 'active' check (status in ('active','inactive','blacklisted')),
  tags text[] default '{}',
  lead_source text,
  assigned_to uuid references public.employees(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- leads
-- -----------------------------------------------------------------------------
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  first_name text not null,
  last_name text not null,
  email text,
  phone text,
  company_name text,
  status text default 'new' check (status in ('new','contacted','qualified','proposal','negotiation','converted','lost')),
  source text,
  score integer default 0 check (score >= 0 and score <= 100),
  value numeric,
  assigned_to uuid references public.employees(id) on delete set null,
  notes text,
  customer_id uuid references public.customers(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- lead_communications
-- -----------------------------------------------------------------------------
create table if not exists public.lead_communications (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  employee_id uuid references public.employees(id) on delete set null,
  channel text default 'whatsapp',
  direction text default 'outbound',
  content text,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- opportunities
-- -----------------------------------------------------------------------------
create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  title text not null,
  description text,
  value numeric default 0,
  currency text default 'ZAR',
  stage text default 'qualification' check (stage in ('qualification','proposal','negotiation','won','lost')),
  probability integer default 0 check (probability >= 0 and probability <= 100),
  expected_close_date date,
  assigned_to uuid references public.employees(id) on delete set null,
  source text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- warehouses
-- -----------------------------------------------------------------------------
create table if not exists public.warehouses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  location text,
  manager_id uuid references public.employees(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- products
-- -----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  description text,
  type text default 'service' check (type in ('physical_product','digital_product','service','subscription')),
  category text,
  sku text,
  barcode text,
  standard_price numeric default 0,
  promotional_price numeric,
  cost_price numeric,
  tax_rate numeric default 0,
  tax_inclusive boolean default true,
  stock_quantity integer default 0,
  reorder_level integer default 0,
  track_inventory boolean default true,
  commission_rate numeric default 0,
  commission_fixed numeric default 0,
  is_active boolean default true,
  image_url text,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- quotes
-- -----------------------------------------------------------------------------
create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  quote_number text not null,
  title text,
  status text default 'draft' check (status in ('draft','sent','accepted','rejected','invoiced','expired')),
  subtotal numeric default 0,
  discount_total numeric default 0,
  tax_total numeric default 0,
  total numeric default 0,
  valid_until date,
  payment_terms text default 'Net 30',
  notes text,
  created_by uuid references public.employees(id) on delete set null,
  sent_at timestamptz,
  responded_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- quote_items
-- -----------------------------------------------------------------------------
create table if not exists public.quote_items (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  description text not null,
  quantity numeric not null default 1,
  unit_price numeric not null default 0,
  tax_rate numeric default 0,
  discount numeric default 0,
  line_total numeric not null default 0,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- invoices
-- -----------------------------------------------------------------------------
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  quote_id uuid references public.quotes(id) on delete set null,
  invoice_number text not null,
  status text default 'draft' check (status in ('draft','sent','paid','partially_paid','overdue','voided')),
  subtotal numeric default 0,
  tax_total numeric default 0,
  total numeric default 0,
  amount_paid numeric default 0,
  balance_due numeric default 0,
  payment_terms text default 'Net 30',
  due_date date,
  notes text,
  created_by uuid references public.employees(id) on delete set null,
  sent_at timestamptz,
  responded_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- invoice_items
-- -----------------------------------------------------------------------------
create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  description text not null,
  quantity numeric not null default 1,
  unit_price numeric not null default 0,
  tax_rate numeric default 0,
  discount numeric default 0,
  line_total numeric not null default 0,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- invoice_payments
-- -----------------------------------------------------------------------------
create table if not exists public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric not null default 0,
  payment_method text,
  reference text,
  payment_date timestamptz default now(),
  recorded_by uuid references public.employees(id) on delete set null,
  notes text,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- chart_of_accounts
-- -----------------------------------------------------------------------------
create table if not exists public.chart_of_accounts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  account_code text not null,
  name text not null,
  type text not null check (type in ('asset','liability','equity','revenue','expense')),
  subtype text,
  description text,
  currency text default 'ZAR',
  is_reconciliation boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(company_id, account_code)
);

-- -----------------------------------------------------------------------------
-- journal_entries
-- -----------------------------------------------------------------------------
create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  journal_number text not null,
  reference text,
  description text not null,
  transaction_date date not null,
  total_debit numeric default 0,
  total_credit numeric default 0,
  status text default 'posted' check (status in ('posted','voided')),
  created_by uuid references public.employees(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- journal_entry_lines
-- -----------------------------------------------------------------------------
create table if not exists public.journal_entry_lines (
  id uuid primary key default gen_random_uuid(),
  journal_entry_id uuid not null references public.journal_entries(id) on delete cascade,
  account_id uuid not null references public.chart_of_accounts(id) on delete cascade,
  debit numeric default 0,
  credit numeric default 0,
  description text,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- subscription_plans
-- -----------------------------------------------------------------------------
create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  price numeric default 0,
  currency text default 'ZAR',
  billing_cycle text default 'monthly' check (billing_cycle in ('monthly','quarterly','yearly')),
  trial_days integer default 14,
  employee_limit integer default 10,
  module_access jsonb default '{}'::jsonb,
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- company_subscriptions
-- -----------------------------------------------------------------------------
create table if not exists public.company_subscriptions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  plan_id uuid not null references public.subscription_plans(id) on delete cascade,
  status text default 'active' check (status in ('trial','active','suspended','cancelled','expired')),
  start_date date,
  trial_ends_at timestamptz,
  next_billing_date timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
;

-- -----------------------------------------------------------------------------
-- stock_levels
-- -----------------------------------------------------------------------------
create table if not exists public.stock_levels (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  quantity integer default 0,
  reserved_quantity integer default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(product_id, warehouse_id)
);

-- -----------------------------------------------------------------------------
-- stock_movements
-- -----------------------------------------------------------------------------
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  movement_type text not null check (movement_type in ('in','out','transfer','adjustment','reservation')),
  quantity integer not null,
  reference text,
  notes text,
  to_warehouse_id uuid references public.warehouses(id) on delete set null,
  created_by uuid references public.employees(id) on delete set null,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- payroll_runs
-- -----------------------------------------------------------------------------
create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  period_name text not null,
  start_date date not null,
  end_date date not null,
  pay_date date not null,
  status text default 'draft' check (status in ('draft','calculated','approved','paid','closed')),
  created_by uuid references public.employees(id) on delete set null,
  approved_by uuid references public.employees(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- payslips
-- -----------------------------------------------------------------------------
create table if not exists public.payslips (
  id uuid primary key default gen_random_uuid(),
  payroll_run_id uuid not null references public.payroll_runs(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  period_name text,
  basic_salary numeric default 0,
  allowances numeric default 0,
  overtime numeric default 0,
  bonus numeric default 0,
  commission numeric default 0,
  gross_earnings numeric default 0,
  paye numeric default 0,
  uif_employee numeric default 0,
  uif_employer numeric default 0,
  total_deductions numeric default 0,
  net_pay numeric default 0,
  status text default 'calculated',
  statutory_note text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- payroll_components
-- -----------------------------------------------------------------------------
create table if not exists public.payroll_components (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  type text not null check (type in ('earning','deduction')),
  amount_type text not null check (amount_type in ('fixed','percentage')),
  value numeric not null default 0,
  is_statutory boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- job_postings
-- -----------------------------------------------------------------------------
create table if not exists public.job_postings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  title text not null,
  description text,
  requirements text,
  location text,
  employment_type text default 'Full-time',
  salary_min numeric,
  salary_max numeric,
  closing_date date,
  min_assessment_score integer default 0,
  status text default 'open' check (status in ('open','closed','draft')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- job_applications
-- -----------------------------------------------------------------------------
create table if not exists public.job_applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.job_postings(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  applicant_name text not null,
  email text,
  phone text,
  cover_letter text,
  resume_url text,
  stage text default 'applied',
  status text default 'pending',
  assessment_score integer,
  notes text,
  employee_id uuid references public.employees(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- onboarding_checklists
-- -----------------------------------------------------------------------------
create table if not exists public.onboarding_checklists (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  title text not null,
  description text,
  order_index integer default 0,
  required boolean default true,
  completed boolean default false,
  completed_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- employee_documents
-- -----------------------------------------------------------------------------
create table if not exists public.employee_documents (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  title text not null,
  file_url text,
  category text,
  uploaded_by uuid references public.employees(id) on delete set null,
  uploaded_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- leave_applications
-- -----------------------------------------------------------------------------
create table if not exists public.leave_applications (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  leave_type text not null,
  start_date date not null,
  end_date date not null,
  reason text,
  status text default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  approved_by uuid references public.employees(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- disciplinary_records
-- -----------------------------------------------------------------------------
create table if not exists public.disciplinary_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  title text not null,
  description text,
  type text default 'warning',
  issued_by uuid references public.employees(id) on delete set null,
  issued_at date default CURRENT_DATE,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- whatsapp_conversations
-- -----------------------------------------------------------------------------
create table if not exists public.whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  phone_number_id text,
  status text default 'open' check (status in ('open','assigned','archived','closed')),
  priority text default 'normal' check (priority in ('low','normal','high','urgent')),
  assigned_to uuid references public.employees(id) on delete set null,
  unread_count integer default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- whatsapp_messages
-- -----------------------------------------------------------------------------
create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.whatsapp_conversations(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  external_message_id text,
  direction text not null check (direction in ('inbound','outbound')),
  type text default 'text',
  content text,
  status text default 'sent',
  external_data jsonb default '{}'::jsonb,
  sent_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- internal_messages
-- -----------------------------------------------------------------------------
create table if not exists public.internal_messages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  sender_id uuid not null references public.employees(id) on delete cascade,
  recipient_id uuid not null references public.employees(id) on delete cascade,
  conversation_id uuid,
  content text not null,
  read boolean default false,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- department_conversations
-- -----------------------------------------------------------------------------
create table if not exists public.department_conversations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  name text not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- announcements
-- -----------------------------------------------------------------------------
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  author_id uuid not null references public.employees(id) on delete cascade,
  title text not null,
  content text not null,
  requires_acknowledgment boolean default false,
  target_department_id uuid references public.departments(id) on delete set null,
  expires_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- announcement_acknowledgments
-- -----------------------------------------------------------------------------
create table if not exists public.announcement_acknowledgments (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  acknowledged_at timestamptz default now(),
  unique(announcement_id, employee_id)
);

-- -----------------------------------------------------------------------------
-- document_categories
-- -----------------------------------------------------------------------------
create table if not exists public.document_categories (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  description text,
  created_at timestamptz default now()
);

-- documents
-- -----------------------------------------------------------------------------
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  title text not null,
  description text,
  category_id uuid references public.document_categories(id) on delete set null,
  file_url text,
  file_type text,
  file_size numeric,
  version text default '1.0',
  uploaded_by uuid not null references public.employees(id) on delete cascade,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
;

-- -----------------------------------------------------------------------------
-- document_versions
-- -----------------------------------------------------------------------------
create table if not exists public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  version_number text not null,
  file_url text,
  author_id uuid references public.employees(id) on delete set null,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- performance_targets
-- -----------------------------------------------------------------------------
create table if not exists public.performance_targets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  metric text not null,
  period_type text not null check (period_type in ('daily','weekly','monthly')),
  target_value numeric not null default 0,
  employee_id uuid references public.employees(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- employee_activity
-- -----------------------------------------------------------------------------
create table if not exists public.employee_activity (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  activity_type text not null,
  metadata jsonb default '{}'::jsonb,
  recorded_at timestamptz default now(),
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- projects
-- -----------------------------------------------------------------------------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  manager_id uuid references public.employees(id) on delete set null,
  name text not null,
  description text,
  start_date date,
  end_date date,
  budget numeric,
  status text default 'planning' check (status in ('planning','active','on_hold','completed','cancelled')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- project_tasks
-- -----------------------------------------------------------------------------
create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  assignee_id uuid references public.employees(id) on delete set null,
  title text not null,
  description text,
  due_date date,
  status text default 'todo' check (status in ('todo','in_progress','review','done','blocked')),
  priority text default 'medium' check (priority in ('low','medium','high','urgent')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- project_milestones
-- -----------------------------------------------------------------------------
create table if not exists public.project_milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null,
  description text,
  target_date date,
  status text default 'pending' check (status in ('pending','in_progress','completed','missed')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- support_tickets
-- -----------------------------------------------------------------------------
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  ticket_number text not null,
  customer_id uuid not null references public.customers(id) on delete cascade,
  subject text not null,
  description text not null,
  status text default 'open' check (status in ('open','pending','in_progress','escalated','resolved','closed')),
  priority text default 'medium' check (priority in ('low','medium','high','urgent')),
  department_id uuid references public.departments(id) on delete set null,
  assignee_id uuid references public.employees(id) on delete set null,
  source text default 'manual',
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- ticket_notes
-- -----------------------------------------------------------------------------
create table if not exists public.ticket_notes (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_id uuid not null references public.employees(id) on delete cascade,
  content text not null,
  is_private boolean default true,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- bills_of_materials
-- -----------------------------------------------------------------------------
create table if not exists public.bills_of_materials (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null,
  version text default '1.0',
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- bom_components
-- -----------------------------------------------------------------------------
create table if not exists public.bom_components (
  id uuid primary key default gen_random_uuid(),
  bom_id uuid not null references public.bills_of_materials(id) on delete cascade,
  component_product_id uuid not null references public.products(id) on delete cascade,
  quantity numeric not null default 1,
  unit text default 'units',
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- production_orders
-- -----------------------------------------------------------------------------
create table if not exists public.production_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_number text not null,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity_to_produce numeric not null default 0,
  status text default 'scheduled' check (status in ('scheduled','in_progress','completed','cancelled','on_hold')),
  scheduled_start date,
  scheduled_end date,
  work_centre text,
  notes text,
  created_by uuid references public.employees(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- work_centres
-- -----------------------------------------------------------------------------
create table if not exists public.work_centres (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  description text,
  capacity_per_day numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- suppliers
-- -----------------------------------------------------------------------------
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  contact_person text,
  email text,
  phone text,
  address text,
  tax_number text,
  payment_terms text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- purchase_orders
-- -----------------------------------------------------------------------------
create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  po_number text not null,
  status text default 'pending' check (status in ('pending','approved','sent','received','cancelled')),
  total numeric default 0,
  expected_date date,
  notes text,
  created_by uuid references public.employees(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- purchase_order_items
-- -----------------------------------------------------------------------------
create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  description text not null,
  quantity numeric not null default 1,
  unit_price numeric not null default 0,
  line_total numeric not null default 0,
  created_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
;

-- -----------------------------------------------------------------------------
-- integrations
-- -----------------------------------------------------------------------------
create table if not exists public.integrations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  provider text not null,
  configuration jsonb default '{}'::jsonb,
  status text default 'unconfigured' check (status in ('unconfigured','connected','error')),
  last_tested_at timestamptz,
  last_test_result text,
  error_message text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- workflow_rules
-- -----------------------------------------------------------------------------
create table if not exists public.workflow_rules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  trigger text not null,
  conditions jsonb default '{}'::jsonb,
  actions jsonb default '{}'::jsonb,
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- workflow_executions
-- -----------------------------------------------------------------------------
create table if not exists public.workflow_executions (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid references public.workflow_rules(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  status text default 'success' check (status in ('success','failed')),
  input_data jsonb default '{}'::jsonb,
  output_data jsonb default '{}'::jsonb,
  error_message text,
  executed_at timestamptz default now()
);

-- =============================================================================
-- Indexes for performance and RLS support
-- =============================================================================

create index if not exists idx_employees_company on public.employees(company_id);
create index if not exists idx_employees_user on public.employees(user_id);
create index if not exists idx_employees_number on public.employees(employee_number);
create index if not exists idx_employees_verified on public.employees(is_verified);
create index if not exists idx_audit_logs_company on public.audit_logs(company_id);
create index if not exists idx_audit_logs_created on public.audit_logs(created_at);
create index if not exists idx_customers_company on public.customers(company_id);
create index if not exists idx_leads_company on public.leads(company_id);
create index if not exists idx_opportunities_company on public.opportunities(company_id);
create index if not exists idx_products_company on public.products(company_id);
create index if not exists idx_quotes_company on public.quotes(company_id);
create index if not exists idx_invoices_company on public.invoices(company_id);
create index if not exists idx_journal_entries_company on public.journal_entries(company_id);
create index if not exists idx_stock_levels_company on public.stock_levels(company_id);
create index if not exists idx_stock_movements_company on public.stock_movements(company_id);
create index if not exists idx_payroll_runs_company on public.payroll_runs(company_id);
create index if not exists idx_payslips_employee on public.payslips(employee_id);
create index if not exists idx_whatsapp_conversations_company on public.whatsapp_conversations(company_id);
create index if not exists idx_whatsapp_messages_conversation on public.whatsapp_messages(conversation_id);
create index if not exists idx_internal_messages_company on public.internal_messages(company_id);
create index if not exists idx_projects_company on public.projects(company_id);
create index if not exists idx_support_tickets_company on public.support_tickets(company_id);
create index if not exists idx_documents_company on public.documents(company_id);
create index if not exists idx_employee_activity_company on public.employee_activity(company_id);
create index if not exists idx_verification_badges_employee on public.verification_badges(employee_id);

-- =============================================================================
-- Row Level Security (RLS)
-- =============================================================================

-- Helper: current company context via a custom claim or header. Supabase RLS
-- cannot read HTTP headers directly, so we set the company context through a
-- session variable that the backend sets on each request via a temporary
-- function. Here we use a simpler approach: policies check company_id against
-- the employee's company membership.

alter table public.companies enable row level security;
alter table public.branches enable row level security;
alter table public.departments enable row level security;
alter table public.employees enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.employee_roles enable row level security;
alter table public.employee_role_permissions enable row level security;
alter table public.verification_badges enable row level security;
alter table public.audit_logs enable row level security;
alter table public.customers enable row level security;
alter table public.leads enable row level security;
alter table public.opportunities enable row level security;
alter table public.products enable row level security;
alter table public.quotes enable row level security;
alter table public.quote_items enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.invoice_payments enable row level security;
alter table public.chart_of_accounts enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_entry_lines enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.company_subscriptions enable row level security;
alter table public.warehouses enable row level security;
alter table public.stock_levels enable row level security;
alter table public.stock_movements enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payslips enable row level security;
alter table public.payroll_components enable row level security;
alter table public.job_postings enable row level security;
alter table public.job_applications enable row level security;
alter table public.onboarding_checklists enable row level security;
alter table public.employee_documents enable row level security;
alter table public.leave_applications enable row level security;
alter table public.disciplinary_records enable row level security;
alter table public.whatsapp_conversations enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.internal_messages enable row level security;
alter table public.department_conversations enable row level security;
alter table public.announcements enable row level security;
alter table public.announcement_acknowledgments enable row level security;
alter table public.documents enable row level security;
alter table public.document_categories enable row level security;
alter table public.document_versions enable row level security;
alter table public.performance_targets enable row level security;
alter table public.employee_activity enable row level security;
alter table public.projects enable row level security;
alter table public.project_tasks enable row level security;
alter table public.project_milestones enable row level security;
alter table public.support_tickets enable row level security;
alter table public.ticket_notes enable row level security;
alter table public.bills_of_materials enable row level security;
alter table public.bom_components enable row level security;
alter table public.production_orders enable row level security;
alter table public.work_centres enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.suppliers enable row level security;
alter table public.integrations enable row level security;
alter table public.workflow_rules enable row level security;
alter table public.workflow_executions enable row level security;

-- -----------------------------------------------------------------------------
-- Platform owner (super admin) bypass: full access to everything
-- -----------------------------------------------------------------------------

create policy platform_owner_all on public.companies
  for all using (
    exists (
      select 1 from public.employees e
      where e.user_id = auth.uid() and e.is_platform_owner = true and e.status = 'active'
    )
  );

-- Repeat the platform_owner bypass for all tenant tables
do $$
declare tbl text;
begin
  for tbl in select tablename from pg_tables where schemaname='public' loop
    execute format($f$
      create policy platform_owner_all_%I on public.%I
        for all using (
          exists (
            select 1 from public.employees e
            where e.user_id = auth.uid() and e.is_platform_owner = true and e.status = 'active'
          )
        );
    $f$, tbl, tbl);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Employee scoped access: users can see records of their own company
-- -----------------------------------------------------------------------------

do $$
declare tbl text;
begin
  for tbl in select tablename from pg_tables where schemaname='public' loop
    -- skip tables already handled or without company_id
    if tbl in ('companies','permissions','subscription_plans','integrations') then continue; end if;
    -- only create company-scoped policy if table has company_id column
    if exists (select 1 from information_schema.columns where table_name = tbl and column_name = 'company_id') then
      execute format($f$
        create policy employee_company_access_%I on public.%I
          for all using (
            company_id in (
              select e.company_id from public.employees e where e.user_id = auth.uid()
            )
          );
      $f$, tbl, tbl);
    end if;
  end loop;
end $$;

-- Companies: employees can see their own company
create policy employee_company_access_companies on public.companies
  for select using (
    id in (select e.company_id from public.employees e where e.user_id = auth.uid())
  );

-- Permissions: readable by all authenticated
create policy permissions_read_all on public.permissions
  for select using (true);

-- Subscription plans: readable by all authenticated
create policy subscription_plans_read_all on public.subscription_plans
  for select using (true);

-- Integrations: readable by all authenticated (secrets filtered in API)
create policy integrations_read_all on public.integrations
  for select using (true);

-- Verification badges public read (for verification portal) - non-sensitive only handled in API
create policy verification_badges_read_all on public.verification_badges
  for select using (true);

-- =============================================================================
-- Seed: system permissions
-- =============================================================================

insert into public.permissions (codename, resource, action, description) values
  ('companies.read','companies','read','View companies'),
  ('companies.create','companies','create','Create companies'),
  ('companies.update','companies','update','Update companies'),
  ('companies.delete','companies','delete','Delete companies'),
  ('employees.read','employees','read','View employees'),
  ('employees.create','employees','create','Create employees'),
  ('employees.update','employees','update','Update employees'),
  ('employees.delete','employees','delete','Delete employees'),
  ('roles.read','roles','read','View roles'),
  ('roles.create','roles','create','Create roles'),
  ('roles.update','roles','update','Update roles'),
  ('roles.delete','roles','delete','Delete roles'),
  ('permissions.read','permissions','read','View permissions'),
  ('badges.grant','verification_badges','grant','Grant verification badges'),
  ('badges.revoke','verification_badges','revoke','Revoke verification badges'),
  ('customers.read','customers','read','View customers'),
  ('customers.create','customers','create','Create customers'),
  ('customers.update','customers','update','Update customers'),
  ('customers.delete','customers','delete','Delete customers'),
  ('leads.read','leads','read','View leads'),
  ('leads.create','leads','create','Create leads'),
  ('leads.update','leads','update','Update leads'),
  ('leads.delete','leads','delete','Delete leads'),
  ('opportunities.read','opportunities','read','View opportunities'),
  ('opportunities.create','opportunities','create','Create opportunities'),
  ('opportunities.update','opportunities','update','Update opportunities'),
  ('opportunities.delete','opportunities','delete','Delete opportunities'),
  ('products.read','products','read','View products'),
  ('products.create','products','create','Create products'),
  ('products.update','products','update','Update products'),
  ('products.delete','products','delete','Delete products'),
  ('quotes.read','quotes','read','View quotes'),
  ('quotes.create','quotes','create','Create quotes'),
  ('quotes.update','quotes','update','Update quotes'),
  ('quotes.delete','quotes','delete','Delete quotes'),
  ('quotes.send','quotes','send','Send quotes'),
  ('invoices.read','invoices','read','View invoices'),
  ('invoices.create','invoices','create','Create invoices'),
  ('invoices.update','invoices','update','Update invoices'),
  ('invoices.void','invoices','void','Void invoices'),
  ('financial.accounts.create','financial','accounts.create','Create chart of accounts'),
  ('financial.journals.create','financial','journals.create','Post journal entries'),
  ('payroll.runs.create','payroll','runs.create','Create payroll runs'),
  ('payroll.runs.update','payroll','runs.update','Update payroll runs'),
  ('payroll.runs.approve','payroll','runs.approve','Approve payroll runs'),
  ('hr.onboarding.manage','hr','onboarding.manage','Manage onboarding'),
  ('hr.leave.manage','hr','leave.manage','Manage leave'),
  ('recruitment.jobs.manage','recruitment','jobs.manage','Manage job postings'),
  ('recruitment.applications.manage','recruitment','applications.manage','Manage applications'),
  ('procurement.suppliers.manage','procurement','suppliers.manage','Manage suppliers'),
  ('procurement.pos.create','procurement','pos.create','Create purchase orders'),
  ('inventory.warehouses.manage','inventory','warehouses.manage','Manage warehouses'),
  ('inventory.movements.create','inventory','movements.create','Record stock movements'),
  ('manufacturing.boms.manage','manufacturing','boms.manage','Manage BOMs'),
  ('manufacturing.production.manage','manufacturing','production.manage','Manage production orders'),
  ('projects.create','projects','create','Create projects'),
  ('tickets.create','tickets','create','Create tickets'),
  ('tickets.update','tickets','update','Update tickets'),
  ('communication.messages.send','communication','messages.send','Send messages'),
  ('communication.announcements.publish','communication','announcements.publish','Publish announcements'),
  ('documents.upload','documents','upload','Upload documents'),
  ('performance.targets.manage','performance','targets.manage','Manage performance targets'),
  ('workflow.rules.manage','workflow','rules.manage','Manage workflow rules'),
  ('integrations.configure','integrations','configure','Configure integrations'),
  ('audit.logs.read','audit_logs','read','View audit logs'),
  ('subscriptions.manage','subscriptions','manage','Manage subscriptions')
on conflict (codename) do nothing;

-- =============================================================================
-- Default roles for the default company
-- =============================================================================

-- Note: Roles are created per company via the API. The Platform Owner role is
-- granted during the admin seed script.

-- =============================================================================
-- RLS bypass for service role (backend admin client)
-- =============================================================================

-- The service role key bypasses RLS entirely. No policy needed.
