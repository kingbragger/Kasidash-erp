export interface Employee {
  id: string;
  user_id: string;
  company_id: string;
  employee_number: string;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  position?: string;
  department_id?: string;
  status: string;
  role: string;
  is_verified: boolean;
  verification_status: string;
  verification_date?: string;
  verified_by?: string;
  is_platform_owner: boolean;
  must_change_password: boolean;
  mfa_enabled: boolean;
  created_at: string;
  updated_at: string;
  department?: { id: string; name: string };
  roles?: Array<{ role: { id: string; name: string; level: number } }>;
  badges?: Array<{ status: string; verified_at: string; badge_type: string }>;
  fullName?: string;
}

export interface Company {
  id: string;
  name: string;
  trading_name?: string;
  registration_number?: string;
  tax_number?: string;
  industry?: string;
  country: string;
  currency: string;
  timezone: string;
  status: string;
  plan: string;
  subscription_status: string;
  logo_url?: string;
  settings?: any;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: string;
  company_id: string;
  company_name?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  country?: string;
  tax_number?: string;
  customer_type: string;
  status: string;
  tags: string[];
  lead_source?: string;
  assigned_to?: string;
  created_at: string;
  updated_at: string;
}

export interface Lead {
  id: string;
  company_id: string;
  first_name: string;
  last_name: string;
  email?: string;
  phone?: string;
  company_name?: string;
  status: string;
  source?: string;
  score: number;
  value?: number;
  assigned_to?: string;
  notes?: string;
  customer_id?: string;
  created_at: string;
  updated_at: string;
}

export interface Opportunity {
  id: string;
  company_id: string;
  customer_id: string;
  title: string;
  description?: string;
  value: number;
  currency: string;
  stage: string;
  probability: number;
  expected_close_date?: string;
  assigned_to?: string;
  source?: string;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  company_id: string;
  name: string;
  description?: string;
  type: string;
  category?: string;
  sku?: string;
  barcode?: string;
  standard_price: number;
  promotional_price?: number;
  cost_price?: number;
  tax_rate: number;
  tax_inclusive: boolean;
  stock_quantity: number;
  reorder_level: number;
  track_inventory: boolean;
  commission_rate: number;
  commission_fixed: number;
  is_active: boolean;
  image_url?: string;
  warehouse_id?: string;
  created_at: string;
  updated_at: string;
}

export interface Quote {
  id: string;
  company_id: string;
  customer_id: string;
  opportunity_id?: string;
  quote_number: string;
  title?: string;
  status: string;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  total: number;
  valid_until?: string;
  payment_terms: string;
  notes?: string;
  created_by?: string;
  sent_at?: string;
  responded_at?: string;
  created_at: string;
  updated_at: string;
  customer?: Customer;
  employee?: Employee;
  items?: Array<any>;
}

export interface Invoice {
  id: string;
  company_id: string;
  customer_id: string;
  quote_id?: string;
  invoice_number: string;
  status: string;
  subtotal: number;
  tax_total: number;
  total: number;
  amount_paid: number;
  balance_due: number;
  payment_terms: string;
  due_date?: string;
  notes?: string;
  created_by?: string;
  created_at: string;
  updated_at: string;
  customer?: Customer;
  items?: Array<any>;
  payments?: Array<any>;
}

export interface Permission {
  id: string;
  codename: string;
  resource: string;
  action: string;
  description?: string;
}

export interface Role {
  id: string;
  company_id: string;
  name: string;
  description?: string;
  level: number;
  is_system: boolean;
  created_at: string;
  updated_at: string;
}

export interface Badge {
  id: string;
  employee_id: string;
  company_id: string;
  badge_type: string;
  status: string;
  verified_at: string;
  verified_by?: string;
  expires_at?: string;
  created_at: string;
  updated_at: string;
}

export interface AuditLog {
  id: string;
  employee_id?: string;
  company_id?: string;
  action: string;
  resource: string;
  resource_id?: string;
  details: any;
  ip_address?: string;
  user_agent?: string;
  created_at: string;
  employee?: Employee;
}

export interface AuthState {
  user: any;
  employee: Employee | null;
  company: Company | null;
  companyId: string | null;
  isPlatformOwner: boolean;
  mustChangePassword: boolean;
  permissions: string[];
  isAuthenticated: boolean;
  isLoading: boolean;
}
