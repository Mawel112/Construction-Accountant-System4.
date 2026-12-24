import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express, { type Response } from 'express';
import bcrypt from 'bcryptjs';
import { DB_FILE_PATH, db, DEFAULT_ACCOUNTANT_PERMISSIONS, DEFAULT_ADMIN_PERMISSIONS, type UserPermissions } from './db.ts';
import {
  authenticate,
  isProjectAllowed,
  parsePermissions,
  recordAuditLog,
  requireAdmin,
  requirePermission,
  signToken,
  type AuthenticatedRequest,
} from './auth.ts';

export const apiRouter = express.Router();

const VALID_EXPENSE_TYPES = [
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
];

function normalizeExpenseType(raw: unknown): string {
  const clean = String(raw ?? '').trim();
  if (!clean) return 'Other Project Expenses';
  const exact = VALID_EXPENSE_TYPES.find((t) => t.toLowerCase() === clean.toLowerCase());
  return exact ?? clean;
}

type TransactionCurrency = 'USD' | 'SH.';

function normalizeCurrency(raw: unknown): TransactionCurrency {
  const clean = String(raw ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (clean === 'SH' || clean === 'SH.' || clean === 'SLSH' || clean === 'SOS' || clean === 'SHILLING' || clean === 'SOMALILANDSHILLING') {
    return 'SH.';
  }
  return 'USD';
}

function getExchangeRate(): number {
  const row = db.prepare('SELECT exchange_rate FROM company_settings WHERE id = 1').get() as
    | { exchange_rate?: number }
    | undefined;
  const rate = Number(row?.exchange_rate);
  return Number.isFinite(rate) && rate > 0 ? rate : 8500;
}

function convertEntryToUsd(enteredAmount: number, currency: TransactionCurrency, exchangeRate: number): number {
  if (currency === 'SH.') {
    const converted = Number((enteredAmount / exchangeRate).toFixed(2));
    if (enteredAmount > 0 && converted <= 0) {
      return Number(Math.max(0.0001, enteredAmount / exchangeRate).toFixed(4));
    }
    return converted;
  }
  return Number(enteredAmount.toFixed(2));
}

function decorateExpenseRow<T extends { currency?: string; original_amount?: number | null; amount: number }>(row: T) {
  const currency = normalizeCurrency(row.currency);
  const originalAmount = row.original_amount !== null && row.original_amount !== undefined ? Number(row.original_amount) : Number(row.amount);
  const usdAmount = Number(row.amount || 0);
  return {
    ...row,
    currency,
    original_amount: originalAmount,
    sh_amount: currency === 'SH.' ? originalAmount : null,
    usd_amount: usdAmount,
  };
}

const APPROVED_CONTRACT_STATUSES = new Set(['Active', 'On Hold', 'Completed']);

const OPERATING_EXPENSE_SET = new Set([
  'office & administrative expenses',
  'staff salaries & benefits',
  'professional fees',
  'petty cash expenses',
  'legal & government fees',
  'insurance expenses',
]);

const PURCHASE_OVERLAP_EXPENSE_SET = new Set([
  'material purchases',
  'tools & equipment purchases',
]);

function isOperatingExpenseType(expenseType: unknown): boolean {
  return OPERATING_EXPENSE_SET.has(String(expenseType ?? '').trim().toLowerCase());
}

function isPurchaseOverlapExpenseType(expenseType: unknown): boolean {
  return PURCHASE_OVERLAP_EXPENSE_SET.has(String(expenseType ?? '').trim().toLowerCase());
}

function normalizeRefNumber(ref: unknown): string {
  return String(ref ?? '').trim().toUpperCase();
}

function roundMoney(value: number): number {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function decorateRevenueRow<T extends { currency?: string; original_amount?: number | null; amount: number }>(row: T) {
  const currency = normalizeCurrency(row.currency);
  const originalAmount = row.original_amount !== null && row.original_amount !== undefined ? Number(row.original_amount) : Number(row.amount);
  const usdAmount = Number(row.amount || 0);
  return {
    ...row,
    currency,
    original_amount: originalAmount,
    sh_amount: currency === 'SH.' ? originalAmount : null,
    usd_amount: usdAmount,
  };
}

function decoratePurchaseRow<
  T extends {
    currency?: string;
    original_unit_price?: number | null;
    original_total_amount?: number | null;
    unit_price: number;
    total_amount: number;
    consumed_amount?: number | null;
  }
>(row: T) {
  const currency = normalizeCurrency(row.currency);
  const originalUnitPrice = row.original_unit_price !== null && row.original_unit_price !== undefined ? Number(row.original_unit_price) : Number(row.unit_price);
  const originalTotalAmount = row.original_total_amount !== null && row.original_total_amount !== undefined ? Number(row.original_total_amount) : Number(row.total_amount);
  const usdAmount = Number(row.total_amount || 0);
  const rawConsumed = row.consumed_amount;
  const effectiveConsumedUsd =
    rawConsumed !== null && rawConsumed !== undefined
      ? roundMoney(Math.max(0, Math.min(usdAmount, Number(rawConsumed))))
      : usdAmount;
  return {
    ...row,
    currency,
    original_unit_price: originalUnitPrice,
    original_total_amount: originalTotalAmount,
    sh_amount: currency === 'SH.' ? originalTotalAmount : null,
    usd_amount: usdAmount,
    consumed_amount: rawConsumed !== null && rawConsumed !== undefined ? Number(rawConsumed) : null,
    effective_consumed_amount: effectiveConsumedUsd,
  };
}

interface ProjectRow {
  id: number;
  project_code: string;
  project_name: string;
  client_name: string;
  location: string;
  start_date: string;
  expected_completion_date: string;
  contract_amount: number;
  recorded_revenue: number | null;
  project_budget: number;
  description: string;
  status: string;
  created_at: string;
  updated_at: string;
}

interface DateFilter {
  from?: string;
  to?: string;
}

function syncProjectRecordedRevenueFromEntries(projectId: number): void {
  const stats = db
    .prepare(
      `SELECT COUNT(*) as total_count,
              COALESCE(SUM(CASE WHEN status = 'Recognized' THEN amount ELSE 0 END), 0) as recognized_total
       FROM project_revenues WHERE project_id = ?`
    )
    .get(projectId) as { total_count: number; recognized_total: number };

  if (stats.total_count > 0) {
    db.prepare("UPDATE projects SET recorded_revenue = ?, updated_at = datetime('now') WHERE id = ?").run(
      roundMoney(stats.recognized_total),
      projectId
    );
  }
}

function buildProjectFinancials(project: ProjectRow, dateFilter?: DateFilter) {
  const from = dateFilter?.from?.trim() || undefined;
  const to = dateFilter?.to?.trim() || undefined;
  const isApprovedContract = APPROVED_CONTRACT_STATUSES.has(project.status);

  // Collect all purchase invoice references on this project to prevent double-counting
  const allPurchaseInvoiceRows = db
    .prepare("SELECT invoice_number FROM purchases WHERE project_id = ? AND trim(COALESCE(invoice_number, '')) != ''")
    .all(project.id) as Array<{ invoice_number: string }>;
  const purchaseInvoices = new Set(allPurchaseInvoiceRows.map((r) => normalizeRefNumber(r.invoice_number)).filter(Boolean));

  // Purchases (filtered by date if supplied)
  const purConditions = ['project_id = ?'];
  const purParams: unknown[] = [project.id];
  if (from) {
    purConditions.push('purchase_date >= ?');
    purParams.push(from);
  }
  if (to) {
    purConditions.push('purchase_date <= ?');
    purParams.push(to);
  }
  const purchaseRows = db
    .prepare(`SELECT total_amount, consumed_amount FROM purchases WHERE ${purConditions.join(' AND ')}`)
    .all(...purParams) as Array<{ total_amount: number; consumed_amount: number | null }>;

  let totalPurchases = 0;
  let materialsConsumed = 0;
  for (const pu of purchaseRows) {
    const tot = Number(pu.total_amount || 0);
    totalPurchases += tot;
    const consumed =
      pu.consumed_amount !== null && pu.consumed_amount !== undefined
        ? Math.max(0, Math.min(tot, Number(pu.consumed_amount)))
        : tot;
    materialsConsumed += consumed;
  }
  totalPurchases = roundMoney(totalPurchases);
  materialsConsumed = roundMoney(materialsConsumed);

  // Expenses (filtered by date if supplied), split Direct vs Operating + deduplicated against purchases
  const expConditions = ['project_id = ?'];
  const expParams: unknown[] = [project.id];
  if (from) {
    expConditions.push('expense_date >= ?');
    expParams.push(from);
  }
  if (to) {
    expConditions.push('expense_date <= ?');
    expParams.push(to);
  }
  const expenseRows = db
    .prepare(`SELECT expense_type, amount, reference_number FROM expenses WHERE ${expConditions.join(' AND ')}`)
    .all(...expParams) as Array<{ expense_type: string; amount: number; reference_number: string }>;

  let directExpenses = 0;
  let operatingExpenses = 0;
  let effectiveExpenseCount = 0;
  let deduplicatedExpenseCount = 0;
  let deduplicatedExpenseAmount = 0;

  for (const exp of expenseRows) {
    const amt = Number(exp.amount || 0);
    const normRef = normalizeRefNumber(exp.reference_number);
    if (isPurchaseOverlapExpenseType(exp.expense_type) && normRef && purchaseInvoices.has(normRef)) {
      deduplicatedExpenseCount += 1;
      deduplicatedExpenseAmount += amt;
      continue;
    }
    effectiveExpenseCount += 1;
    if (isOperatingExpenseType(exp.expense_type)) {
      operatingExpenses += amt;
    } else {
      directExpenses += amt;
    }
  }

  directExpenses = roundMoney(directExpenses);
  operatingExpenses = roundMoney(operatingExpenses);
  deduplicatedExpenseAmount = roundMoney(deduplicatedExpenseAmount);
  const totalExpenses = roundMoney(directExpenses + operatingExpenses);

  // Recognized Revenue: strictly from approved contracts & recognized revenue transactions (never contract quotes)
  const totalRevenueEntriesCount = (
    db.prepare('SELECT COUNT(*) as c FROM project_revenues WHERE project_id = ?').get(project.id) as { c: number }
  ).c;

  let recognizedRevenue = 0;
  let pendingRevenue = 0;
  let revenueEntryCount = 0;

  if (totalRevenueEntriesCount > 0) {
    const revConditions = ['project_id = ?'];
    const revParams: unknown[] = [project.id];
    if (from) {
      revConditions.push('revenue_date >= ?');
      revParams.push(from);
    }
    if (to) {
      revConditions.push('revenue_date <= ?');
      revParams.push(to);
    }
    const revRows = db
      .prepare(`SELECT amount, status FROM project_revenues WHERE ${revConditions.join(' AND ')}`)
      .all(...revParams) as Array<{ amount: number; status: string }>;

    for (const r of revRows) {
      const amt = Number(r.amount || 0);
      if (isApprovedContract && r.status === 'Recognized') {
        recognizedRevenue += amt;
        revenueEntryCount += 1;
      } else {
        pendingRevenue += amt;
      }
    }
  } else if (isApprovedContract && project.recorded_revenue !== null && project.recorded_revenue !== undefined && Number(project.recorded_revenue) > 0) {
    const withinFrom = !from || project.start_date >= from;
    const withinTo = !to || project.start_date <= to;
    if (withinFrom && withinTo) {
      recognizedRevenue = Number(project.recorded_revenue);
      revenueEntryCount = 1;
    }
  }

  recognizedRevenue = roundMoney(recognizedRevenue);
  pendingRevenue = roundMoney(pendingRevenue);

  const directProjectCosts = roundMoney(directExpenses + materialsConsumed);
  const actualProjectCosts = roundMoney(directProjectCosts + operatingExpenses);
  const totalProjectCost = roundMoney(totalExpenses + totalPurchases);
  const projectBudget = roundMoney(Number(project.project_budget || 0));
  const contractAmount = roundMoney(Number(project.contract_amount || 0));
  const remainingBudget = roundMoney(projectBudget - totalProjectCost);

  const hasFinancialData =
    contractAmount > 0 || projectBudget > 0 || recognizedRevenue > 0 || effectiveExpenseCount > 0 || purchaseRows.length > 0;

  const grossProfit = hasFinancialData ? roundMoney(contractAmount - directProjectCosts) : 0;
  const netProfit = hasFinancialData ? roundMoney(contractAmount - totalProjectCost) : 0;

  const documentCount = (
    db.prepare('SELECT COUNT(*) as c FROM project_documents WHERE project_id = ?').get(project.id) as { c: number }
  ).c;

  return {
    ...project,
    is_approved_contract: isApprovedContract,
    recognized_revenue: recognizedRevenue,
    pending_revenue: pendingRevenue,
    revenue_entry_count: revenueEntryCount,
    total_expenses: totalExpenses,
    direct_expenses: directExpenses,
    operating_expenses: operatingExpenses,
    expense_count: effectiveExpenseCount,
    total_purchases: totalPurchases,
    materials_consumed: materialsConsumed,
    purchase_count: purchaseRows.length,
    document_count: documentCount,
    direct_project_costs: directProjectCosts,
    actual_project_costs: actualProjectCosts,
    total_project_cost: totalProjectCost,
    remaining_budget: remainingBudget,
    gross_profit: grossProfit,
    net_profit: netProfit,
    has_financial_data: hasFinancialData,
    deduplicated_expense_count: deduplicatedExpenseCount,
    deduplicated_expense_amount: deduplicatedExpenseAmount,
    is_profit_calculable: hasFinancialData,
    profit_loss: netProfit,
  };
}

function getAllowedProjectsClause(req: AuthenticatedRequest, column = 'id'): { clause: string; params: unknown[] } {
  const user = req.user!;
  if (user.role === 'admin' || user.permissions.allowedProjectIds === 'all') {
    return { clause: '1=1', params: [] };
  }
  const ids = user.permissions.allowedProjectIds;
  if (!ids || ids.length === 0) {
    return { clause: '1=0', params: [] };
  }
  return {
    clause: `${column} IN (${ids.map(() => '?').join(',')})`,
    params: ids,
  };
}

function normalizeDateInput(raw: unknown): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel serial date fallback
    const utcDays = Math.floor(raw - 25569);
    const date = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString().slice(0, 10);
    }
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3];
    const numM = Number(month);
    const numD = Number(day);
    if (numM >= 1 && numM <= 12 && numD >= 1 && numD <= 31) {
      return `${year}-${month}-${day}`;
    }
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function computeImportHash(date: string, projectCode: string, amount: number, description: string, ref: string): string {
  const normalized = [
    date.trim(),
    projectCode.trim().toUpperCase(),
    amount.toFixed(2),
    description.trim().toLowerCase().replace(/\s+/g, ' '),
    ref.trim().toLowerCase(),
  ].join('|');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

// Health check
apiRouter.get('/health', (_req, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Authentication
apiRouter.get('/settings/public', (_req, res: Response) => {
  const company = db
    .prepare('SELECT id, company_name, logo_url, description FROM company_settings WHERE id = 1')
    .get();
  res.json(company || null);
});

apiRouter.post('/auth/login', (req, res: Response) => {
  const { identifier, password } = req.body as { identifier?: string; password?: string };
  if (!identifier || !password) {
    res.status(400).json({ error: 'Email or username and password are required.' });
    return;
  }

  const cleanId = identifier.trim().toLowerCase();
  const row = db
    .prepare('SELECT * FROM users WHERE lower(email) = ? OR lower(username) = ?')
    .get(cleanId, cleanId) as
    | {
        id: number;
        full_name: string;
        username: string;
        email: string;
        password_hash: string;
        role: 'admin' | 'accountant';
        permissions_json: string;
        is_active: number;
      }
    | undefined;

  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid credentials. Check your email/username and password.' });
    return;
  }

  if (!row.is_active) {
    res.status(403).json({ error: 'This user account has been deactivated. Contact an administrator.' });
    return;
  }

  const token = signToken(row.id);
  const company = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();

  res.json({
    token,
    user: {
      id: row.id,
      full_name: row.full_name,
      username: row.username,
      email: row.email,
      role: row.role,
      permissions: parsePermissions(row.permissions_json, row.role),
      is_active: Boolean(row.is_active),
    },
    company,
  });
});

apiRouter.get('/auth/me', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const company = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
  res.json({ user: req.user, company });
});

// Dashboard
apiRouter.get('/dashboard', authenticate, requirePermission('dashboard'), (req: AuthenticatedRequest, res: Response) => {
  const from = req.query.from ? normalizeDateInput(String(req.query.from)) ?? undefined : undefined;
  const to = req.query.to ? normalizeDateInput(String(req.query.to)) ?? undefined : undefined;
  const projectIdFilterRaw = req.query.projectId ? String(req.query.projectId).trim() : 'all';

  const { clause, params } = getAllowedProjectsClause(req, 'id');
  let projects = db
    .prepare(`SELECT * FROM projects WHERE ${clause} ORDER BY start_date DESC, id DESC`)
    .all(...params) as ProjectRow[];

  if (projectIdFilterRaw && projectIdFilterRaw !== 'all') {
    const pid = Number(projectIdFilterRaw);
    if (!Number.isFinite(pid)) {
      res.status(400).json({ error: 'Invalid project filter.' });
      return;
    }
    if (!isProjectAllowed(req.user!, pid)) {
      res.status(403).json({ error: 'Access denied for selected project.' });
      return;
    }
    projects = projects.filter((p) => p.id === pid);
  }

  const enriched = projects.map((p) => buildProjectFinancials(p, { from, to }));

  const totalProjects = enriched.length;
  const totalExpenses = roundMoney(enriched.reduce((sum, p) => sum + p.total_expenses, 0));
  const totalPurchases = roundMoney(enriched.reduce((sum, p) => sum + p.total_purchases, 0));
  const materialsConsumed = roundMoney(enriched.reduce((sum, p) => sum + p.materials_consumed, 0));
  const directExpenses = roundMoney(enriched.reduce((sum, p) => sum + p.direct_expenses, 0));
  const operatingExpenses = roundMoney(enriched.reduce((sum, p) => sum + p.operating_expenses, 0));
  const directProjectCosts = roundMoney(enriched.reduce((sum, p) => sum + p.direct_project_costs, 0));
  const actualProjectCosts = roundMoney(enriched.reduce((sum, p) => sum + p.actual_project_costs, 0));
  const totalProjectCost = roundMoney(totalExpenses + totalPurchases);
  const recognizedRevenue = roundMoney(enriched.reduce((sum, p) => sum + p.recognized_revenue, 0));
  const totalBudget = roundMoney(enriched.reduce((sum, p) => sum + Number(p.project_budget || 0), 0));
  const remainingBalance = roundMoney(totalBudget - totalProjectCost);
  const totalContractAmount = roundMoney(enriched.reduce((sum, p) => sum + Number(p.contract_amount || 0), 0));
  const totalQuotations = enriched.length;

  const hasFinancialData = totalContractAmount > 0 || totalBudget > 0 || enriched.some((p) => p.has_financial_data);
  const grossProfit = hasFinancialData ? roundMoney(totalContractAmount - directProjectCosts) : 0;
  const netProfit = hasFinancialData ? roundMoney(totalContractAmount - totalProjectCost) : 0;
  const deduplicatedCount = enriched.reduce((sum, p) => sum + (p.deduplicated_expense_count || 0), 0);
  const deduplicatedAmount = roundMoney(enriched.reduce((sum, p) => sum + (p.deduplicated_expense_amount || 0), 0));
  const unrecognizedContractValue = roundMoney(
    enriched.reduce((sum, p) => {
      if (!p.is_approved_contract) return sum + Number(p.contract_amount || 0);
      return sum + Math.max(0, Number(p.contract_amount || 0) - p.recognized_revenue);
    }, 0)
  );

  // Monthly financial trend (Recognized Revenue vs Direct Costs & Operating Expenses)
  const allowedIds = enriched.map((p) => p.id);
  let monthlyTrend: Array<{
    month: string;
    revenue: number;
    expenses: number;
    purchases: number;
    directCosts: number;
    operatingExpenses: number;
    total: number;
    netProfit: number;
  }> = [];
  let recentTransactions: Array<{
    id: string;
    date: string;
    type: 'Revenue' | 'Expense' | 'Purchase';
    project_code: string;
    project_name: string;
    description: string;
    amount: number;
  }> = [];

  if (allowedIds.length > 0) {
    const placeholders = allowedIds.map(() => '?').join(',');
    const monthMap = new Map<
      string,
      { revenue: number; expenses: number; purchases: number; directCosts: number; operatingExpenses: number }
    >();
    const ensureMonth = (m: string) => {
      let curr = monthMap.get(m);
      if (!curr) {
        curr = { revenue: 0, expenses: 0, purchases: 0, directCosts: 0, operatingExpenses: 0 };
        monthMap.set(m, curr);
      }
      return curr;
    };

    // Purchase invoice lookup per project for deduplicating expenses in monthly trend
    const allPurRefs = db
      .prepare(`SELECT project_id, invoice_number FROM purchases WHERE project_id IN (${placeholders}) AND trim(COALESCE(invoice_number, '')) != ''`)
      .all(...allowedIds) as Array<{ project_id: number; invoice_number: string }>;
    const purRefMap = new Map<number, Set<string>>();
    for (const r of allPurRefs) {
      let s = purRefMap.get(r.project_id);
      if (!s) {
        s = new Set<string>();
        purRefMap.set(r.project_id, s);
      }
      const norm = normalizeRefNumber(r.invoice_number);
      if (norm) s.add(norm);
    }

    const expCond = [`project_id IN (${placeholders})`];
    const expParams: unknown[] = [...allowedIds];
    if (from) {
      expCond.push('expense_date >= ?');
      expParams.push(from);
    }
    if (to) {
      expCond.push('expense_date <= ?');
      expParams.push(to);
    }
    const expRows = db
      .prepare(`SELECT project_id, substr(expense_date, 1, 7) as month, expense_type, reference_number, amount FROM expenses WHERE ${expCond.join(' AND ')}`)
      .all(...expParams) as Array<{ project_id: number; month: string; expense_type: string; reference_number: string; amount: number }>;

    for (const row of expRows) {
      const normRef = normalizeRefNumber(row.reference_number);
      if (isPurchaseOverlapExpenseType(row.expense_type) && normRef && purRefMap.get(row.project_id)?.has(normRef)) {
        continue;
      }
      const curr = ensureMonth(row.month);
      const amt = Number(row.amount || 0);
      curr.expenses += amt;
      if (isOperatingExpenseType(row.expense_type)) {
        curr.operatingExpenses += amt;
      } else {
        curr.directCosts += amt;
      }
    }

    const purCond = [`project_id IN (${placeholders})`];
    const purParams: unknown[] = [...allowedIds];
    if (from) {
      purCond.push('purchase_date >= ?');
      purParams.push(from);
    }
    if (to) {
      purCond.push('purchase_date <= ?');
      purParams.push(to);
    }
    const purRows = db
      .prepare(`SELECT substr(purchase_date, 1, 7) as month, total_amount, consumed_amount FROM purchases WHERE ${purCond.join(' AND ')}`)
      .all(...purParams) as Array<{ month: string; total_amount: number; consumed_amount: number | null }>;

    for (const row of purRows) {
      const curr = ensureMonth(row.month);
      const tot = Number(row.total_amount || 0);
      const consumed =
        row.consumed_amount !== null && row.consumed_amount !== undefined
          ? Math.max(0, Math.min(tot, Number(row.consumed_amount)))
          : tot;
      curr.purchases += tot;
      curr.directCosts += consumed;
    }

    // Recognized revenues monthly
    const revEntriesProjSet = new Set<number>(
      (
        db
          .prepare(`SELECT DISTINCT project_id FROM project_revenues WHERE project_id IN (${placeholders})`)
          .all(...allowedIds) as Array<{ project_id: number }>
      ).map((r) => r.project_id)
    );

    const revCond = [`pr.project_id IN (${placeholders})`, "pr.status = 'Recognized'"];
    const revParams: unknown[] = [...allowedIds];
    if (from) {
      revCond.push('pr.revenue_date >= ?');
      revParams.push(from);
    }
    if (to) {
      revCond.push('pr.revenue_date <= ?');
      revParams.push(to);
    }
    const revMonthlyRows = db
      .prepare(
        `SELECT substr(pr.revenue_date, 1, 7) as month, p.status as project_status, pr.amount
         FROM project_revenues pr
         JOIN projects p ON p.id = pr.project_id
         WHERE ${revCond.join(' AND ')}`
      )
      .all(...revParams) as Array<{ month: string; project_status: string; amount: number }>;

    for (const row of revMonthlyRows) {
      if (!APPROVED_CONTRACT_STATUSES.has(row.project_status)) continue;
      const curr = ensureMonth(row.month);
      curr.revenue += Number(row.amount || 0);
    }

    for (const p of enriched) {
      if (!revEntriesProjSet.has(p.id) && p.recognized_revenue > 0) {
        const m = (p.start_date || new Date().toISOString().slice(0, 10)).slice(0, 7);
        const curr = ensureMonth(m);
        curr.revenue += p.recognized_revenue;
      }
    }

    monthlyTrend = Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, vals]) => {
        const revenue = roundMoney(vals.revenue);
        const directCosts = roundMoney(vals.directCosts);
        const operating = roundMoney(vals.operatingExpenses);
        const total = roundMoney(directCosts + operating);
        return {
          month,
          revenue,
          expenses: roundMoney(vals.expenses),
          purchases: roundMoney(vals.purchases),
          directCosts,
          operatingExpenses: operating,
          total,
          netProfit: roundMoney(revenue - total),
        };
      });

    // Recent transactions (Revenues, Expenses, Purchases)
    const recExpCond = [`e.project_id IN (${placeholders})`];
    const recExpParams: unknown[] = [...allowedIds];
    if (from) {
      recExpCond.push('e.expense_date >= ?');
      recExpParams.push(from);
    }
    if (to) {
      recExpCond.push('e.expense_date <= ?');
      recExpParams.push(to);
    }
    const recentExp = db
      .prepare(
        `SELECT 'exp-' || e.id as id, e.expense_date as date, 'Expense' as type,
                p.project_code, p.project_name, e.description, e.amount
         FROM expenses e
         JOIN projects p ON p.id = e.project_id
         WHERE ${recExpCond.join(' AND ')}
         ORDER BY e.expense_date DESC, e.id DESC LIMIT 8`
      )
      .all(...recExpParams) as typeof recentTransactions;

    const recPurCond = [`pu.project_id IN (${placeholders})`];
    const recPurParams: unknown[] = [...allowedIds];
    if (from) {
      recPurCond.push('pu.purchase_date >= ?');
      recPurParams.push(from);
    }
    if (to) {
      recPurCond.push('pu.purchase_date <= ?');
      recPurParams.push(to);
    }
    const recentPur = db
      .prepare(
        `SELECT 'pur-' || pu.id as id, pu.purchase_date as date, 'Purchase' as type,
                p.project_code, p.project_name,
                pu.item_description || ' (' || s.name || ')' as description,
                pu.total_amount as amount
         FROM purchases pu
         JOIN projects p ON p.id = pu.project_id
         JOIN suppliers s ON s.id = pu.supplier_id
         WHERE ${recPurCond.join(' AND ')}
         ORDER BY pu.purchase_date DESC, pu.id DESC LIMIT 8`
      )
      .all(...recPurParams) as typeof recentTransactions;

    const recRevCond = [`pr.project_id IN (${placeholders})`, "pr.status = 'Recognized'"];
    const recRevParams: unknown[] = [...allowedIds];
    if (from) {
      recRevCond.push('pr.revenue_date >= ?');
      recRevParams.push(from);
    }
    if (to) {
      recRevCond.push('pr.revenue_date <= ?');
      recRevParams.push(to);
    }
    const recentRev = db
      .prepare(
        `SELECT 'rev-' || pr.id as id, pr.revenue_date as date, 'Revenue' as type,
                p.project_code, p.project_name, pr.description, pr.amount
         FROM project_revenues pr
         JOIN projects p ON p.id = pr.project_id
         WHERE ${recRevCond.join(' AND ')}
         ORDER BY pr.revenue_date DESC, pr.id DESC LIMIT 8`
      )
      .all(...recRevParams) as typeof recentTransactions;

    recentTransactions = [...recentRev, ...recentExp, ...recentPur]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 12);
  }

  const canViewPurchases = req.user!.role === 'admin' || req.user!.permissions.purchases;
  const canViewQuotations = req.user!.role === 'admin' || req.user!.permissions.quotations;

  res.json({
    summary: {
      totalProjects,
      totalContractAmount,
      recognizedRevenue,
      unrecognizedContractValue,
      totalExpenses,
      directExpenses,
      operatingExpenses,
      totalPurchases: canViewPurchases ? totalPurchases : null,
      materialsConsumed: canViewPurchases ? materialsConsumed : null,
      directProjectCosts,
      grossProfit,
      netProfit,
      totalQuotations: canViewQuotations ? totalQuotations : null,
      totalBudget,
      actualProjectCosts,
      totalProjectCost,
      remainingBalance,
      totalProfit: netProfit,
      hasFinancialData,
      deduplicatedCount,
      deduplicatedAmount,
      calculableProfitCount: enriched.filter((p) => p.has_financial_data).length,
      pendingRevenueCount: enriched.filter((p) => p.recognized_revenue <= 0).length,
    },
    projectsBreakdown: enriched.map((p) => ({
      id: p.id,
      project_code: p.project_code,
      project_name: p.project_name,
      status: p.status,
      is_approved_contract: p.is_approved_contract,
      contract_amount: p.contract_amount,
      recognized_revenue: p.recognized_revenue,
      budget: p.project_budget,
      expenses: p.total_expenses,
      direct_expenses: p.direct_expenses,
      operating_expenses: p.operating_expenses,
      purchases: p.total_purchases,
      materials_consumed: p.materials_consumed,
      direct_project_costs: p.direct_project_costs,
      gross_profit: p.gross_profit,
      net_profit: p.net_profit,
      total_cost: p.total_project_cost,
      remaining_budget: p.remaining_budget,
      has_financial_data: p.has_financial_data,
    })),
    monthlyTrend,
    recentTransactions,
  });
});

// Projects CRUD
apiRouter.get('/projects', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  const { clause, params } = getAllowedProjectsClause(req, 'id');
  const search = String(req.query.search || '').trim().toLowerCase();
  const status = String(req.query.status || '').trim();

  let rows = db
    .prepare(`SELECT * FROM projects WHERE ${clause} ORDER BY created_at DESC, id DESC`)
    .all(...params) as ProjectRow[];

  if (search) {
    rows = rows.filter(
      (p) =>
        p.project_code.toLowerCase().includes(search) ||
        p.project_name.toLowerCase().includes(search) ||
        p.client_name.toLowerCase().includes(search) ||
        p.location.toLowerCase().includes(search)
    );
  }
  if (status && status !== 'All') {
    rows = rows.filter((p) => p.status === status);
  }

  res.json(rows.map((p) => buildProjectFinancials(p)));
});

apiRouter.get('/projects/:id', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.id);
  if (!Number.isFinite(projectId)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  if (!isProjectAllowed(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied for this project.' });
    return;
  }

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as ProjectRow | undefined;
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const expenses = db
    .prepare(
      `SELECT e.*, u.full_name as created_by_name
       FROM expenses e
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.project_id = ?
       ORDER BY e.expense_date DESC, e.id DESC`
    )
    .all(projectId) as Array<{ currency?: string; original_amount?: number | null; amount: number }>;

  const purchases = db
    .prepare(
      `SELECT pu.*, s.name as supplier_name, u.full_name as created_by_name
       FROM purchases pu
       JOIN suppliers s ON s.id = pu.supplier_id
       LEFT JOIN users u ON u.id = pu.created_by
       WHERE pu.project_id = ?
       ORDER BY pu.purchase_date DESC, pu.id DESC`
    )
    .all(projectId) as Array<{
    currency?: string;
    original_unit_price?: number | null;
    original_total_amount?: number | null;
    unit_price: number;
    total_amount: number;
    consumed_amount?: number | null;
  }>;

  const revenues = db
    .prepare(
      `SELECT pr.*, u.full_name as created_by_name
       FROM project_revenues pr
       LEFT JOIN users u ON u.id = pr.created_by
       WHERE pr.project_id = ?
       ORDER BY pr.revenue_date DESC, pr.id DESC`
    )
    .all(projectId) as Array<{ currency?: string; original_amount?: number | null; amount: number }>;

  const documents = db
    .prepare(
      `SELECT d.id, d.project_id, d.title, d.category, d.reference_number, d.notes,
              d.file_name, d.mime_type, d.file_size, d.uploaded_by, d.created_at,
              u.full_name as uploaded_by_name
       FROM project_documents d
       LEFT JOIN users u ON u.id = d.uploaded_by
       WHERE d.project_id = ?
       ORDER BY d.created_at DESC, d.id DESC`
    )
    .all(projectId);

  res.json({
    project: buildProjectFinancials(project),
    expenses: expenses.map(decorateExpenseRow),
    purchases: purchases.map(decoratePurchaseRow),
    revenues: revenues.map(decorateRevenueRow),
    documents,
  });
});

// Project Recognized Revenues CRUD
apiRouter.get('/projects/:id/revenues', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.id);
  if (!Number.isFinite(projectId)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  if (!isProjectAllowed(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied for this project.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT pr.*, p.project_code, p.project_name, u.full_name as created_by_name
       FROM project_revenues pr
       JOIN projects p ON p.id = pr.project_id
       LEFT JOIN users u ON u.id = pr.created_by
       WHERE pr.project_id = ?
       ORDER BY pr.revenue_date DESC, pr.id DESC`
    )
    .all(projectId) as Array<{ currency?: string; original_amount?: number | null; amount: number }>;

  res.json(rows.map(decorateRevenueRow));
});

apiRouter.post('/projects/:id/revenues', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.id);
  if (!Number.isFinite(projectId)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  if (!isProjectAllowed(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied for this project.' });
    return;
  }

  const project = db.prepare('SELECT id, project_code, project_name, status FROM projects WHERE id = ?').get(projectId) as
    | { id: number; project_code: string; project_name: string; status: string }
    | undefined;
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const { revenue_date, description, currency, amount, payment_method, reference_number, status, notes } = req.body as {
    revenue_date?: string;
    description?: string;
    currency?: string;
    amount?: number;
    payment_method?: string;
    reference_number?: string;
    status?: 'Recognized' | 'Pending';
    notes?: string;
  };

  const cleanDate = normalizeDateInput(revenue_date);
  const enteredAmount = Number(amount);
  const cleanCurrency = normalizeCurrency(currency);
  const exchangeRate = getExchangeRate();
  const cleanStatus: 'Recognized' | 'Pending' = status === 'Pending' ? 'Pending' : 'Recognized';

  if (!cleanDate || !description?.trim() || !Number.isFinite(enteredAmount) || enteredAmount <= 0) {
    res.status(400).json({ error: 'Valid revenue date, description, and positive amount are required.' });
    return;
  }

  const usdAmount = convertEntryToUsd(enteredAmount, cleanCurrency, exchangeRate);

  const result = db
    .prepare(
      `INSERT INTO project_revenues (
        project_id, revenue_date, description, currency, original_amount, amount, payment_method, reference_number, status, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      projectId,
      cleanDate,
      description.trim(),
      cleanCurrency,
      enteredAmount,
      usdAmount,
      (payment_method || 'Bank Transfer').trim(),
      (reference_number || '').trim(),
      cleanStatus,
      (notes || '').trim(),
      req.user!.id
    );

  syncProjectRecordedRevenueFromEntries(projectId);

  const created = db
    .prepare(
      `SELECT pr.*, p.project_code, p.project_name, u.full_name as created_by_name
       FROM project_revenues pr
       JOIN projects p ON p.id = pr.project_id
       LEFT JOIN users u ON u.id = pr.created_by
       WHERE pr.id = ?`
    )
    .get(Number(result.lastInsertRowid)) as { currency?: string; original_amount?: number | null; amount: number };

  const decorated = decorateRevenueRow(created);
  recordAuditLog({
    user: req.user,
    action: 'CREATE',
    entityType: 'project',
    entityId: projectId,
    summary: `Recorded ${cleanStatus.toLowerCase()} revenue $${usdAmount.toFixed(2)} for ${project.project_code}: ${description.trim()}`,
    details: decorated,
  });

  res.status(201).json(decorated);
});

apiRouter.put('/projects/:id/revenues/:revId', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.id);
  const revId = Number(req.params.revId);
  const existing = db
    .prepare('SELECT * FROM project_revenues WHERE id = ? AND project_id = ?')
    .get(revId, projectId) as
    | {
        id: number;
        project_id: number;
        revenue_date: string;
        description: string;
        currency: string;
        original_amount: number | null;
        amount: number;
        payment_method: string;
        reference_number: string;
        status: 'Recognized' | 'Pending';
        notes: string;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Revenue record not found.' });
    return;
  }
  if (!isProjectAllowed(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied for this project.' });
    return;
  }

  const body = req.body as Partial<typeof existing>;
  const cleanDate = normalizeDateInput(body.revenue_date ?? existing.revenue_date);
  const cleanCurrency = normalizeCurrency(body.currency ?? existing.currency);
  const enteredAmount = Number(body.amount ?? existing.original_amount ?? existing.amount);
  const exchangeRate = getExchangeRate();
  const nextStatus: 'Recognized' | 'Pending' = body.status === 'Pending' ? 'Pending' : body.status === 'Recognized' ? 'Recognized' : existing.status;

  if (!cleanDate || !(body.description ?? existing.description).trim() || !Number.isFinite(enteredAmount) || enteredAmount <= 0) {
    res.status(400).json({ error: 'Valid revenue date, description, and positive amount are required.' });
    return;
  }

  const usdAmount = convertEntryToUsd(enteredAmount, cleanCurrency, exchangeRate);

  db.prepare(
    `UPDATE project_revenues SET
      revenue_date = ?, description = ?, currency = ?, original_amount = ?, amount = ?,
      payment_method = ?, reference_number = ?, status = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ? AND project_id = ?`
  ).run(
    cleanDate,
    (body.description ?? existing.description).trim(),
    cleanCurrency,
    enteredAmount,
    usdAmount,
    (body.payment_method ?? existing.payment_method).trim(),
    (body.reference_number ?? existing.reference_number).trim(),
    nextStatus,
    (body.notes ?? existing.notes).trim(),
    revId,
    projectId
  );

  syncProjectRecordedRevenueFromEntries(projectId);

  const updated = db
    .prepare(
      `SELECT pr.*, p.project_code, p.project_name, u.full_name as created_by_name
       FROM project_revenues pr
       JOIN projects p ON p.id = pr.project_id
       LEFT JOIN users u ON u.id = pr.created_by
       WHERE pr.id = ?`
    )
    .get(revId) as { currency?: string; original_amount?: number | null; amount: number };

  const decorated = decorateRevenueRow(updated);
  recordAuditLog({
    user: req.user,
    action: 'UPDATE',
    entityType: 'project',
    entityId: projectId,
    summary: `Updated revenue entry #${revId} ($${existing.amount.toFixed(2)} -> $${usdAmount.toFixed(2)})`,
    details: { before: existing, after: decorated },
  });

  res.json(decorated);
});

apiRouter.delete('/projects/:id/revenues/:revId', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.id);
  const revId = Number(req.params.revId);
  const existing = db
    .prepare(
      `SELECT pr.*, p.project_code
       FROM project_revenues pr
       JOIN projects p ON p.id = pr.project_id
       WHERE pr.id = ? AND pr.project_id = ?`
    )
    .get(revId, projectId) as { id: number; project_id: number; project_code: string; description: string; amount: number } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Revenue record not found.' });
    return;
  }
  if (!isProjectAllowed(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied for this project.' });
    return;
  }

  db.prepare('DELETE FROM project_revenues WHERE id = ? AND project_id = ?').run(revId, projectId);
  const remainingCount = (db.prepare('SELECT COUNT(*) as c FROM project_revenues WHERE project_id = ?').get(projectId) as { c: number }).c;
  if (remainingCount === 0) {
    db.prepare("UPDATE projects SET recorded_revenue = NULL, updated_at = datetime('now') WHERE id = ?").run(projectId);
  } else {
    syncProjectRecordedRevenueFromEntries(projectId);
  }

  recordAuditLog({
    user: req.user,
    action: 'DELETE',
    entityType: 'project',
    entityId: projectId,
    summary: `Deleted revenue entry $${existing.amount.toFixed(2)} on ${existing.project_code} (${existing.description})`,
    details: existing,
  });

  res.json({ success: true });
});

// Project Documents & Photos CRUD (stored securely in SQLite for consistent backups & serverless support)
const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024; // 8 MB
const VALID_DOC_CATEGORIES = new Set([
  'Notary Agreement',
  'Contract',
  'Photo',
  'Permit / License',
  'BOQ / Drawing',
  'Invoice / Receipt',
  'Other',
]);
const ALLOWED_DOC_MIME_MAP = new Map<string, string[]>([
  ['image/jpeg', ['.jpg', '.jpeg']],
  ['image/png', ['.png']],
  ['image/webp', ['.webp']],
  ['image/gif', ['.gif']],
  ['application/pdf', ['.pdf']],
  ['application/msword', ['.doc']],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', ['.docx']],
  ['application/vnd.ms-excel', ['.xls']],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ['.xlsx']],
  ['text/plain', ['.txt']],
]);
const INLINE_SAFE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

function normalizeDocCategory(raw: unknown): string {
  const clean = String(raw ?? '').trim();
  return VALID_DOC_CATEGORIES.has(clean) ? clean : 'Other';
}

function sanitizeDocFileName(rawName: unknown): string {
  const base = String(rawName ?? 'document')
    .replace(/[\r\n\t\0]/g, '')
    .replace(/[\\/]+/g, '_')
    .replace(/[^\w.\- ()]/g, '_')
    .trim();
  if (!base || base === '.' || base === '..') return 'document';
  return base.slice(0, 140);
}

function resolveAllowedMimeType(rawMime: unknown, fileName: string): string | null {
  const mime = String(rawMime ?? '').trim().toLowerCase();
  if (mime && ALLOWED_DOC_MIME_MAP.has(mime)) {
    return mime;
  }
  const ext = path.extname(fileName).toLowerCase();
  if (!ext) return null;
  for (const [allowedMime, exts] of ALLOWED_DOC_MIME_MAP.entries()) {
    if (exts.includes(ext)) return allowedMime;
  }
  return null;
}

function verifyDocumentMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length === 0) return false;
  if (mimeType === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mimeType === 'image/gif') {
    const header = buffer.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return true;
}

apiRouter.get('/projects/:id/documents', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.id);
  if (!Number.isFinite(projectId)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  if (!isProjectAllowed(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied for this project.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT d.id, d.project_id, d.title, d.category, d.reference_number, d.notes,
              d.file_name, d.mime_type, d.file_size, d.uploaded_by, d.created_at,
              u.full_name as uploaded_by_name
       FROM project_documents d
       LEFT JOIN users u ON u.id = d.uploaded_by
       WHERE d.project_id = ?
       ORDER BY d.created_at DESC, d.id DESC`
    )
    .all(projectId);

  res.json(rows);
});

apiRouter.post('/projects/:id/documents', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.id);
  if (!Number.isFinite(projectId)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  if (!isProjectAllowed(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied for this project.' });
    return;
  }

  const project = db
    .prepare('SELECT id, project_code, project_name FROM projects WHERE id = ?')
    .get(projectId) as { id: number; project_code: string; project_name: string } | undefined;
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const body = req.body as {
    title?: string;
    category?: string;
    reference_number?: string;
    notes?: string;
    file_name?: string;
    mime_type?: string;
    file_data_base64?: string;
  };

  const safeFileName = sanitizeDocFileName(body.file_name);
  const rawBase64Input = String(body.file_data_base64 ?? '').trim();
  if (!rawBase64Input) {
    res.status(400).json({ error: 'Document file content is required.' });
    return;
  }

  let dataUrlMime: string | null = null;
  let pureBase64 = rawBase64Input;
  const dataUrlMatch = rawBase64Input.match(/^data:([^;]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    dataUrlMime = dataUrlMatch[1].trim().toLowerCase();
    pureBase64 = dataUrlMatch[2];
  }

  const resolvedMime = resolveAllowedMimeType(body.mime_type || dataUrlMime, safeFileName);
  if (!resolvedMime) {
    res.status(400).json({
      error: 'Unsupported file type. Allowed formats: PDF, JPG, PNG, WEBP, GIF, Word (.doc/.docx), Excel (.xls/.xlsx), and TXT.',
    });
    return;
  }

  const fileBuffer = Buffer.from(pureBase64, 'base64');
  if (fileBuffer.length === 0) {
    res.status(400).json({ error: 'Uploaded file is empty or corrupted.' });
    return;
  }
  if (fileBuffer.length > MAX_DOCUMENT_BYTES) {
    res.status(413).json({ error: 'File exceeds the 8 MB maximum size limit.' });
    return;
  }
  if (!verifyDocumentMagicBytes(fileBuffer, resolvedMime)) {
    res.status(400).json({ error: 'File content does not match the declared file format.' });
    return;
  }

  const defaultTitle = path.basename(safeFileName, path.extname(safeFileName)).trim() || safeFileName;
  const title = (String(body.title ?? '').trim() || defaultTitle).slice(0, 140);
  const category = normalizeDocCategory(body.category);
  const referenceNumber = String(body.reference_number ?? '').trim().slice(0, 80);
  const notes = String(body.notes ?? '').trim().slice(0, 500);

  const result = db
    .prepare(
      `INSERT INTO project_documents (
        project_id, title, category, reference_number, notes,
        file_name, mime_type, file_size, file_data, uploaded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      projectId,
      title,
      category,
      referenceNumber,
      notes,
      safeFileName,
      resolvedMime,
      fileBuffer.length,
      fileBuffer,
      req.user!.id
    );

  const created = db
    .prepare(
      `SELECT d.id, d.project_id, d.title, d.category, d.reference_number, d.notes,
              d.file_name, d.mime_type, d.file_size, d.uploaded_by, d.created_at,
              u.full_name as uploaded_by_name
       FROM project_documents d
       LEFT JOIN users u ON u.id = d.uploaded_by
       WHERE d.id = ?`
    )
    .get(Number(result.lastInsertRowid));

  recordAuditLog({
    user: req.user,
    action: 'CREATE',
    entityType: 'project',
    entityId: projectId,
    summary: `Uploaded ${category} document "${title}" (${safeFileName}) for ${project.project_code}`,
    details: { document_id: Number(result.lastInsertRowid), category, file_name: safeFileName, file_size: fileBuffer.length },
  });

  res.status(201).json(created);
});

apiRouter.get('/projects/:id/documents/:docId/file', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.id);
  const docId = Number(req.params.docId);
  if (!Number.isFinite(projectId) || !Number.isFinite(docId)) {
    res.status(400).json({ error: 'Invalid project or document ID.' });
    return;
  }
  if (!isProjectAllowed(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied for this project.' });
    return;
  }

  const doc = db
    .prepare('SELECT file_name, mime_type, file_size, file_data FROM project_documents WHERE id = ? AND project_id = ?')
    .get(docId, projectId) as { file_name: string; mime_type: string; file_size: number; file_data: Buffer } | undefined;

  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  const forceDownload = req.query.download === '1';
  const safeName = sanitizeDocFileName(doc.file_name);
  const disposition = !forceDownload && INLINE_SAFE_MIME_TYPES.has(doc.mime_type) ? 'inline' : 'attachment';

  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('Content-Length', String(doc.file_size));
  res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (doc.mime_type !== 'application/pdf') {
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  }
  res.send(doc.file_data);
});

apiRouter.delete('/projects/:id/documents/:docId', authenticate, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.id);
  const docId = Number(req.params.docId);
  if (!Number.isFinite(projectId) || !Number.isFinite(docId)) {
    res.status(400).json({ error: 'Invalid project or document ID.' });
    return;
  }

  const existing = db
    .prepare(
      `SELECT d.id, d.project_id, d.title, d.category, d.file_name, p.project_code
       FROM project_documents d
       JOIN projects p ON p.id = d.project_id
       WHERE d.id = ? AND d.project_id = ?`
    )
    .get(docId, projectId) as
    | { id: number; project_id: number; title: string; category: string; file_name: string; project_code: string }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  db.prepare('DELETE FROM project_documents WHERE id = ? AND project_id = ?').run(docId, projectId);

  recordAuditLog({
    user: req.user,
    action: 'DELETE',
    entityType: 'project',
    entityId: projectId,
    summary: `Deleted ${existing.category} document "${existing.title}" (${existing.file_name}) from ${existing.project_code}`,
    details: existing,
  });

  res.json({ success: true });
});

apiRouter.post('/projects', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Only administrators can create new projects.' });
    return;
  }
  const {
    project_code,
    project_name,
    client_name,
    location,
    start_date,
    expected_completion_date,
    contract_amount,
    recorded_revenue,
    project_budget,
    description,
    status,
  } = req.body as Partial<ProjectRow>;

  if (!project_code?.trim() || !project_name?.trim() || !client_name?.trim() || !location?.trim() || !start_date || !expected_completion_date) {
    res.status(400).json({ error: 'Project Code, Name, Client, Location, Start Date, and Expected Completion Date are required.' });
    return;
  }

  const cleanCode = project_code.trim().toUpperCase();
  const existing = db.prepare('SELECT id FROM projects WHERE upper(project_code) = ?').get(cleanCode);
  if (existing) {
    res.status(409).json({ error: `Project Code "${cleanCode}" already exists. Each project must have a unique code.` });
    return;
  }

  const parsedRevenue =
    recorded_revenue === null || recorded_revenue === undefined || String(recorded_revenue) === ''
      ? null
      : Number(recorded_revenue);

  const result = db
    .prepare(
      `INSERT INTO projects (
        project_code, project_name, client_name, location, start_date, expected_completion_date,
        contract_amount, recorded_revenue, project_budget, description, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      cleanCode,
      project_name.trim(),
      client_name.trim(),
      location.trim(),
      start_date,
      expected_completion_date,
      Number(contract_amount || 0),
      parsedRevenue,
      Number(project_budget || 0),
      (description || '').trim(),
      status || 'Active'
    );

  const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(result.lastInsertRowid)) as ProjectRow;
  recordAuditLog({
    user: req.user,
    action: 'CREATE',
    entityType: 'project',
    entityId: created.id,
    summary: `Created project ${created.project_code} — ${created.project_name}`,
    details: created,
  });

  res.status(201).json(buildProjectFinancials(created));
});

apiRouter.put('/projects/:id', authenticate, requirePermission('projects'), (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Only administrators can edit projects.' });
    return;
  }
  const projectId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as ProjectRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const body = req.body as Partial<ProjectRow>;
  const cleanCode = (body.project_code ?? existing.project_code).trim().toUpperCase();
  const duplicate = db.prepare('SELECT id FROM projects WHERE upper(project_code) = ? AND id != ?').get(cleanCode, projectId);
  if (duplicate) {
    res.status(409).json({ error: `Project Code "${cleanCode}" is already assigned to another project.` });
    return;
  }

  const parsedRevenue =
    body.recorded_revenue === null || body.recorded_revenue === undefined || String(body.recorded_revenue) === ''
      ? null
      : Number(body.recorded_revenue);

  db.prepare(
    `UPDATE projects SET
      project_code = ?, project_name = ?, client_name = ?, location = ?,
      start_date = ?, expected_completion_date = ?, contract_amount = ?,
      recorded_revenue = ?, project_budget = ?, description = ?, status = ?,
      updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    cleanCode,
    (body.project_name ?? existing.project_name).trim(),
    (body.client_name ?? existing.client_name).trim(),
    (body.location ?? existing.location).trim(),
    body.start_date ?? existing.start_date,
    body.expected_completion_date ?? existing.expected_completion_date,
    Number(body.contract_amount ?? existing.contract_amount),
    parsedRevenue,
    Number(body.project_budget ?? existing.project_budget),
    (body.description ?? existing.description).trim(),
    body.status ?? existing.status,
    projectId
  );

  const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as ProjectRow;
  recordAuditLog({
    user: req.user,
    action: 'UPDATE',
    entityType: 'project',
    entityId: projectId,
    summary: `Updated project ${updated.project_code} — ${updated.project_name}`,
    details: { before: existing, after: updated },
  });

  res.json(buildProjectFinancials(updated));
});

apiRouter.delete('/projects/:id', authenticate, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as ProjectRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const expCount = (db.prepare('SELECT COUNT(*) as c FROM expenses WHERE project_id = ?').get(projectId) as { c: number }).c;
  const purCount = (db.prepare('SELECT COUNT(*) as c FROM purchases WHERE project_id = ?').get(projectId) as { c: number }).c;
  const revCount = (db.prepare('SELECT COUNT(*) as c FROM project_revenues WHERE project_id = ?').get(projectId) as { c: number }).c;

  if (expCount > 0 || purCount > 0 || revCount > 0) {
    res.status(409).json({
      error: `Cannot delete ${existing.project_code} while it has ${expCount} expenses, ${purCount} purchases, and ${revCount} revenue entries linked. Remove or reassign transactions first.`,
    });
    return;
  }

  db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
  recordAuditLog({
    user: req.user,
    action: 'DELETE',
    entityType: 'project',
    entityId: projectId,
    summary: `Deleted project ${existing.project_code} — ${existing.project_name}`,
    details: existing,
  });

  res.json({ success: true });
});

// Expenses CRUD & Excel Import
apiRouter.get('/expenses', authenticate, requirePermission('expenses'), (req: AuthenticatedRequest, res: Response) => {
  const { clause, params } = getAllowedProjectsClause(req, 'e.project_id');
  const conditions = [clause];
  const queryParams: unknown[] = [...params];

  if (req.query.projectId && req.query.projectId !== 'all') {
    const pid = Number(req.query.projectId);
    if (!isProjectAllowed(req.user!, pid)) {
      res.status(403).json({ error: 'Access denied for selected project.' });
      return;
    }
    conditions.push('e.project_id = ?');
    queryParams.push(pid);
  }

  if (req.query.from) {
    conditions.push('e.expense_date >= ?');
    queryParams.push(String(req.query.from));
  }
  if (req.query.to) {
    conditions.push('e.expense_date <= ?');
    queryParams.push(String(req.query.to));
  }
  if (req.query.paymentMethod && req.query.paymentMethod !== 'All') {
    conditions.push('e.payment_method = ?');
    queryParams.push(String(req.query.paymentMethod));
  }
  if (req.query.expenseType && req.query.expenseType !== 'All') {
    conditions.push('e.expense_type = ?');
    queryParams.push(String(req.query.expenseType));
  }
  if (req.query.currency && req.query.currency !== 'All') {
    conditions.push('e.currency = ?');
    queryParams.push(normalizeCurrency(req.query.currency));
  }
  if (req.query.search) {
    const term = `%${String(req.query.search).trim().toLowerCase()}%`;
    conditions.push(
      '(lower(e.description) LIKE ? OR lower(e.expense_type) LIKE ? OR lower(e.reference_number) LIKE ? OR lower(p.project_code) LIKE ? OR lower(p.project_name) LIKE ?)'
    );
    queryParams.push(term, term, term, term, term);
  }

  const rows = db
    .prepare(
      `SELECT e.*, p.project_code, p.project_name, u.full_name as created_by_name
       FROM expenses e
       JOIN projects p ON p.id = e.project_id
       LEFT JOIN users u ON u.id = e.created_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.expense_date DESC, e.id DESC`
    )
    .all(...queryParams) as Array<{ currency?: string; original_amount?: number | null; amount: number }>;

  res.json(rows.map(decorateExpenseRow));
});

apiRouter.post('/expenses', authenticate, requirePermission('expenses'), (req: AuthenticatedRequest, res: Response) => {
  const { expense_date, expense_type, description, project_id, currency, amount, payment_method, reference_number, notes } = req.body as {
    expense_date?: string;
    expense_type?: string;
    description?: string;
    project_id?: number;
    currency?: string;
    amount?: number;
    payment_method?: string;
    reference_number?: string;
    notes?: string;
  };

  const pid = Number(project_id);
  const enteredAmount = Number(amount);
  const cleanDate = normalizeDateInput(expense_date);
  const cleanType = normalizeExpenseType(expense_type);
  const cleanCurrency = normalizeCurrency(currency);
  const exchangeRate = getExchangeRate();

  if (!cleanDate || !description?.trim() || !Number.isFinite(pid) || !Number.isFinite(enteredAmount) || enteredAmount <= 0 || !payment_method?.trim()) {
    res.status(400).json({ error: 'Date, expense type, description, valid project, positive amount, and payment method are required.' });
    return;
  }

  if (!isProjectAllowed(req.user!, pid)) {
    res.status(403).json({ error: 'You are not authorized to record expenses for this project.' });
    return;
  }

  const project = db.prepare('SELECT id, project_code, project_name FROM projects WHERE id = ?').get(pid) as
    | { id: number; project_code: string; project_name: string }
    | undefined;
  if (!project) {
    res.status(404).json({ error: 'Selected project does not exist.' });
    return;
  }

  const cleanRef = (reference_number || '').trim();
  const normRef = normalizeRefNumber(cleanRef);
  if (isPurchaseOverlapExpenseType(cleanType) && normRef) {
    const matchingPurchase = db
      .prepare("SELECT id, item_description FROM purchases WHERE project_id = ? AND upper(trim(invoice_number)) = ?")
      .get(pid, normRef) as { id: number; item_description: string } | undefined;
    if (matchingPurchase) {
      res.status(409).json({
        error: `Reference "${cleanRef}" already exists as a supplier purchase (${matchingPurchase.item_description}) for ${project.project_code}. Do not record the same supplier invoice as an expense to avoid double-counting.`,
      });
      return;
    }
  }

  const usdAmount = convertEntryToUsd(enteredAmount, cleanCurrency, exchangeRate);

  const result = db
    .prepare(
      `INSERT INTO expenses (expense_date, expense_type, description, project_id, currency, original_amount, amount, payment_method, reference_number, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      cleanDate,
      cleanType,
      description.trim(),
      pid,
      cleanCurrency,
      enteredAmount,
      usdAmount,
      payment_method.trim(),
      cleanRef,
      (notes || '').trim(),
      req.user!.id
    );

  const created = db
    .prepare(
      `SELECT e.*, p.project_code, p.project_name, u.full_name as created_by_name
       FROM expenses e
       JOIN projects p ON p.id = e.project_id
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.id = ?`
    )
    .get(Number(result.lastInsertRowid)) as { currency?: string; original_amount?: number | null; amount: number };

  const decorated = decorateExpenseRow(created);

  recordAuditLog({
    user: req.user,
    action: 'CREATE',
    entityType: 'expense',
    entityId: Number(result.lastInsertRowid),
    summary: `Recorded ${cleanType} expense ${cleanCurrency === 'SH.' ? `SH. ${enteredAmount.toLocaleString('en-US')} ($${usdAmount.toFixed(2)})` : `$${usdAmount.toFixed(2)}`} for ${project.project_code}: ${description.trim()}`,
    details: decorated,
  });

  res.status(201).json(decorated);
});

apiRouter.put('/expenses/:id', authenticate, requirePermission('expenses'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as
    | {
        id: number;
        expense_date: string;
        expense_type: string;
        description: string;
        project_id: number;
        currency: string;
        original_amount: number | null;
        amount: number;
        payment_method: string;
        reference_number: string;
        notes: string;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Expense record not found.' });
    return;
  }

  if (!isProjectAllowed(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Access denied for this expense.' });
    return;
  }

  const body = req.body as Partial<typeof existing>;
  const pid = Number(body.project_id ?? existing.project_id);
  const cleanCurrency = normalizeCurrency(body.currency ?? existing.currency);
  const enteredAmount = Number(body.amount ?? existing.original_amount ?? existing.amount);
  const cleanDate = normalizeDateInput(body.expense_date ?? existing.expense_date);
  const cleanType = normalizeExpenseType(body.expense_type ?? existing.expense_type);
  const exchangeRate = getExchangeRate();

  if (!cleanDate || !(body.description ?? existing.description).trim() || !Number.isFinite(enteredAmount) || enteredAmount <= 0) {
    res.status(400).json({ error: 'Valid date, description, and positive amount are required.' });
    return;
  }
  if (!isProjectAllowed(req.user!, pid)) {
    res.status(403).json({ error: 'Target project is not permitted for your account.' });
    return;
  }

  const cleanRef = (body.reference_number ?? existing.reference_number).trim();
  const normRef = normalizeRefNumber(cleanRef);
  if (isPurchaseOverlapExpenseType(cleanType) && normRef) {
    const matchingPurchase = db
      .prepare("SELECT id, item_description FROM purchases WHERE project_id = ? AND upper(trim(invoice_number)) = ?")
      .get(pid, normRef) as { id: number; item_description: string } | undefined;
    if (matchingPurchase) {
      res.status(409).json({
        error: `Reference "${cleanRef}" already exists as a supplier purchase (${matchingPurchase.item_description}) on this project. Do not record the same invoice in both Purchases and Expenses.`,
      });
      return;
    }
  }

  const usdAmount = convertEntryToUsd(enteredAmount, cleanCurrency, exchangeRate);

  db.prepare(
    `UPDATE expenses SET
      expense_date = ?, expense_type = ?, description = ?, project_id = ?, currency = ?, original_amount = ?, amount = ?,
      payment_method = ?, reference_number = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    cleanDate,
    cleanType,
    (body.description ?? existing.description).trim(),
    pid,
    cleanCurrency,
    enteredAmount,
    usdAmount,
    (body.payment_method ?? existing.payment_method).trim(),
    cleanRef,
    (body.notes ?? existing.notes).trim(),
    id
  );

  const updated = db
    .prepare(
      `SELECT e.*, p.project_code, p.project_name, u.full_name as created_by_name
       FROM expenses e
       JOIN projects p ON p.id = e.project_id
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.id = ?`
    )
    .get(id) as { currency?: string; original_amount?: number | null; amount: number };

  const decorated = decorateExpenseRow(updated);

  recordAuditLog({
    user: req.user,
    action: 'UPDATE',
    entityType: 'expense',
    entityId: id,
    summary: `Updated expense #${id} ($${existing.amount.toFixed(2)} -> $${usdAmount.toFixed(2)})`,
    details: { before: existing, after: decorated },
  });

  res.json(decorated);
});

apiRouter.delete('/expenses/:id', authenticate, requirePermission('expenses'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare(
      `SELECT e.*, p.project_code, p.project_name
       FROM expenses e
       JOIN projects p ON p.id = e.project_id
       WHERE e.id = ?`
    )
    .get(id) as
    | { id: number; project_id: number; project_code: string; description: string; amount: number; expense_date: string }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Expense record not found.' });
    return;
  }
  if (!isProjectAllowed(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Access denied for this expense.' });
    return;
  }

  db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
  recordAuditLog({
    user: req.user,
    action: 'DELETE',
    entityType: 'expense',
    entityId: id,
    summary: `Deleted expense $${existing.amount.toFixed(2)} on ${existing.project_code} (${existing.description})`,
    details: existing,
  });

  res.json({ success: true });
});

// Excel Import Validate & Commit
interface RawImportRow {
  rowIndex: number;
  expense_date?: unknown;
  expense_type?: unknown;
  description?: unknown;
  project_code?: unknown;
  currency?: unknown;
  amount?: unknown;
  payment_method?: unknown;
  reference_number?: unknown;
  notes?: unknown;
}

apiRouter.post('/expenses/import/validate', authenticate, requirePermission('expenses'), (req: AuthenticatedRequest, res: Response) => {
  const { rows } = req.body as { rows?: RawImportRow[] };
  if (!Array.isArray(rows) || rows.length === 0) {
    res.status(400).json({ error: 'No rows found in uploaded spreadsheet.' });
    return;
  }

  const exchangeRate = getExchangeRate();
  const allProjects = db.prepare('SELECT id, project_code, project_name FROM projects').all() as Array<{
    id: number;
    project_code: string;
    project_name: string;
  }>;
  const projectByCode = new Map(allProjects.map((p) => [p.project_code.toUpperCase(), p]));

  const existingHashes = new Set(
    (db.prepare('SELECT import_hash FROM expenses WHERE import_hash IS NOT NULL').all() as Array<{ import_hash: string }>).map(
      (r) => r.import_hash
    )
  );
  const existingNaturalKeys = new Set(
    (
      db
        .prepare('SELECT expense_date, project_id, COALESCE(original_amount, amount) as orig_amt, currency, lower(trim(description)) as desc FROM expenses')
        .all() as Array<{ expense_date: string; project_id: number; orig_amt: number; currency: string; desc: string }>
    ).map((r) => `${r.expense_date}|${r.project_id}|${normalizeCurrency(r.currency)}|${Number(r.orig_amt).toFixed(2)}|${r.desc}`)
  );

  const existingPurchaseInvoiceKeys = new Set(
    (
      db
        .prepare("SELECT project_id, invoice_number FROM purchases WHERE trim(COALESCE(invoice_number, '')) != ''")
        .all() as Array<{ project_id: number; invoice_number: string }>
    ).map((r) => `${r.project_id}|${normalizeRefNumber(r.invoice_number)}`)
  );

  const seenInBatch = new Set<string>();

  const validated = rows.map((row, idx) => {
    const errors: string[] = [];
    const cleanDate = normalizeDateInput(row.expense_date);
    if (!cleanDate) errors.push('Invalid or missing Date');

    const expenseType = normalizeExpenseType(row.expense_type);
    const currency = normalizeCurrency(row.currency);

    const desc = String(row.description ?? '').trim();
    if (!desc) errors.push('Missing Description');

    const rawCode = String(row.project_code ?? '').trim().toUpperCase();
    const project = projectByCode.get(rawCode);
    if (!rawCode) {
      errors.push('Missing Project Code');
    } else if (!project) {
      errors.push(`Project Code "${rawCode}" does not exist`);
    } else if (!isProjectAllowed(req.user!, project.id)) {
      errors.push(`No access to project "${rawCode}"`);
    }

    const numAmount = Number(String(row.amount ?? '').replace(/[$,\s]/g, ''));
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      errors.push('Amount must be greater than 0');
    }

    const usdAmount = Number.isFinite(numAmount) && numAmount > 0 ? convertEntryToUsd(numAmount, currency, exchangeRate) : 0;
    const shAmount = currency === 'SH.' && Number.isFinite(numAmount) && numAmount > 0 ? numAmount : null;

    const paymentMethod = String(row.payment_method ?? 'Cash').trim() || 'Cash';
    const refNumber = String(row.reference_number ?? '').trim();
    const notes = String(row.notes ?? '').trim();

    let status: 'valid' | 'duplicate' | 'invalid' = errors.length > 0 ? 'invalid' : 'valid';
    let importHash = '';

    if (status === 'valid' && cleanDate && project) {
      const normRef = normalizeRefNumber(refNumber);
      if (isPurchaseOverlapExpenseType(expenseType) && normRef && existingPurchaseInvoiceKeys.has(`${project.id}|${normRef}`)) {
        status = 'duplicate';
        errors.push(`Matches supplier Purchase invoice "${refNumber}" on ${project.project_code} (prevents double-counting)`);
      } else {
        importHash = computeImportHash(cleanDate, project.project_code, numAmount, `${currency}|${desc}`, refNumber);
        const naturalKey = `${cleanDate}|${project.id}|${currency}|${numAmount.toFixed(2)}|${desc.toLowerCase().replace(/\s+/g, ' ')}`;
        if (existingHashes.has(importHash) || existingNaturalKeys.has(naturalKey) || seenInBatch.has(importHash) || seenInBatch.has(naturalKey)) {
          status = 'duplicate';
          errors.push('Duplicate expense already exists in database or file');
        } else {
          seenInBatch.add(importHash);
          seenInBatch.add(naturalKey);
        }
      }
    }

    return {
      rowNumber: row.rowIndex ?? idx + 1,
      expense_date: cleanDate ?? String(row.expense_date ?? ''),
      expense_type: expenseType,
      description: desc,
      project_code: rawCode,
      project_id: project?.id ?? null,
      project_name: project?.project_name ?? '',
      currency,
      original_amount: Number.isFinite(numAmount) ? numAmount : 0,
      sh_amount: shAmount,
      usd_amount: usdAmount,
      amount: usdAmount,
      payment_method: paymentMethod,
      reference_number: refNumber,
      notes,
      import_hash: importHash,
      status,
      errors,
    };
  });

  res.json({
    exchangeRate,
    summary: {
      total: validated.length,
      valid: validated.filter((r) => r.status === 'valid').length,
      duplicate: validated.filter((r) => r.status === 'duplicate').length,
      invalid: validated.filter((r) => r.status === 'invalid').length,
    },
    rows: validated,
  });
});

apiRouter.post('/expenses/import/commit', authenticate, requirePermission('expenses'), (req: AuthenticatedRequest, res: Response) => {
  const { rows } = req.body as {
    rows?: Array<{
      expense_date: string;
      expense_type?: string;
      description: string;
      project_id: number;
      project_code: string;
      currency?: string;
      original_amount?: number;
      amount: number;
      payment_method: string;
      reference_number: string;
      notes: string;
      import_hash: string;
    }>;
  };

  if (!Array.isArray(rows) || rows.length === 0) {
    res.status(400).json({ error: 'No validated rows provided for import.' });
    return;
  }

  const exchangeRate = getExchangeRate();

  const insertStmt = db.prepare(
    `INSERT INTO expenses (
      expense_date, expense_type, description, project_id, currency, original_amount, amount, payment_method, reference_number, notes, import_hash, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  let importedCount = 0;
  let skippedCount = 0;

  const tx = db.transaction(() => {
    for (const row of rows) {
      if (!row.project_id || !isProjectAllowed(req.user!, Number(row.project_id))) {
        skippedCount++;
        continue;
      }
      const cleanDate = normalizeDateInput(row.expense_date);
      const cleanCurrency = normalizeCurrency(row.currency);
      const enteredAmount = Number(row.original_amount ?? row.amount);
      if (!cleanDate || !row.description?.trim() || !Number.isFinite(enteredAmount) || enteredAmount <= 0) {
        skippedCount++;
        continue;
      }

      const usdAmount = convertEntryToUsd(enteredAmount, cleanCurrency, exchangeRate);

      const hash =
        row.import_hash ||
        computeImportHash(cleanDate, row.project_code || '', enteredAmount, `${cleanCurrency}|${row.description}`, row.reference_number || '');

      const duplicate = db.prepare('SELECT id FROM expenses WHERE import_hash = ?').get(hash);
      if (duplicate) {
        skippedCount++;
        continue;
      }

      insertStmt.run(
        cleanDate,
        normalizeExpenseType(row.expense_type),
        row.description.trim(),
        Number(row.project_id),
        cleanCurrency,
        enteredAmount,
        usdAmount,
        (row.payment_method || 'Cash').trim(),
        (row.reference_number || '').trim(),
        (row.notes || '').trim(),
        hash,
        req.user!.id
      );
      importedCount++;
    }
  });

  tx();

  recordAuditLog({
    user: req.user,
    action: 'IMPORT',
    entityType: 'expense',
    entityId: null,
    summary: `Imported ${importedCount} expenses from Excel/CSV (${skippedCount} skipped)`,
    details: { importedCount, skippedCount },
  });

  res.json({ importedCount, skippedCount });
});

// Suppliers CRUD
apiRouter.get('/suppliers', authenticate, requirePermission('purchases'), (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT s.*,
        COALESCE((SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id), 0) as purchase_count,
        COALESCE((SELECT SUM(p.total_amount) FROM purchases p WHERE p.supplier_id = s.id), 0) as total_purchased
       FROM suppliers s
       ORDER BY s.name ASC`
    )
    .all();
  res.json(rows);
});

apiRouter.post('/suppliers', authenticate, requirePermission('purchases'), (req: AuthenticatedRequest, res: Response) => {
  const { name, contact_person, phone, email, address, notes } = req.body as {
    name?: string;
    contact_person?: string;
    phone?: string;
    email?: string;
    address?: string;
    notes?: string;
  };
  if (!name?.trim()) {
    res.status(400).json({ error: 'Supplier name is required.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM suppliers WHERE lower(name) = ?').get(name.trim().toLowerCase());
  if (existing) {
    res.status(409).json({ error: 'A supplier with this name already exists.' });
    return;
  }

  const result = db
    .prepare('INSERT INTO suppliers (name, contact_person, phone, email, address, notes) VALUES (?, ?, ?, ?, ?, ?)')
    .run(
      name.trim(),
      (contact_person || '').trim(),
      (phone || '').trim(),
      (email || '').trim(),
      (address || '').trim(),
      (notes || '').trim()
    );

  const created = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(Number(result.lastInsertRowid));
  recordAuditLog({
    user: req.user,
    action: 'CREATE',
    entityType: 'supplier',
    entityId: Number(result.lastInsertRowid),
    summary: `Registered supplier: ${name.trim()}`,
    details: created,
  });
  res.status(201).json(created);
});

apiRouter.put('/suppliers/:id', authenticate, requirePermission('purchases'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as
    | { id: number; name: string; contact_person: string; phone: string; email: string; address: string; notes: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Supplier not found.' });
    return;
  }
  const body = req.body as Partial<typeof existing>;
  const cleanName = (body.name ?? existing.name).trim();
  if (!cleanName) {
    res.status(400).json({ error: 'Supplier name cannot be empty.' });
    return;
  }

  db.prepare('UPDATE suppliers SET name = ?, contact_person = ?, phone = ?, email = ?, address = ?, notes = ? WHERE id = ?').run(
    cleanName,
    (body.contact_person ?? existing.contact_person).trim(),
    (body.phone ?? existing.phone).trim(),
    (body.email ?? existing.email).trim(),
    (body.address ?? existing.address).trim(),
    (body.notes ?? existing.notes).trim(),
    id
  );

  const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  recordAuditLog({
    user: req.user,
    action: 'UPDATE',
    entityType: 'supplier',
    entityId: id,
    summary: `Updated supplier: ${cleanName}`,
    details: { before: existing, after: updated },
  });
  res.json(updated);
});

apiRouter.delete('/suppliers/:id', authenticate, requirePermission('purchases'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as { id: number; name: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Supplier not found.' });
    return;
  }
  const count = (db.prepare('SELECT COUNT(*) as c FROM purchases WHERE supplier_id = ?').get(id) as { c: number }).c;
  if (count > 0) {
    res.status(409).json({ error: `Cannot delete ${existing.name} because ${count} purchases are linked to it.` });
    return;
  }
  db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
  recordAuditLog({
    user: req.user,
    action: 'DELETE',
    entityType: 'supplier',
    entityId: id,
    summary: `Deleted supplier: ${existing.name}`,
    details: existing,
  });
  res.json({ success: true });
});

// Purchases CRUD
apiRouter.get('/purchases', authenticate, requirePermission('purchases'), (req: AuthenticatedRequest, res: Response) => {
  const { clause, params } = getAllowedProjectsClause(req, 'pu.project_id');
  const conditions = [clause];
  const queryParams: unknown[] = [...params];

  if (req.query.projectId && req.query.projectId !== 'all') {
    const pid = Number(req.query.projectId);
    if (!isProjectAllowed(req.user!, pid)) {
      res.status(403).json({ error: 'Access denied for selected project.' });
      return;
    }
    conditions.push('pu.project_id = ?');
    queryParams.push(pid);
  }
  if (req.query.supplierId && req.query.supplierId !== 'all') {
    conditions.push('pu.supplier_id = ?');
    queryParams.push(Number(req.query.supplierId));
  }
  if (req.query.from) {
    conditions.push('pu.purchase_date >= ?');
    queryParams.push(String(req.query.from));
  }
  if (req.query.to) {
    conditions.push('pu.purchase_date <= ?');
    queryParams.push(String(req.query.to));
  }
  if (req.query.paymentStatus && req.query.paymentStatus !== 'All') {
    conditions.push('pu.payment_status = ?');
    queryParams.push(String(req.query.paymentStatus));
  }
  if (req.query.currency && req.query.currency !== 'All') {
    conditions.push('pu.currency = ?');
    queryParams.push(normalizeCurrency(req.query.currency));
  }
  if (req.query.search) {
    const term = `%${String(req.query.search).trim().toLowerCase()}%`;
    conditions.push(
      '(lower(pu.item_description) LIKE ? OR lower(pu.invoice_number) LIKE ? OR lower(s.name) LIKE ? OR lower(p.project_code) LIKE ?)'
    );
    queryParams.push(term, term, term, term);
  }

  const rows = db
    .prepare(
      `SELECT pu.*, s.name as supplier_name, p.project_code, p.project_name, u.full_name as created_by_name
       FROM purchases pu
       JOIN suppliers s ON s.id = pu.supplier_id
       JOIN projects p ON p.id = pu.project_id
       LEFT JOIN users u ON u.id = pu.created_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY pu.purchase_date DESC, pu.id DESC`
    )
    .all(...queryParams) as Array<{
    currency?: string;
    original_unit_price?: number | null;
    original_total_amount?: number | null;
    unit_price: number;
    total_amount: number;
    consumed_amount?: number | null;
  }>;

  res.json(rows.map(decoratePurchaseRow));
});

apiRouter.post('/purchases', authenticate, requirePermission('purchases'), (req: AuthenticatedRequest, res: Response) => {
  const {
    purchase_date,
    supplier_id,
    project_id,
    item_description,
    quantity,
    unit_label,
    currency,
    unit_price,
    consumed_amount,
    payment_status,
    payment_method,
    invoice_number,
    notes,
  } = req.body as {
    purchase_date?: string;
    supplier_id?: number;
    project_id?: number;
    item_description?: string;
    quantity?: number;
    unit_label?: string;
    currency?: string;
    unit_price?: number;
    consumed_amount?: number | null;
    payment_status?: 'Paid' | 'Pending' | 'Partial';
    payment_method?: string;
    invoice_number?: string;
    notes?: string;
  };

  const cleanDate = normalizeDateInput(purchase_date);
  const sid = Number(supplier_id);
  const pid = Number(project_id);
  const qty = Number(quantity);
  const enteredUnitPrice = Number(unit_price);
  const cleanCurrency = normalizeCurrency(currency);
  const exchangeRate = getExchangeRate();

  if (!cleanDate || !Number.isFinite(sid) || !Number.isFinite(pid) || !item_description?.trim() || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(enteredUnitPrice) || enteredUnitPrice < 0) {
    res.status(400).json({ error: 'Date, supplier, project, item description, positive quantity, and valid unit price are required.' });
    return;
  }
  if (!isProjectAllowed(req.user!, pid)) {
    res.status(403).json({ error: 'Not authorized to record purchases for this project.' });
    return;
  }

  const supplier = db.prepare('SELECT id, name FROM suppliers WHERE id = ?').get(sid) as { id: number; name: string } | undefined;
  const project = db.prepare('SELECT id, project_code FROM projects WHERE id = ?').get(pid) as { id: number; project_code: string } | undefined;
  if (!supplier || !project) {
    res.status(404).json({ error: 'Valid supplier and project must be selected.' });
    return;
  }

  const cleanInvoice = (invoice_number || '').trim();
  const normInvoice = normalizeRefNumber(cleanInvoice);
  if (normInvoice) {
    const dupPurchase = db
      .prepare('SELECT id, item_description FROM purchases WHERE project_id = ? AND supplier_id = ? AND upper(trim(invoice_number)) = ?')
      .get(pid, sid, normInvoice) as { id: number; item_description: string } | undefined;
    if (dupPurchase) {
      res.status(409).json({
        error: `Purchase invoice "${cleanInvoice}" already exists for ${supplier.name} on ${project.project_code} (${dupPurchase.item_description}).`,
      });
      return;
    }
    const overlapExpense = db
      .prepare(
        "SELECT id, description FROM expenses WHERE project_id = ? AND lower(expense_type) IN ('material purchases', 'tools & equipment purchases') AND upper(trim(reference_number)) = ?"
      )
      .get(pid, normInvoice) as { id: number; description: string } | undefined;
    if (overlapExpense) {
      res.status(409).json({
        error: `Invoice "${cleanInvoice}" is already recorded as a Material Expense (${overlapExpense.description}) on ${project.project_code}. Remove the duplicate expense or use a distinct invoice number.`,
      });
      return;
    }
  }

  const originalTotalAmount = Number((qty * enteredUnitPrice).toFixed(2));
  const usdUnitPrice = cleanCurrency === 'SH.' ? Number((enteredUnitPrice / exchangeRate).toFixed(4)) : Number(enteredUnitPrice.toFixed(2));
  const usdTotalAmount = cleanCurrency === 'SH.' ? Number((originalTotalAmount / exchangeRate).toFixed(2)) : originalTotalAmount;

  let storedConsumedUsd: number | null = null;
  if (consumed_amount !== null && consumed_amount !== undefined && String(consumed_amount) !== '') {
    const numConsumed = Number(consumed_amount);
    if (!Number.isFinite(numConsumed) || numConsumed < 0 || numConsumed > usdTotalAmount + 0.01) {
      res.status(400).json({ error: `Consumed amount (USD) must be between $0.00 and $${usdTotalAmount.toFixed(2)}.` });
      return;
    }
    storedConsumedUsd = roundMoney(Math.min(usdTotalAmount, numConsumed));
  }

  const result = db
    .prepare(
      `INSERT INTO purchases (
        purchase_date, supplier_id, project_id, item_description, quantity, unit_label,
        currency, original_unit_price, original_total_amount, unit_price, total_amount, consumed_amount,
        payment_status, payment_method, invoice_number, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      cleanDate,
      sid,
      pid,
      item_description.trim(),
      qty,
      (unit_label || 'Units').trim(),
      cleanCurrency,
      enteredUnitPrice,
      originalTotalAmount,
      usdUnitPrice,
      usdTotalAmount,
      storedConsumedUsd,
      payment_status || 'Paid',
      (payment_method || 'Bank Transfer').trim(),
      cleanInvoice,
      (notes || '').trim(),
      req.user!.id
    );

  const created = db
    .prepare(
      `SELECT pu.*, s.name as supplier_name, p.project_code, p.project_name, u.full_name as created_by_name
       FROM purchases pu
       JOIN suppliers s ON s.id = pu.supplier_id
       JOIN projects p ON p.id = pu.project_id
       LEFT JOIN users u ON u.id = pu.created_by
       WHERE pu.id = ?`
    )
    .get(Number(result.lastInsertRowid)) as {
    currency?: string;
    original_unit_price?: number | null;
    original_total_amount?: number | null;
    unit_price: number;
    total_amount: number;
    consumed_amount?: number | null;
  };

  const decorated = decoratePurchaseRow(created);

  recordAuditLog({
    user: req.user,
    action: 'CREATE',
    entityType: 'purchase',
    entityId: Number(result.lastInsertRowid),
    summary: `Recorded purchase $${usdTotalAmount.toFixed(2)} (${cleanCurrency}) from ${supplier.name} for ${project.project_code}: ${item_description.trim()}`,
    details: decorated,
  });

  res.status(201).json(decorated);
});

apiRouter.put('/purchases/:id', authenticate, requirePermission('purchases'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id) as
    | {
        id: number;
        purchase_date: string;
        supplier_id: number;
        project_id: number;
        item_description: string;
        quantity: number;
        unit_label: string;
        currency: string;
        original_unit_price: number | null;
        original_total_amount: number | null;
        unit_price: number;
        total_amount: number;
        consumed_amount: number | null;
        payment_status: string;
        payment_method: string;
        invoice_number: string;
        notes: string;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Purchase record not found.' });
    return;
  }
  if (!isProjectAllowed(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Access denied for this purchase.' });
    return;
  }

  const body = req.body as Partial<typeof existing>;
  const cleanDate = normalizeDateInput(body.purchase_date ?? existing.purchase_date);
  const sid = Number(body.supplier_id ?? existing.supplier_id);
  const pid = Number(body.project_id ?? existing.project_id);
  const qty = Number(body.quantity ?? existing.quantity);
  const cleanCurrency = normalizeCurrency(body.currency ?? existing.currency);
  const enteredUnitPrice = Number(body.unit_price ?? existing.original_unit_price ?? existing.unit_price);
  const exchangeRate = getExchangeRate();

  if (!cleanDate || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(enteredUnitPrice) || enteredUnitPrice < 0) {
    res.status(400).json({ error: 'Valid date, positive quantity, and non-negative unit price are required.' });
    return;
  }
  if (!isProjectAllowed(req.user!, pid)) {
    res.status(403).json({ error: 'Target project is not permitted.' });
    return;
  }

  const cleanInvoice = (body.invoice_number ?? existing.invoice_number).trim();
  const normInvoice = normalizeRefNumber(cleanInvoice);
  if (normInvoice) {
    const dupPurchase = db
      .prepare('SELECT id, item_description FROM purchases WHERE project_id = ? AND supplier_id = ? AND upper(trim(invoice_number)) = ? AND id != ?')
      .get(pid, sid, normInvoice, id) as { id: number; item_description: string } | undefined;
    if (dupPurchase) {
      res.status(409).json({
        error: `Purchase invoice "${cleanInvoice}" already exists for this supplier & project (${dupPurchase.item_description}).`,
      });
      return;
    }
    const overlapExpense = db
      .prepare(
        "SELECT id, description FROM expenses WHERE project_id = ? AND lower(expense_type) IN ('material purchases', 'tools & equipment purchases') AND upper(trim(reference_number)) = ?"
      )
      .get(pid, normInvoice) as { id: number; description: string } | undefined;
    if (overlapExpense) {
      res.status(409).json({
        error: `Invoice "${cleanInvoice}" matches an existing Material Expense (${overlapExpense.description}) on this project.`,
      });
      return;
    }
  }

  const originalTotalAmount = Number((qty * enteredUnitPrice).toFixed(2));
  const usdUnitPrice = cleanCurrency === 'SH.' ? Number((enteredUnitPrice / exchangeRate).toFixed(4)) : Number(enteredUnitPrice.toFixed(2));
  const usdTotalAmount = cleanCurrency === 'SH.' ? Number((originalTotalAmount / exchangeRate).toFixed(2)) : originalTotalAmount;

  let storedConsumedUsd: number | null = existing.consumed_amount;
  if (body.consumed_amount !== undefined) {
    if (body.consumed_amount === null || String(body.consumed_amount) === '') {
      storedConsumedUsd = null;
    } else {
      const numConsumed = Number(body.consumed_amount);
      if (!Number.isFinite(numConsumed) || numConsumed < 0 || numConsumed > usdTotalAmount + 0.01) {
        res.status(400).json({ error: `Consumed amount (USD) must be between $0.00 and $${usdTotalAmount.toFixed(2)}.` });
        return;
      }
      storedConsumedUsd = roundMoney(Math.min(usdTotalAmount, numConsumed));
    }
  } else if (storedConsumedUsd !== null && storedConsumedUsd > usdTotalAmount) {
    storedConsumedUsd = usdTotalAmount;
  }

  db.prepare(
    `UPDATE purchases SET
      purchase_date = ?, supplier_id = ?, project_id = ?, item_description = ?,
      quantity = ?, unit_label = ?, currency = ?, original_unit_price = ?, original_total_amount = ?,
      unit_price = ?, total_amount = ?, consumed_amount = ?, payment_status = ?, payment_method = ?, invoice_number = ?, notes = ?,
      updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    cleanDate,
    sid,
    pid,
    (body.item_description ?? existing.item_description).trim(),
    qty,
    (body.unit_label ?? existing.unit_label).trim(),
    cleanCurrency,
    enteredUnitPrice,
    originalTotalAmount,
    usdUnitPrice,
    usdTotalAmount,
    storedConsumedUsd,
    body.payment_status ?? existing.payment_status,
    (body.payment_method ?? existing.payment_method).trim(),
    cleanInvoice,
    (body.notes ?? existing.notes).trim(),
    id
  );

  const updated = db
    .prepare(
      `SELECT pu.*, s.name as supplier_name, p.project_code, p.project_name, u.full_name as created_by_name
       FROM purchases pu
       JOIN suppliers s ON s.id = pu.supplier_id
       JOIN projects p ON p.id = pu.project_id
       LEFT JOIN users u ON u.id = pu.created_by
       WHERE pu.id = ?`
    )
    .get(id) as {
    currency?: string;
    original_unit_price?: number | null;
    original_total_amount?: number | null;
    unit_price: number;
    total_amount: number;
    consumed_amount?: number | null;
  };

  const decorated = decoratePurchaseRow(updated);

  recordAuditLog({
    user: req.user,
    action: 'UPDATE',
    entityType: 'purchase',
    entityId: id,
    summary: `Updated purchase #${id} ($${existing.total_amount.toFixed(2)} -> $${usdTotalAmount.toFixed(2)})`,
    details: { before: existing, after: decorated },
  });

  res.json(decorated);
});

apiRouter.delete('/purchases/:id', authenticate, requirePermission('purchases'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare(
      `SELECT pu.*, s.name as supplier_name, p.project_code
       FROM purchases pu
       JOIN suppliers s ON s.id = pu.supplier_id
       JOIN projects p ON p.id = pu.project_id
       WHERE pu.id = ?`
    )
    .get(id) as
    | { id: number; project_id: number; project_code: string; supplier_name: string; item_description: string; total_amount: number }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Purchase record not found.' });
    return;
  }
  if (!isProjectAllowed(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Access denied for this purchase.' });
    return;
  }

  db.prepare('DELETE FROM purchases WHERE id = ?').run(id);
  recordAuditLog({
    user: req.user,
    action: 'DELETE',
    entityType: 'purchase',
    entityId: id,
    summary: `Deleted purchase $${existing.total_amount.toFixed(2)} (${existing.item_description}) on ${existing.project_code}`,
    details: existing,
  });

  res.json({ success: true });
});

// Quotations (Live linked to Projects + Expenses + Purchases)
apiRouter.get('/quotations', authenticate, requirePermission('quotations'), (req: AuthenticatedRequest, res: Response) => {
  const { clause, params } = getAllowedProjectsClause(req, 'id');
  const search = String(req.query.search || '').trim().toLowerCase();
  const status = String(req.query.status || '').trim();

  let projects = db.prepare(`SELECT * FROM projects WHERE ${clause} ORDER BY project_code ASC`).all(...params) as ProjectRow[];
  if (search) {
    projects = projects.filter(
      (p) =>
        p.project_code.toLowerCase().includes(search) ||
        p.project_name.toLowerCase().includes(search) ||
        p.client_name.toLowerCase().includes(search)
    );
  }
  if (status && status !== 'All') {
    projects = projects.filter((p) => p.status === status);
  }

  res.json(projects.map((p) => buildProjectFinancials(p)));
});

apiRouter.get('/quotations/:projectId', authenticate, requirePermission('quotations'), (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.params.projectId);
  if (!Number.isFinite(projectId)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  if (!isProjectAllowed(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied for this project quotation.' });
    return;
  }

  const projectRow = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as ProjectRow | undefined;
  if (!projectRow) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const project = buildProjectFinancials(projectRow);
  const company = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
  const exchangeRate = getExchangeRate();

  const expensesRaw = db
    .prepare(
      `SELECT id, expense_date as date, description, currency, original_amount, amount, payment_method, reference_number, 'Expense' as source_type
       FROM expenses WHERE project_id = ?`
    )
    .all(projectId) as Array<{
    id: number;
    date: string;
    description: string;
    currency: string;
    original_amount: number | null;
    amount: number;
    payment_method: string;
    reference_number: string;
    source_type: 'Expense';
  }>;

  const expenses = expensesRaw.map((e) => {
    const currency = normalizeCurrency(e.currency);
    const orig = e.original_amount !== null && e.original_amount !== undefined ? Number(e.original_amount) : Number(e.amount);
    return {
      id: e.id,
      date: e.date,
      description: e.description,
      currency,
      sh_amount: currency === 'SH.' ? orig : null,
      usd_amount: Number(e.amount),
      amount: Number(e.amount),
      payment_method: e.payment_method,
      reference_number: e.reference_number,
      source_type: e.source_type,
    };
  });

  const purchasesRaw = db
    .prepare(
      `SELECT pu.id, pu.purchase_date as date,
              pu.item_description || ' (' || pu.quantity || ' ' || pu.unit_label || ' · ' || s.name || ')' as description,
              pu.currency, pu.original_total_amount, pu.total_amount as amount, pu.payment_method, pu.invoice_number as reference_number, 'Purchase' as source_type
       FROM purchases pu
       JOIN suppliers s ON s.id = pu.supplier_id
       WHERE pu.project_id = ?`
    )
    .all(projectId) as Array<{
    id: number;
    date: string;
    description: string;
    currency: string;
    original_total_amount: number | null;
    amount: number;
    payment_method: string;
    reference_number: string;
    source_type: 'Purchase';
  }>;

  const purchases = purchasesRaw.map((p) => {
    const currency = normalizeCurrency(p.currency);
    const orig = p.original_total_amount !== null && p.original_total_amount !== undefined ? Number(p.original_total_amount) : Number(p.amount);
    return {
      id: p.id,
      date: p.date,
      description: p.description,
      currency,
      sh_amount: currency === 'SH.' ? orig : null,
      usd_amount: Number(p.amount),
      amount: Number(p.amount),
      payment_method: p.payment_method,
      reference_number: p.reference_number,
      source_type: p.source_type,
    };
  });

  const items = [...expenses, ...purchases].sort((a, b) => a.date.localeCompare(b.date));

  res.json({
    company,
    exchangeRate,
    project,
    documentDate: new Date().toISOString().slice(0, 10),
    preparedBy: req.user!.full_name,
    items,
  });
});

// Reports
apiRouter.get('/reports/project-financial', authenticate, requirePermission('reports'), (req: AuthenticatedRequest, res: Response) => {
  const projectId = Number(req.query.projectId);
  const from = req.query.from ? normalizeDateInput(String(req.query.from)) ?? undefined : undefined;
  const to = req.query.to ? normalizeDateInput(String(req.query.to)) ?? undefined : undefined;

  if (!Number.isFinite(projectId)) {
    res.status(400).json({ error: 'Please select a valid project.' });
    return;
  }
  if (!isProjectAllowed(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied for this project.' });
    return;
  }

  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as ProjectRow | undefined;
  if (!row) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const exchangeRate = getExchangeRate();

  const expCond = ['project_id = ?'];
  const expParams: unknown[] = [projectId];
  if (from) {
    expCond.push('expense_date >= ?');
    expParams.push(from);
  }
  if (to) {
    expCond.push('expense_date <= ?');
    expParams.push(to);
  }

  const expensesRaw = db
    .prepare(
      `SELECT id, expense_date as date, 'Expense' as category, expense_type, description, payment_method, reference_number as reference, currency, original_amount, amount
       FROM expenses WHERE ${expCond.join(' AND ')}`
    )
    .all(...expParams) as Array<{
    id: number;
    date: string;
    category: string;
    expense_type: string;
    description: string;
    payment_method: string;
    reference: string;
    currency: string;
    original_amount: number | null;
    amount: number;
  }>;

  const expenses = expensesRaw.map((e) => {
    const currency = normalizeCurrency(e.currency);
    const orig = e.original_amount !== null && e.original_amount !== undefined ? Number(e.original_amount) : Number(e.amount);
    return {
      ...e,
      currency,
      sh_amount: currency === 'SH.' ? orig : null,
      usd_amount: Number(e.amount),
    };
  });

  const purCond = ['pu.project_id = ?'];
  const purParams: unknown[] = [projectId];
  if (from) {
    purCond.push('pu.purchase_date >= ?');
    purParams.push(from);
  }
  if (to) {
    purCond.push('pu.purchase_date <= ?');
    purParams.push(to);
  }

  const purchasesRaw = db
    .prepare(
      `SELECT pu.id, pu.purchase_date as date, 'Purchase' as category,
              pu.item_description || ' — ' || s.name || ' (' || pu.quantity || ' ' || pu.unit_label || ')' as description,
              pu.payment_method, pu.invoice_number as reference, pu.currency, pu.original_total_amount, pu.total_amount as amount
       FROM purchases pu
       JOIN suppliers s ON s.id = pu.supplier_id
       WHERE ${purCond.join(' AND ')}`
    )
    .all(...purParams) as Array<{
    id: number;
    date: string;
    category: string;
    description: string;
    payment_method: string;
    reference: string;
    currency: string;
    original_total_amount: number | null;
    amount: number;
  }>;

  const purchases = purchasesRaw.map((p) => {
    const currency = normalizeCurrency(p.currency);
    const orig = p.original_total_amount !== null && p.original_total_amount !== undefined ? Number(p.original_total_amount) : Number(p.amount);
    return {
      ...p,
      currency,
      sh_amount: currency === 'SH.' ? orig : null,
      usd_amount: Number(p.amount),
    };
  });

  const transactions = [...expenses, ...purchases].sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
  );

  res.json({
    exchangeRate,
    project: buildProjectFinancials(row, { from, to }),
    transactions,
  });
});

apiRouter.get('/reports/daily-expenses', authenticate, requirePermission('reports'), (req: AuthenticatedRequest, res: Response) => {
  const { clause, params } = getAllowedProjectsClause(req, 'e.project_id');
  const conditions = [clause];
  const queryParams: unknown[] = [...params];

  if (req.query.from) {
    conditions.push('e.expense_date >= ?');
    queryParams.push(String(req.query.from));
  }
  if (req.query.to) {
    conditions.push('e.expense_date <= ?');
    queryParams.push(String(req.query.to));
  }
  if (req.query.projectId && req.query.projectId !== 'all') {
    const pid = Number(req.query.projectId);
    if (!isProjectAllowed(req.user!, pid)) {
      res.status(403).json({ error: 'Access denied for selected project.' });
      return;
    }
    conditions.push('e.project_id = ?');
    queryParams.push(pid);
  }

  const exchangeRate = getExchangeRate();
  const rowsRaw = db
    .prepare(
      `SELECT e.*, p.project_code, p.project_name
       FROM expenses e
       JOIN projects p ON p.id = e.project_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.expense_date ASC, e.id ASC`
    )
    .all(...queryParams) as Array<{ currency?: string; original_amount?: number | null; amount: number }>;

  const rows = rowsRaw.map(decorateExpenseRow);
  const totalAmount = rows.reduce((sum, r) => sum + Number(r.usd_amount || 0), 0);

  res.json({
    exchangeRate,
    rows,
    totalAmount,
    count: rows.length,
  });
});

apiRouter.get('/reports/supplier-purchases', authenticate, requirePermission('reports'), (req: AuthenticatedRequest, res: Response) => {
  const { clause, params } = getAllowedProjectsClause(req, 'pu.project_id');
  const conditions = [clause];
  const queryParams: unknown[] = [...params];

  if (req.query.from) {
    conditions.push('pu.purchase_date >= ?');
    queryParams.push(String(req.query.from));
  }
  if (req.query.to) {
    conditions.push('pu.purchase_date <= ?');
    queryParams.push(String(req.query.to));
  }
  if (req.query.projectId && req.query.projectId !== 'all') {
    const pid = Number(req.query.projectId);
    if (!isProjectAllowed(req.user!, pid)) {
      res.status(403).json({ error: 'Access denied for selected project.' });
      return;
    }
    conditions.push('pu.project_id = ?');
    queryParams.push(pid);
  }
  if (req.query.supplierId && req.query.supplierId !== 'all') {
    conditions.push('pu.supplier_id = ?');
    queryParams.push(Number(req.query.supplierId));
  }

  const exchangeRate = getExchangeRate();
  const rowsRaw = db
    .prepare(
      `SELECT pu.*, s.name as supplier_name, p.project_code, p.project_name
       FROM purchases pu
       JOIN suppliers s ON s.id = pu.supplier_id
       JOIN projects p ON p.id = pu.project_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY pu.purchase_date ASC, pu.id ASC`
    )
    .all(...queryParams) as Array<{
    currency?: string;
    original_unit_price?: number | null;
    original_total_amount?: number | null;
    unit_price: number;
    total_amount: number;
  }>;

  const rows = rowsRaw.map(decoratePurchaseRow);
  const totalAmount = rows.reduce((sum, r) => sum + Number(r.usd_amount || 0), 0);

  res.json({
    exchangeRate,
    rows,
    totalAmount,
    count: rows.length,
  });
});

apiRouter.get('/reports/all-projects', authenticate, requirePermission('reports'), (req: AuthenticatedRequest, res: Response) => {
  const { clause, params } = getAllowedProjectsClause(req, 'id');
  const status = String(req.query.status || '').trim();
  const from = req.query.from ? normalizeDateInput(String(req.query.from)) ?? undefined : undefined;
  const to = req.query.to ? normalizeDateInput(String(req.query.to)) ?? undefined : undefined;
  const exchangeRate = getExchangeRate();
  let rows = db.prepare(`SELECT * FROM projects WHERE ${clause} ORDER BY project_code ASC`).all(...params) as ProjectRow[];
  if (status && status !== 'All') {
    rows = rows.filter((p) => p.status === status);
  }

  const projects = rows.map((p) => buildProjectFinancials(p, { from, to }));
  const totalBudget = roundMoney(projects.reduce((s, p) => s + Number(p.project_budget || 0), 0));
  const contractAmount = roundMoney(projects.reduce((s, p) => s + Number(p.contract_amount || 0), 0));
  const totalCost = roundMoney(projects.reduce((s, p) => s + p.total_project_cost, 0));
  const hasFinancialData = contractAmount > 0 || totalBudget > 0 || projects.some((p) => p.has_financial_data);
  const recognizedRevenue = roundMoney(projects.reduce((s, p) => s + p.recognized_revenue, 0));
  const directCosts = roundMoney(projects.reduce((s, p) => s + p.direct_project_costs, 0));
  const operatingExpenses = roundMoney(projects.reduce((s, p) => s + p.operating_expenses, 0));
  const grossProfit = hasFinancialData ? roundMoney(contractAmount - directCosts) : 0;
  const netProfit = hasFinancialData ? roundMoney(contractAmount - totalCost) : 0;

  const totals = {
    contractAmount,
    recognizedRevenue,
    projectBudget: totalBudget,
    totalExpenses: roundMoney(projects.reduce((s, p) => s + p.total_expenses, 0)),
    directExpenses: roundMoney(projects.reduce((s, p) => s + p.direct_expenses, 0)),
    operatingExpenses,
    totalPurchases: roundMoney(projects.reduce((s, p) => s + p.total_purchases, 0)),
    materialsConsumed: roundMoney(projects.reduce((s, p) => s + p.materials_consumed, 0)),
    directCosts,
    grossProfit,
    netProfit,
    totalCost,
    remainingBudget: roundMoney(totalBudget - totalCost),
    hasFinancialData,
  };

  res.json({ exchangeRate, projects, totals });
});

apiRouter.get('/reports/profit-loss', authenticate, requirePermission('reports'), (req: AuthenticatedRequest, res: Response) => {
  const from = req.query.from ? normalizeDateInput(String(req.query.from)) ?? undefined : undefined;
  const to = req.query.to ? normalizeDateInput(String(req.query.to)) ?? undefined : undefined;
  const projectIdFilterRaw = req.query.projectId ? String(req.query.projectId).trim() : 'all';

  const { clause, params } = getAllowedProjectsClause(req, 'id');
  let projectRows = db.prepare(`SELECT * FROM projects WHERE ${clause} ORDER BY project_code ASC`).all(...params) as ProjectRow[];

  if (projectIdFilterRaw && projectIdFilterRaw !== 'all') {
    const pid = Number(projectIdFilterRaw);
    if (!Number.isFinite(pid)) {
      res.status(400).json({ error: 'Invalid project filter.' });
      return;
    }
    if (!isProjectAllowed(req.user!, pid)) {
      res.status(403).json({ error: 'Access denied for selected project.' });
      return;
    }
    projectRows = projectRows.filter((p) => p.id === pid);
  }

  const exchangeRate = getExchangeRate();
  const projects = projectRows.map((p) => buildProjectFinancials(p, { from, to }));
  const projectIds = projects.map((p) => p.id);

  const directCategoryTotals = new Map<string, number>();
  const operatingCategoryTotals = new Map<string, number>();
  let materialsConsumedTotal = 0;
  let totalPurchasesTotal = 0;

  if (projectIds.length > 0) {
    const placeholders = projectIds.map(() => '?').join(',');
    const allPurchaseInvoiceRows = db
      .prepare(`SELECT project_id, invoice_number FROM purchases WHERE project_id IN (${placeholders}) AND trim(COALESCE(invoice_number, '')) != ''`)
      .all(...projectIds) as Array<{ project_id: number; invoice_number: string }>;
    const purInvoicesByProject = new Map<number, Set<string>>();
    for (const r of allPurchaseInvoiceRows) {
      let s = purInvoicesByProject.get(r.project_id);
      if (!s) {
        s = new Set<string>();
        purInvoicesByProject.set(r.project_id, s);
      }
      const norm = normalizeRefNumber(r.invoice_number);
      if (norm) s.add(norm);
    }

    const expCond = [`project_id IN (${placeholders})`];
    const expParams: unknown[] = [...projectIds];
    if (from) {
      expCond.push('expense_date >= ?');
      expParams.push(from);
    }
    if (to) {
      expCond.push('expense_date <= ?');
      expParams.push(to);
    }

    const expRows = db
      .prepare(`SELECT project_id, expense_type, amount, reference_number FROM expenses WHERE ${expCond.join(' AND ')}`)
      .all(...expParams) as Array<{ project_id: number; expense_type: string; amount: number; reference_number: string }>;

    for (const exp of expRows) {
      const normRef = normalizeRefNumber(exp.reference_number);
      if (isPurchaseOverlapExpenseType(exp.expense_type) && normRef && purInvoicesByProject.get(exp.project_id)?.has(normRef)) {
        continue;
      }
      const label = normalizeExpenseType(exp.expense_type);
      const amt = Number(exp.amount || 0);
      if (isOperatingExpenseType(label)) {
        operatingCategoryTotals.set(label, roundMoney((operatingCategoryTotals.get(label) || 0) + amt));
      } else {
        directCategoryTotals.set(label, roundMoney((directCategoryTotals.get(label) || 0) + amt));
      }
    }

    materialsConsumedTotal = roundMoney(projects.reduce((s, p) => s + p.materials_consumed, 0));
    totalPurchasesTotal = roundMoney(projects.reduce((s, p) => s + p.total_purchases, 0));
  }

  const recognizedRevenue = roundMoney(projects.reduce((s, p) => s + p.recognized_revenue, 0));
  const pendingRevenue = roundMoney(projects.reduce((s, p) => s + (p.pending_revenue || 0), 0));
  const totalExpenses = roundMoney(projects.reduce((s, p) => s + p.total_expenses, 0));
  const directExpenses = roundMoney(projects.reduce((s, p) => s + p.direct_expenses, 0));
  const directProjectCosts = roundMoney(directExpenses + materialsConsumedTotal);
  const operatingExpenses = roundMoney(projects.reduce((s, p) => s + p.operating_expenses, 0));
  const actualProjectCosts = roundMoney(directProjectCosts + operatingExpenses);
  const totalProjectCost = roundMoney(totalExpenses + totalPurchasesTotal);
  const totalBudget = roundMoney(projects.reduce((s, p) => s + Number(p.project_budget || 0), 0));
  const remainingBudget = roundMoney(totalBudget - totalProjectCost);
  const contractAmount = roundMoney(projects.reduce((s, p) => s + Number(p.contract_amount || 0), 0));
  const hasFinancialData = contractAmount > 0 || totalBudget > 0 || projects.some((p) => p.has_financial_data);
  const grossProfit = hasFinancialData ? roundMoney(contractAmount - directProjectCosts) : 0;
  const netProfit = hasFinancialData ? roundMoney(contractAmount - totalProjectCost) : 0;
  const deduplicatedCount = projects.reduce((s, p) => s + (p.deduplicated_expense_count || 0), 0);
  const deduplicatedAmount = roundMoney(projects.reduce((s, p) => s + (p.deduplicated_expense_amount || 0), 0));

  const directCostBreakdown = [
    ...(materialsConsumedTotal > 0 ? [{ category: 'Material Purchases Consumed (Supplier Orders)', amount: materialsConsumedTotal }] : []),
    ...Array.from(directCategoryTotals.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([category, amount]) => ({ category, amount })),
  ];

  const operatingExpenseBreakdown = Array.from(operatingCategoryTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([category, amount]) => ({ category, amount }));

  res.json({
    exchangeRate,
    hasFinancialData,
    summary: {
      contractAmount,
      recognizedRevenue,
      pendingRevenue,
      totalExpenses,
      directExpenses,
      materialsConsumed: materialsConsumedTotal,
      totalPurchases: totalPurchasesTotal,
      directProjectCosts,
      grossProfit,
      operatingExpenses,
      netProfit,
      projectBudget: totalBudget,
      actualProjectCosts: totalProjectCost,
      totalProjectCost,
      remainingBudget,
      deduplicatedCount,
      deduplicatedAmount,
    },
    directCostBreakdown,
    operatingExpenseBreakdown,
    projects,
  });
});

// Audit Logs
apiRouter.get('/audit-logs', authenticate, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const limit = Math.min(Number(req.query.limit || 100), 300);
  const rows = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit);
  res.json(rows);
});

// Users & Permissions (Admin only)
apiRouter.get('/users', authenticate, requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT id, full_name, username, email, role, permissions_json, is_active, created_at FROM users ORDER BY id ASC')
    .all() as Array<{
    id: number;
    full_name: string;
    username: string;
    email: string;
    role: 'admin' | 'accountant';
    permissions_json: string;
    is_active: number;
    created_at: string;
  }>;

  res.json(
    rows.map((u) => ({
      id: u.id,
      full_name: u.full_name,
      username: u.username,
      email: u.email,
      role: u.role,
      permissions: parsePermissions(u.permissions_json, u.role),
      is_active: Boolean(u.is_active),
      created_at: u.created_at,
    }))
  );
});

apiRouter.post('/users', authenticate, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const { full_name, username, email, password, role, permissions } = req.body as {
    full_name?: string;
    username?: string;
    email?: string;
    password?: string;
    role?: 'admin' | 'accountant';
    permissions?: UserPermissions;
  };

  if (!full_name?.trim() || !username?.trim() || !email?.trim() || !password || password.length < 6) {
    res.status(400).json({ error: 'Full name, username, email, and password (min 6 characters) are required.' });
    return;
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanUser = username.trim().toLowerCase();
  const duplicate = db
    .prepare('SELECT id FROM users WHERE lower(email) = ? OR lower(username) = ?')
    .get(cleanEmail, cleanUser);
  if (duplicate) {
    res.status(409).json({ error: 'Email or username already exists.' });
    return;
  }

  const assignedRole = role === 'admin' ? 'admin' : 'accountant';
  const resolvedPerms =
    assignedRole === 'admin'
      ? DEFAULT_ADMIN_PERMISSIONS
      : { ...DEFAULT_ACCOUNTANT_PERMISSIONS, ...(permissions || {}) };

  const hash = bcrypt.hashSync(password, 10);
  const result = db
    .prepare(
      `INSERT INTO users (full_name, username, email, password_hash, role, permissions_json, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    )
    .run(full_name.trim(), cleanUser, cleanEmail, hash, assignedRole, JSON.stringify(resolvedPerms));

  recordAuditLog({
    user: req.user,
    action: 'CREATE',
    entityType: 'user',
    entityId: Number(result.lastInsertRowid),
    summary: `Created ${assignedRole} user: ${full_name.trim()} (${cleanEmail})`,
    details: { username: cleanUser, email: cleanEmail, role: assignedRole },
  });

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    full_name: full_name.trim(),
    username: cleanUser,
    email: cleanEmail,
    role: assignedRole,
    permissions: resolvedPerms,
    is_active: true,
  });
});

apiRouter.put('/users/:id', authenticate, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
    | {
        id: number;
        full_name: string;
        username: string;
        email: string;
        role: 'admin' | 'accountant';
        permissions_json: string;
        is_active: number;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const body = req.body as {
    full_name?: string;
    username?: string;
    email?: string;
    role?: 'admin' | 'accountant';
    permissions?: UserPermissions;
    is_active?: boolean;
  };

  if (id === req.user!.id && body.is_active === false) {
    res.status(400).json({ error: 'You cannot deactivate your own active admin account.' });
    return;
  }

  const nextRole = body.role === 'admin' ? 'admin' : body.role === 'accountant' ? 'accountant' : existing.role;
  const nextPerms =
    nextRole === 'admin'
      ? DEFAULT_ADMIN_PERMISSIONS
      : body.permissions ?? parsePermissions(existing.permissions_json, nextRole);

  const nextActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;

  db.prepare(
    `UPDATE users SET
      full_name = ?, username = ?, email = ?, role = ?, permissions_json = ?, is_active = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    (body.full_name ?? existing.full_name).trim(),
    (body.username ?? existing.username).trim().toLowerCase(),
    (body.email ?? existing.email).trim().toLowerCase(),
    nextRole,
    JSON.stringify(nextPerms),
    nextActive,
    id
  );

  recordAuditLog({
    user: req.user,
    action: 'UPDATE',
    entityType: 'user',
    entityId: id,
    summary: `Updated user permissions/profile for ${(body.full_name ?? existing.full_name).trim()}`,
    details: { role: nextRole, is_active: Boolean(nextActive), permissions: nextPerms },
  });

  res.json({
    id,
    full_name: (body.full_name ?? existing.full_name).trim(),
    username: (body.username ?? existing.username).trim().toLowerCase(),
    email: (body.email ?? existing.email).trim().toLowerCase(),
    role: nextRole,
    permissions: nextPerms,
    is_active: Boolean(nextActive),
  });
});

apiRouter.patch('/users/:id/password', authenticate, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const { password } = req.body as { password?: string };
  if (!password || password.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }
  const existing = db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(id) as { id: number; full_name: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(hash, id);

  recordAuditLog({
    user: req.user,
    action: 'UPDATE',
    entityType: 'user',
    entityId: id,
    summary: `Changed password for user ${existing.full_name}`,
    details: {},
  });

  res.json({ success: true });
});

apiRouter.delete('/users/:id', authenticate, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  if (id === req.user!.id) {
    res.status(400).json({ error: 'You cannot delete your own active account.' });
    return;
  }
  const existing = db.prepare('SELECT id, full_name, email FROM users WHERE id = ?').get(id) as
    | { id: number; full_name: string; email: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  recordAuditLog({
    user: req.user,
    action: 'DELETE',
    entityType: 'user',
    entityId: id,
    summary: `Deleted user ${existing.full_name} (${existing.email})`,
    details: existing,
  });
  res.json({ success: true });
});

// Company Settings
apiRouter.get('/settings', authenticate, (_req: AuthenticatedRequest, res: Response) => {
  const company = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
  res.json(company);
});

apiRouter.put('/settings', authenticate, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const existing = db.prepare('SELECT * FROM company_settings WHERE id = 1').get() as Record<string, unknown>;
  const body = req.body as Record<string, unknown>;

  const nextRate = body.exchange_rate !== undefined ? Number(body.exchange_rate) : Number(existing.exchange_rate || 8500);
  if (!Number.isFinite(nextRate) || nextRate <= 0) {
    res.status(400).json({ error: 'Exchange rate must be a positive number (e.g., 8500).' });
    return;
  }

  const updateSettingsTx = db.transaction(() => {
    db.prepare(
      `UPDATE company_settings SET
        company_name = ?, logo_url = ?, address = ?, phone = ?, email = ?,
        currency = ?, currency_symbol = ?, exchange_rate = ?, description = ?, report_header = ?,
        quotation_header = ?, footer_text = ?, signature_name = ?, signature_title = ?,
        updated_at = datetime('now')
       WHERE id = 1`
    ).run(
      String(body.company_name ?? existing.company_name).trim(),
      String(body.logo_url ?? existing.logo_url),
      String(body.address ?? existing.address).trim(),
      String(body.phone ?? existing.phone).trim(),
      String(body.email ?? existing.email).trim(),
      String(body.currency ?? existing.currency).trim() || 'USD',
      String(body.currency_symbol ?? existing.currency_symbol).trim() || '$',
      nextRate,
      String(body.description ?? existing.description).trim(),
      String(body.report_header ?? existing.report_header).trim(),
      String(body.quotation_header ?? existing.quotation_header).trim(),
      String(body.footer_text ?? existing.footer_text).trim(),
      String(body.signature_name ?? existing.signature_name).trim(),
      String(body.signature_title ?? existing.signature_title).trim()
    );

    // Recalculate USD amounts for all Somaliland Shilling (SH.) transactions using the unified exchange rate
    const shExpenses = db
      .prepare("SELECT id, COALESCE(original_amount, amount) as orig FROM expenses WHERE currency = 'SH.'")
      .all() as Array<{ id: number; orig: number }>;
    const updateExpStmt = db.prepare('UPDATE expenses SET amount = ? WHERE id = ?');
    for (const exp of shExpenses) {
      updateExpStmt.run(convertEntryToUsd(Number(exp.orig), 'SH.', nextRate), exp.id);
    }

    const shPurchases = db
      .prepare(
        "SELECT id, COALESCE(original_unit_price, unit_price) as orig_unit, COALESCE(original_total_amount, total_amount) as orig_total, total_amount, consumed_amount FROM purchases WHERE currency = 'SH.'"
      )
      .all() as Array<{ id: number; orig_unit: number; orig_total: number; total_amount: number; consumed_amount: number | null }>;
    const updatePurStmt = db.prepare('UPDATE purchases SET unit_price = ?, total_amount = ?, consumed_amount = ? WHERE id = ?');
    for (const pur of shPurchases) {
      const nextUsdUnit = Number((Number(pur.orig_unit) / nextRate).toFixed(4));
      const nextUsdTotal = convertEntryToUsd(Number(pur.orig_total), 'SH.', nextRate);
      let nextConsumed = pur.consumed_amount;
      if (nextConsumed !== null && pur.total_amount > 0) {
        nextConsumed = roundMoney(Math.min(nextUsdTotal, (nextConsumed / pur.total_amount) * nextUsdTotal));
      }
      updatePurStmt.run(nextUsdUnit, nextUsdTotal, nextConsumed, pur.id);
    }

    const shRevenues = db
      .prepare("SELECT id, COALESCE(original_amount, amount) as orig FROM project_revenues WHERE currency = 'SH.'")
      .all() as Array<{ id: number; orig: number }>;
    const updateRevStmt = db.prepare('UPDATE project_revenues SET amount = ? WHERE id = ?');
    for (const rev of shRevenues) {
      updateRevStmt.run(convertEntryToUsd(Number(rev.orig), 'SH.', nextRate), rev.id);
    }
  });

  updateSettingsTx();

  const updated = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
  recordAuditLog({
    user: req.user,
    action: 'UPDATE',
    entityType: 'settings',
    entityId: 1,
    summary: `Updated company settings & exchange rate (1 USD = ${nextRate} SH.)`,
    details: { company_name: (updated as Record<string, string>).company_name, exchange_rate: nextRate },
  });

  res.json(updated);
});

// Database Backup & Restore (Admin only)
apiRouter.get('/backup/summary', authenticate, requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  const counts = {
    projects: (db.prepare('SELECT COUNT(*) as c FROM projects').get() as { c: number }).c,
    expenses: (db.prepare('SELECT COUNT(*) as c FROM expenses').get() as { c: number }).c,
    purchases: (db.prepare('SELECT COUNT(*) as c FROM purchases').get() as { c: number }).c,
    revenues: (db.prepare('SELECT COUNT(*) as c FROM project_revenues').get() as { c: number }).c,
    suppliers: (db.prepare('SELECT COUNT(*) as c FROM suppliers').get() as { c: number }).c,
    users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
    audit_logs: (db.prepare('SELECT COUNT(*) as c FROM audit_logs').get() as { c: number }).c,
  };

  const dbFilePath = DB_FILE_PATH;
  let sizeBytes = 0;
  try {
    if (fs.existsSync(dbFilePath)) {
      sizeBytes = fs.statSync(dbFilePath).size;
    }
  } catch {
    sizeBytes = 0;
  }

  res.json({
    counts,
    sizeBytes,
    timestamp: new Date().toISOString(),
  });
});

apiRouter.get('/backup/sqlite', authenticate, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const tempFile = path.join(os.tmpdir(), `amiisaan-backup-${Date.now()}.db`);
  const downloadName = `A-MIISAAN_Backup_${dateStamp}.db`;

  try {
    await db.backup(tempFile);
    recordAuditLog({
      user: req.user,
      action: 'CREATE',
      entityType: 'settings',
      entityId: 1,
      summary: `Downloaded full SQLite database backup (${downloadName})`,
      details: { format: 'sqlite', filename: downloadName },
    });

    res.download(tempFile, downloadName, (err) => {
      try {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      } catch {
        // Ignore temp cleanup failure
      }
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Failed to stream SQLite backup file.' });
      }
    });
  } catch {
    try {
      if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    } catch {
      // Ignore
    }
    res.status(500).json({ error: 'Failed to create SQLite database backup.' });
  }
});

apiRouter.get('/backup/json', authenticate, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `A-MIISAAN_Backup_${dateStamp}.json`;

  const payload = {
    app: 'A-MIISAAN CONSTRUCTION CO. Accountant Management System',
    version: 1,
    exportedAt: new Date().toISOString(),
    exportedBy: req.user!.full_name,
    tables: {
      company_settings: db.prepare('SELECT * FROM company_settings').all(),
      users: db.prepare('SELECT * FROM users').all(),
      projects: db.prepare('SELECT * FROM projects').all(),
      suppliers: db.prepare('SELECT * FROM suppliers').all(),
      expenses: db.prepare('SELECT * FROM expenses').all(),
      purchases: db.prepare('SELECT * FROM purchases').all(),
      project_revenues: db.prepare('SELECT * FROM project_revenues').all(),
      audit_logs: db.prepare('SELECT * FROM audit_logs').all(),
    },
  };

  recordAuditLog({
    user: req.user,
    action: 'CREATE',
    entityType: 'settings',
    entityId: 1,
    summary: `Exported JSON full data backup (${filename})`,
    details: { format: 'json', filename },
  });

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(JSON.stringify(payload, null, 2));
});

apiRouter.post('/backup/restore-json', authenticate, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as {
    app?: string;
    tables?: {
      company_settings?: Array<Record<string, unknown>>;
      users?: Array<Record<string, unknown>>;
      projects?: Array<Record<string, unknown>>;
      suppliers?: Array<Record<string, unknown>>;
      expenses?: Array<Record<string, unknown>>;
      purchases?: Array<Record<string, unknown>>;
      project_revenues?: Array<Record<string, unknown>>;
      audit_logs?: Array<Record<string, unknown>>;
    };
  };

  const tables = body?.tables;
  const projectsList = tables?.projects;
  const expensesList = tables?.expenses;
  const purchasesList = tables?.purchases;
  const revenuesList = Array.isArray(tables?.project_revenues) ? tables.project_revenues : [];
  const suppliersList = tables?.suppliers;
  const usersList = tables?.users;

  if (
    !tables ||
    !Array.isArray(projectsList) ||
    !Array.isArray(expensesList) ||
    !Array.isArray(purchasesList) ||
    !Array.isArray(suppliersList) ||
    !Array.isArray(usersList)
  ) {
    res.status(400).json({ error: 'Invalid backup file structure. Please upload a valid A-MIISAAN JSON backup.' });
    return;
  }

  const hasActiveAdmin = usersList.some((u) => u.role === 'admin' && Number(u.is_active) === 1);
  if (!hasActiveAdmin) {
    res.status(400).json({ error: 'Restore rejected: backup must include at least one active Administrator account.' });
    return;
  }

  try {
    const restoreTx = db.transaction(() => {
      db.prepare('DELETE FROM project_revenues').run();
      db.prepare('DELETE FROM expenses').run();
      db.prepare('DELETE FROM purchases').run();
      db.prepare('DELETE FROM suppliers').run();
      db.prepare('DELETE FROM projects').run();
      db.prepare('DELETE FROM audit_logs').run();
      db.prepare('DELETE FROM users').run();
      db.prepare('DELETE FROM company_settings').run();

      if (Array.isArray(tables.company_settings)) {
        const stmt = db.prepare(
          `INSERT INTO company_settings (
            id, company_name, logo_url, address, phone, email, currency, currency_symbol, exchange_rate,
            description, report_header, quotation_header, footer_text, signature_name, signature_title, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const row of tables.company_settings) {
          stmt.run(
            row.id ?? 1,
            row.company_name,
            row.logo_url,
            row.address,
            row.phone,
            row.email,
            row.currency,
            row.currency_symbol,
            row.exchange_rate ?? 8500,
            row.description,
            row.report_header,
            row.quotation_header,
            row.footer_text,
            row.signature_name,
            row.signature_title,
            row.updated_at ?? new Date().toISOString()
          );
        }
      }

      const insertUser = db.prepare(
        `INSERT INTO users (id, full_name, username, email, password_hash, role, permissions_json, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const u of usersList) {
        insertUser.run(
          u.id,
          u.full_name,
          u.username,
          u.email,
          u.password_hash,
          u.role,
          u.permissions_json,
          u.is_active ?? 1,
          u.created_at ?? new Date().toISOString(),
          u.updated_at ?? new Date().toISOString()
        );
      }

      const insertProject = db.prepare(
        `INSERT INTO projects (
          id, project_code, project_name, client_name, location, start_date, expected_completion_date,
          contract_amount, recorded_revenue, project_budget, description, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const p of projectsList) {
        insertProject.run(
          p.id,
          p.project_code,
          p.project_name,
          p.client_name,
          p.location,
          p.start_date,
          p.expected_completion_date,
          p.contract_amount ?? 0,
          p.recorded_revenue ?? null,
          p.project_budget ?? 0,
          p.description ?? '',
          p.status ?? 'Active',
          p.created_at ?? new Date().toISOString(),
          p.updated_at ?? new Date().toISOString()
        );
      }

      const insertSupplier = db.prepare(
        `INSERT INTO suppliers (id, name, contact_person, phone, email, address, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of suppliersList) {
        insertSupplier.run(
          s.id,
          s.name,
          s.contact_person ?? '',
          s.phone ?? '',
          s.email ?? '',
          s.address ?? '',
          s.notes ?? '',
          s.created_at ?? new Date().toISOString()
        );
      }

      const insertExpense = db.prepare(
        `INSERT INTO expenses (
          id, expense_date, expense_type, description, project_id, currency, original_amount, amount, payment_method, reference_number, notes, import_hash, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const e of expensesList) {
        insertExpense.run(
          e.id,
          e.expense_date,
          e.expense_type ?? 'Other Project Expenses',
          e.description,
          e.project_id,
          e.currency ?? 'USD',
          e.original_amount ?? e.amount,
          e.amount,
          e.payment_method,
          e.reference_number ?? '',
          e.notes ?? '',
          e.import_hash ?? null,
          e.created_by ?? null,
          e.created_at ?? new Date().toISOString(),
          e.updated_at ?? new Date().toISOString()
        );
      }

      const insertPurchase = db.prepare(
        `INSERT INTO purchases (
          id, purchase_date, supplier_id, project_id, item_description, quantity, unit_label,
          currency, original_unit_price, original_total_amount, unit_price, total_amount, consumed_amount, payment_status, payment_method, invoice_number, notes, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const pu of purchasesList) {
        insertPurchase.run(
          pu.id,
          pu.purchase_date,
          pu.supplier_id,
          pu.project_id,
          pu.item_description,
          pu.quantity,
          pu.unit_label ?? 'Units',
          pu.currency ?? 'USD',
          pu.original_unit_price ?? pu.unit_price,
          pu.original_total_amount ?? pu.total_amount,
          pu.unit_price,
          pu.total_amount,
          pu.consumed_amount ?? null,
          pu.payment_status ?? 'Paid',
          pu.payment_method ?? 'Bank Transfer',
          pu.invoice_number ?? '',
          pu.notes ?? '',
          pu.created_by ?? null,
          pu.created_at ?? new Date().toISOString(),
          pu.updated_at ?? new Date().toISOString()
        );
      }

      if (revenuesList.length > 0) {
        const insertRevenue = db.prepare(
          `INSERT INTO project_revenues (
            id, project_id, revenue_date, description, currency, original_amount, amount, payment_method, reference_number, status, notes, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const rev of revenuesList) {
          insertRevenue.run(
            rev.id,
            rev.project_id,
            rev.revenue_date,
            rev.description,
            rev.currency ?? 'USD',
            rev.original_amount ?? rev.amount,
            rev.amount,
            rev.payment_method ?? 'Bank Transfer',
            rev.reference_number ?? '',
            rev.status ?? 'Recognized',
            rev.notes ?? '',
            rev.created_by ?? null,
            rev.created_at ?? new Date().toISOString(),
            rev.updated_at ?? new Date().toISOString()
          );
        }
      }

      if (Array.isArray(tables.audit_logs)) {
        const insertLog = db.prepare(
          `INSERT INTO audit_logs (id, user_id, user_name, action, entity_type, entity_id, summary, details_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const l of tables.audit_logs) {
          insertLog.run(
            l.id,
            l.user_id ?? null,
            l.user_name,
            l.action,
            l.entity_type,
            l.entity_id ?? null,
            l.summary,
            l.details_json ?? '{}',
            l.created_at ?? new Date().toISOString()
          );
        }
      }
    });

    restoreTx();

    recordAuditLog({
      user: req.user,
      action: 'IMPORT',
      entityType: 'settings',
      entityId: 1,
      summary: `Restored full system backup (${projectsList.length} projects, ${expensesList.length} expenses, ${purchasesList.length} purchases)`,
      details: {
        projects: projectsList.length,
        expenses: expensesList.length,
        purchases: purchasesList.length,
      },
    });

    res.json({
      success: true,
      restored: {
        projects: projectsList.length,
        expenses: expensesList.length,
        purchases: purchasesList.length,
        suppliers: suppliersList.length,
      },
    });
  } catch (err) {
    res.status(400).json({
      error: `Restore failed: ${err instanceof Error ? err.message : 'Invalid data relations in backup file.'}`,
    });
  }
});
