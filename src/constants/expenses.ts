export const EXPENSE_TYPES = [
  'Material Purchases',
  'Labour Expenses',
  'Transportation Expenses',
  'Fuel Expenses',
  'Machinery & Equipment',
  'Subcontractor Expenses',
  'Site Expenses',
  'Maintenance & Repairs',
  'Electrical Materials',
  'Plumbing Materials',
  'Safety Equipment',
  'Tools & Equipment Purchases',
  'Professional Fees',
  'Office & Administrative Expenses',
  'Petty Cash Expenses',
  'Staff Salaries & Benefits',
  'Store & Inventory',
  'Legal & Government Fees',
  'Insurance Expenses',
  'Other Project Expenses',
] as const;

export type ExpenseType = (typeof EXPENSE_TYPES)[number];

export const OPERATING_EXPENSE_TYPES = [
  'Office & Administrative Expenses',
  'Staff Salaries & Benefits',
  'Professional Fees',
  'Petty Cash Expenses',
  'Legal & Government Fees',
  'Insurance Expenses',
] as const;

export const DIRECT_EXPENSE_TYPES = [
  'Material Purchases',
  'Labour Expenses',
  'Transportation Expenses',
  'Fuel Expenses',
  'Machinery & Equipment',
  'Subcontractor Expenses',
  'Site Expenses',
  'Maintenance & Repairs',
  'Electrical Materials',
  'Plumbing Materials',
  'Safety Equipment',
  'Tools & Equipment Purchases',
  'Store & Inventory',
  'Other Project Expenses',
] as const;

export const PURCHASE_OVERLAP_EXPENSE_TYPES = [
  'Material Purchases',
  'Tools & Equipment Purchases',
] as const;

export function classifyExpenseType(expenseType?: string | null): 'direct' | 'operating' {
  const clean = String(expenseType ?? '').trim().toLowerCase();
  if ((OPERATING_EXPENSE_TYPES as readonly string[]).some((t) => t.toLowerCase() === clean)) {
    return 'operating';
  }
  return 'direct';
}

