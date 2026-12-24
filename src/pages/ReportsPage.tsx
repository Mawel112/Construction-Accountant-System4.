import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Download, Printer, SlidersHorizontal } from 'lucide-react';
import { api, extractApiError } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { CompanyLogo } from '../components/CompanyLogo.tsx';
import {
  MobileReportView,
  type MobileReportMetaItem,
  type MobileReportProjectRow,
  type MobileReportSummaryItem,
  type MobileReportTransactionRow,
} from '../components/MobileReportView.tsx';
import { formatDisplayDate, formatShilling, formatUsd, todayIsoDate } from '../utils/format.ts';
import { exportA4Pdf, type PaperOrientation, type PdfProjectInfoRow } from '../utils/pdfExport.ts';
import type { CompanySettings, Expense, Project, Purchase, Supplier, TransactionCurrency } from '../types/index.ts';

type ReportType = 'project-financial' | 'daily-expenses' | 'supplier-purchases' | 'all-projects' | 'profit-loss';
type CurrencyDisplayMode = 'both' | 'usd' | 'sh';

interface ProjectFinancialReportData {
  exchangeRate?: number;
  project: Project;
  transactions: Array<{
    id: number;
    date: string;
    category: string;
    description: string;
    payment_method: string;
    reference: string;
    currency: TransactionCurrency;
    sh_amount: number | null;
    usd_amount: number;
    amount: number;
  }>;
}

interface DailyExpensesReportData {
  exchangeRate?: number;
  rows: Expense[];
  totalAmount: number;
  count: number;
}

interface SupplierPurchaseReportData {
  exchangeRate?: number;
  rows: Purchase[];
  totalAmount: number;
  count: number;
}

interface AllProjectsReportData {
  exchangeRate?: number;
  projects: Project[];
  totals: {
    contractAmount: number;
    recognizedRevenue: number;
    projectBudget: number;
    totalExpenses: number;
    directExpenses: number;
    operatingExpenses: number;
    totalPurchases: number;
    materialsConsumed: number;
    directCosts: number;
    grossProfit: number;
    netProfit: number;
    totalCost: number;
    remainingBudget: number;
    hasFinancialData: boolean;
  };
}

interface ProfitLossReportData {
  exchangeRate?: number;
  hasFinancialData: boolean;
  summary: {
    contractAmount: number;
    recognizedRevenue: number;
    pendingRevenue: number;
    totalExpenses: number;
    directExpenses: number;
    materialsConsumed: number;
    totalPurchases: number;
    directProjectCosts: number;
    grossProfit: number;
    operatingExpenses: number;
    netProfit: number;
    projectBudget: number;
    actualProjectCosts: number;
    totalProjectCost: number;
    remainingBudget: number;
    deduplicatedCount: number;
    deduplicatedAmount: number;
  };
  directCostBreakdown: Array<{ category: string; amount: number }>;
  operatingExpenseBreakdown: Array<{ category: string; amount: number }>;
  projects: Project[];
}

interface ColumnDef {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

const REPORT_COLUMNS: Record<ReportType, ColumnDef[]> = {
  'project-financial': [
    { key: 'date', label: 'Date' },
    { key: 'type', label: 'Type' },
    { key: 'description', label: 'Description' },
    { key: 'method', label: 'Method' },
    { key: 'ref', label: 'Ref' },
    { key: 'currency', label: 'Currency' },
    { key: 'sh', label: 'Amount (SH.)', align: 'right' },
    { key: 'usd', label: 'Amount (USD)', align: 'right' },
  ],
  'daily-expenses': [
    { key: 'date', label: 'Date' },
    { key: 'project', label: 'Project' },
    { key: 'type', label: 'Type' },
    { key: 'description', label: 'Description' },
    { key: 'method', label: 'Method' },
    { key: 'ref', label: 'Ref' },
    { key: 'currency', label: 'Currency' },
    { key: 'sh', label: 'Amount (SH.)', align: 'right' },
    { key: 'usd', label: 'Amount (USD)', align: 'right' },
  ],
  'supplier-purchases': [
    { key: 'date', label: 'Date' },
    { key: 'supplier', label: 'Supplier' },
    { key: 'project', label: 'Project' },
    { key: 'description', label: 'Description' },
    { key: 'qty', label: 'Qty', align: 'right' },
    { key: 'status', label: 'Status' },
    { key: 'currency', label: 'Currency' },
    { key: 'sh', label: 'Amount (SH.)', align: 'right' },
    { key: 'usd', label: 'Amount (USD)', align: 'right' },
  ],
  'all-projects': [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Project Name' },
    { key: 'expenses', label: 'Expenses (USD)', align: 'right' },
    { key: 'purchases', label: 'Purchases (USD)', align: 'right' },
    { key: 'total_cost', label: 'Total Cost (USD)', align: 'right' },
    { key: 'contract', label: 'Contract Amt (USD)', align: 'right' },
    { key: 'budget', label: 'Budget (USD)', align: 'right' },
    { key: 'remaining', label: 'Rem. Budget (USD)', align: 'right' },
    { key: 'net_profit', label: 'Profit / Loss (USD)', align: 'right' },
  ],
  'profit-loss': [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Project Name' },
    { key: 'contract', label: 'Contract Amount', align: 'right' },
    { key: 'expenses', label: 'Total Expenses', align: 'right' },
    { key: 'purchases', label: 'Total Purchases', align: 'right' },
    { key: 'total_cost', label: 'Total Project Cost', align: 'right' },
    { key: 'net_profit', label: 'Profit / Loss', align: 'right' },
    { key: 'remaining', label: 'Rem. Budget', align: 'right' },
  ],
};

function buildDefaultColumnSelection(): Record<ReportType, string[]> {
  return {
    'project-financial': REPORT_COLUMNS['project-financial'].map((c) => c.key),
    'daily-expenses': REPORT_COLUMNS['daily-expenses'].map((c) => c.key),
    'supplier-purchases': REPORT_COLUMNS['supplier-purchases'].map((c) => c.key),
    'all-projects': REPORT_COLUMNS['all-projects'].map((c) => c.key),
    'profit-loss': REPORT_COLUMNS['profit-loss'].map((c) => c.key),
  };
}

function buildProjectInfoRows(p: Project): PdfProjectInfoRow[] {
  return [
    { field: 'Project', details: `${p.project_code} — ${p.project_name}` },
    { field: 'Client', details: p.client_name || '—' },
    { field: 'Start Date', details: formatDisplayDate(p.start_date) },
    { field: 'Expected Completion', details: formatDisplayDate(p.expected_completion_date) },
    { field: 'Contract Quote (USD)', details: formatUsd(p.contract_amount) },
    { field: 'Recognized Revenue (USD)', details: formatUsd(p.recognized_revenue) },
    { field: 'Project Budget (USD)', details: formatUsd(p.project_budget) },
  ];
}

export function ReportsPage() {
  const { user, company } = useAuth();
  const { showError } = useToast();

  const [reportType, setReportType] = useState<ReportType>('project-financial');
  const [projects, setProjects] = useState<Project[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  // Print / Export Layout & Column Customization
  const [orientation, setOrientation] = useState<PaperOrientation>('portrait');
  const [currencyMode, setCurrencyMode] = useState<CurrencyDisplayMode>('both');
  const [selectedColumnsByReport, setSelectedColumnsByReport] = useState<Record<ReportType, string[]>>(
    buildDefaultColumnSelection
  );
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);

  // Filters
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [projFrom, setProjFrom] = useState<string>('');
  const [projTo, setProjTo] = useState<string>('');
  const [dailyProjectId, setDailyProjectId] = useState<string>('all');
  const [dailyFrom, setDailyFrom] = useState<string>('');
  const [dailyTo, setDailyTo] = useState<string>('');
  const [purchaseProjectId, setPurchaseProjectId] = useState<string>('all');
  const [purchaseSupplierId, setPurchaseSupplierId] = useState<string>('all');
  const [purchaseFrom, setPurchaseFrom] = useState<string>('');
  const [purchaseTo, setPurchaseTo] = useState<string>('');
  const [allProjectsStatus, setAllProjectsStatus] = useState<string>('All');
  const [allFrom, setAllFrom] = useState<string>('');
  const [allTo, setAllTo] = useState<string>('');
  const [pnlProjectId, setPnlProjectId] = useState<string>('all');
  const [pnlFrom, setPnlFrom] = useState<string>('');
  const [pnlTo, setPnlTo] = useState<string>('');

  // Report data states
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [projReport, setProjReport] = useState<ProjectFinancialReportData | null>(null);
  const [dailyReport, setDailyReport] = useState<DailyExpensesReportData | null>(null);
  const [supReport, setSupReport] = useState<SupplierPurchaseReportData | null>(null);
  const [allReport, setAllReport] = useState<AllProjectsReportData | null>(null);
  const [pnlReport, setPnlReport] = useState<ProfitLossReportData | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [projRes, supRes] = await Promise.all([
          api.get<Project[]>('/projects'),
          api.get<Supplier[]>('/suppliers'),
        ]);
        setProjects(projRes.data);
        setSuppliers(supRes.data);
        if (projRes.data.length > 0) {
          setSelectedProjectId(String(projRes.data[0].id));
        }
      } catch (err) {
        showError(extractApiError(err, 'Failed to load filter options.'));
      }
    })();
  }, [showError]);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      if (reportType === 'project-financial') {
        if (!selectedProjectId) {
          setProjReport(null);
          return;
        }
        const res = await api.get<ProjectFinancialReportData>('/reports/project-financial', {
          params: {
            projectId: selectedProjectId,
            from: projFrom || undefined,
            to: projTo || undefined,
          },
        });
        setProjReport(res.data);
      } else if (reportType === 'daily-expenses') {
        const res = await api.get<DailyExpensesReportData>('/reports/daily-expenses', {
          params: {
            from: dailyFrom || undefined,
            to: dailyTo || undefined,
            projectId: dailyProjectId !== 'all' ? dailyProjectId : undefined,
          },
        });
        setDailyReport(res.data);
      } else if (reportType === 'supplier-purchases') {
        const res = await api.get<SupplierPurchaseReportData>('/reports/supplier-purchases', {
          params: {
            from: purchaseFrom || undefined,
            to: purchaseTo || undefined,
            projectId: purchaseProjectId !== 'all' ? purchaseProjectId : undefined,
            supplierId: purchaseSupplierId !== 'all' ? purchaseSupplierId : undefined,
          },
        });
        setSupReport(res.data);
      } else if (reportType === 'all-projects') {
        const res = await api.get<AllProjectsReportData>('/reports/all-projects', {
          params: {
            status: allProjectsStatus !== 'All' ? allProjectsStatus : undefined,
            from: allFrom || undefined,
            to: allTo || undefined,
          },
        });
        setAllReport(res.data);
      } else {
        const res = await api.get<ProfitLossReportData>('/reports/profit-loss', {
          params: {
            projectId: pnlProjectId !== 'all' ? pnlProjectId : undefined,
            from: pnlFrom || undefined,
            to: pnlTo || undefined,
          },
        });
        setPnlReport(res.data);
      }
    } catch (err) {
      showError(extractApiError(err, 'Failed to generate financial report.'));
    } finally {
      setLoading(false);
    }
  }, [
    reportType,
    selectedProjectId,
    projFrom,
    projTo,
    dailyFrom,
    dailyTo,
    dailyProjectId,
    purchaseFrom,
    purchaseTo,
    purchaseProjectId,
    purchaseSupplierId,
    allProjectsStatus,
    allFrom,
    allTo,
    pnlProjectId,
    pnlFrom,
    pnlTo,
    showError,
  ]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

  const handleCurrencyModeChange = (mode: CurrencyDisplayMode) => {
    setCurrencyMode(mode);
    setSelectedColumnsByReport((prev) => {
      const updated = { ...prev };
      (['project-financial', 'daily-expenses', 'supplier-purchases'] as ReportType[]).forEach((rt) => {
        const current = new Set(updated[rt]);
        if (mode === 'both') {
          current.add('sh');
          current.add('usd');
        } else if (mode === 'usd') {
          current.delete('sh');
          current.add('usd');
        } else {
          current.add('sh');
          current.delete('usd');
        }
        updated[rt] = REPORT_COLUMNS[rt].map((c) => c.key).filter((k) => current.has(k));
      });
      return updated;
    });
  };

  const toggleColumn = (key: string) => {
    setSelectedColumnsByReport((prev) => {
      const current = prev[reportType];
      const exists = current.includes(key);
      if (exists && current.length <= 1) {
        return prev; // Keep at least one column visible
      }
      const nextSet = new Set(current);
      if (exists) nextSet.delete(key);
      else nextSet.add(key);

      const ordered = REPORT_COLUMNS[reportType].map((c) => c.key).filter((k) => nextSet.has(k));

      // Keep currency mode indicator in sync if sh/usd toggled directly
      if (reportType !== 'all-projects' && reportType !== 'profit-loss') {
        const hasSh = ordered.includes('sh');
        const hasUsd = ordered.includes('usd');
        if (hasSh && hasUsd) setCurrencyMode('both');
        else if (hasUsd && !hasSh) setCurrencyMode('usd');
        else if (hasSh && !hasUsd) setCurrencyMode('sh');
      }

      return { ...prev, [reportType]: ordered };
    });
  };

  const selectAllColumns = () => {
    setSelectedColumnsByReport((prev) => ({
      ...prev,
      [reportType]: REPORT_COLUMNS[reportType].map((c) => c.key),
    }));
    if (reportType !== 'all-projects' && reportType !== 'profit-loss') {
      setCurrencyMode('both');
    }
  };

  const activeColumns = useMemo(() => {
    const selected = new Set(selectedColumnsByReport[reportType]);
    return REPORT_COLUMNS[reportType].filter((c) => selected.has(c.key));
  }, [reportType, selectedColumnsByReport]);

  // Single-Project Header Info (only when a single project is selected, NEVER for All Projects)
  const singleProjectInfo = useMemo<Project | null>(() => {
    if (reportType === 'project-financial') {
      return projReport?.project ?? null;
    }
    if (reportType === 'daily-expenses' && dailyProjectId !== 'all') {
      return projects.find((p) => String(p.id) === dailyProjectId) ?? null;
    }
    if (reportType === 'supplier-purchases' && purchaseProjectId !== 'all') {
      return projects.find((p) => String(p.id) === purchaseProjectId) ?? null;
    }
    if (reportType === 'profit-loss' && pnlProjectId !== 'all') {
      return pnlReport?.projects.find((p) => String(p.id) === pnlProjectId) ?? projects.find((p) => String(p.id) === pnlProjectId) ?? null;
    }
    return null;
  }, [reportType, projReport, dailyProjectId, purchaseProjectId, pnlProjectId, pnlReport, projects]);

  const activeCompany = company!;
  const effectiveCompany: CompanySettings = activeCompany ?? {
    id: 1,
    company_name: 'A-MIISAAN CONSTRUCTION CO.',
    logo_url: '',
    address: '',
    phone: '',
    email: '',
    currency: 'USD',
    currency_symbol: '$',
    exchange_rate: 10000,
    description: '',
    report_header: 'FINANCIAL REPORT',
    quotation_header: 'PROJECT QUOTATION / FINANCIAL SUMMARY',
    footer_text: '',
    signature_name: 'Managing Director',
    signature_title: 'Approved By',
  };
  const preparedBy = user?.full_name || 'Finance Department';
  const today = todayIsoDate();

  const columnAlignmentsForPdf = useMemo(() => {
    const map: Record<number, 'left' | 'center' | 'right'> = {};
    activeColumns.forEach((col, idx) => {
      if (col.align === 'right') map[idx] = 'right';
    });
    return map;
  }, [activeColumns]);

  const handleDownloadPdf = async () => {
    if (!activeCompany) return;
    setExporting(true);
    try {
      const pdfCols = activeColumns.map((c) => c.label);

      if (reportType === 'project-financial' && projReport) {
        const p = projReport.project;
        await exportA4Pdf({
          filename: `${p.project_code}_Financial_Report.pdf`,
          company: activeCompany,
          documentTitle: 'PROJECT FINANCIAL REPORT',
          subtitle: `${p.project_code} — ${p.project_name}`,
          documentDate: today,
          preparedBy,
          orientation,
          projectInfo: buildProjectInfoRows(p),
          metadata: [
            { label: 'Location', value: p.location || '—' },
            { label: 'Status', value: p.status },
            { label: 'Transactions', value: String(projReport.transactions.length) },
          ],
          columns: pdfCols,
          rows: projReport.transactions.map((t) =>
            activeColumns.map((col) => {
              switch (col.key) {
                case 'date':
                  return formatDisplayDate(t.date);
                case 'type':
                  return t.category;
                case 'description':
                  return t.description;
                case 'method':
                  return t.payment_method;
                case 'ref':
                  return t.reference || '—';
                case 'currency':
                  return t.currency || 'USD';
                case 'sh':
                  return t.sh_amount !== null && t.sh_amount !== undefined ? formatShilling(t.sh_amount) : '—';
                case 'usd':
                  return formatUsd(t.usd_amount ?? t.amount);
                default:
                  return '';
              }
            })
          ),
          columnAlignments: columnAlignmentsForPdf,
          summaryRows: [
            { label: 'Total Expenses (USD)', value: formatUsd(p.total_expenses) },
            { label: 'Total Purchases (USD)', value: formatUsd(p.total_purchases) },
            { label: 'Total Project Cost (USD)', value: formatUsd(p.total_project_cost), highlight: 'navy' },
            { label: 'Contract Amount (USD)', value: formatUsd(p.contract_amount) },
            {
              label: 'Remaining Budget (USD)',
              value: formatUsd(p.remaining_budget),
              highlight: p.remaining_budget >= 0 ? 'positive' : 'negative',
            },
            {
              label: 'Profit / Loss (USD)',
              value: p.has_financial_data ? formatUsd(p.net_profit) : '$0.00 (No financial data)',
              highlight: !p.has_financial_data ? 'muted' : p.net_profit >= 0 ? 'positive' : 'negative',
            },
          ],
          note: 'All grand totals are in USD ($). Total Project Cost = Total Expenses + Total Purchases. Remaining Budget = Project Budget − Total Project Cost. Profit / Loss = Contract Amount − Total Project Cost.',
        });
      } else if (reportType === 'daily-expenses' && dailyReport) {
        const projLabel =
          dailyProjectId === 'all'
            ? 'All Projects'
            : singleProjectInfo
            ? `${singleProjectInfo.project_code} — ${singleProjectInfo.project_name}`
            : 'Selected Project';
        await exportA4Pdf({
          filename: `Daily_Expenses_Report_${today}.pdf`,
          company: activeCompany,
          documentTitle: 'DAILY EXPENSES REPORT',
          subtitle: `Expense Statement (${projLabel})`,
          documentDate: today,
          preparedBy,
          orientation,
          projectInfo: singleProjectInfo ? buildProjectInfoRows(singleProjectInfo) : undefined,
          metadata: [
            { label: 'Expense Count', value: String(dailyReport.count) },
            { label: 'Project Scope', value: projLabel },
            { label: 'Date From', value: dailyFrom ? formatDisplayDate(dailyFrom) : 'All Dates' },
            { label: 'Date To', value: dailyTo ? formatDisplayDate(dailyTo) : 'All Dates' },
          ],
          columns: pdfCols,
          rows: dailyReport.rows.map((r) =>
            activeColumns.map((col) => {
              switch (col.key) {
                case 'date':
                  return formatDisplayDate(r.expense_date);
                case 'project':
                  return `${r.project_code} (${r.project_name})`;
                case 'type':
                  return r.expense_type || 'Other Project Expenses';
                case 'description':
                  return r.description;
                case 'method':
                  return r.payment_method;
                case 'ref':
                  return r.reference_number || '—';
                case 'currency':
                  return r.currency || 'USD';
                case 'sh':
                  return r.sh_amount !== null && r.sh_amount !== undefined ? formatShilling(r.sh_amount) : '—';
                case 'usd':
                  return formatUsd(r.usd_amount ?? r.amount);
                default:
                  return '';
              }
            })
          ),
          columnAlignments: columnAlignmentsForPdf,
          summaryRows: [
            { label: 'Total Expenses (USD)', value: formatUsd(dailyReport.totalAmount), highlight: 'navy' },
          ],
          note: 'All grand totals are calculated strictly in USD ($).',
        });
      } else if (reportType === 'supplier-purchases' && supReport) {
        const supLabel =
          purchaseSupplierId === 'all'
            ? 'All Suppliers'
            : suppliers.find((s) => String(s.id) === purchaseSupplierId)?.name || 'Selected Supplier';
        const projLabel =
          purchaseProjectId === 'all'
            ? 'All Projects'
            : singleProjectInfo
            ? `${singleProjectInfo.project_code} — ${singleProjectInfo.project_name}`
            : 'Selected Project';
        await exportA4Pdf({
          filename: `Supplier_Purchase_Report_${today}.pdf`,
          company: activeCompany,
          documentTitle: 'SUPPLIER PURCHASE REPORT',
          subtitle: `${supLabel} · ${projLabel}`,
          documentDate: today,
          preparedBy,
          orientation,
          projectInfo: singleProjectInfo ? buildProjectInfoRows(singleProjectInfo) : undefined,
          metadata: [
            { label: 'Purchase Orders', value: String(supReport.count) },
            { label: 'Supplier', value: supLabel },
            { label: 'Date From', value: purchaseFrom ? formatDisplayDate(purchaseFrom) : 'All Dates' },
            { label: 'Date To', value: purchaseTo ? formatDisplayDate(purchaseTo) : 'All Dates' },
          ],
          columns: pdfCols,
          rows: supReport.rows.map((r) =>
            activeColumns.map((col) => {
              switch (col.key) {
                case 'date':
                  return formatDisplayDate(r.purchase_date);
                case 'supplier':
                  return r.supplier_name || '';
                case 'project':
                  return r.project_code || '';
                case 'description':
                  return r.item_description;
                case 'qty':
                  return `${r.quantity} ${r.unit_label}`;
                case 'status':
                  return r.payment_status;
                case 'currency':
                  return r.currency || 'USD';
                case 'sh':
                  return r.sh_amount !== null && r.sh_amount !== undefined ? formatShilling(r.sh_amount) : '—';
                case 'usd':
                  return formatUsd(r.usd_amount ?? r.total_amount);
                default:
                  return '';
              }
            })
          ),
          columnAlignments: columnAlignmentsForPdf,
          summaryRows: [
            { label: 'Total Purchased (USD)', value: formatUsd(supReport.totalAmount), highlight: 'navy' },
          ],
          note: 'All grand totals are calculated strictly in USD ($).',
        });
      } else if (reportType === 'all-projects' && allReport) {
        await exportA4Pdf({
          filename: `All_Projects_Financial_Report_${today}.pdf`,
          company: activeCompany,
          documentTitle: 'ALL PROJECTS FINANCIAL REPORT',
          subtitle: `Portfolio Status: ${allProjectsStatus}`,
          documentDate: today,
          preparedBy,
          orientation,
          metadata: [
            { label: 'Project Filter', value: allProjectsStatus },
            { label: 'Projects Count', value: String(allReport.projects.length) },
            { label: 'Date From', value: allFrom ? formatDisplayDate(allFrom) : 'All Dates' },
            { label: 'Date To', value: allTo ? formatDisplayDate(allTo) : 'All Dates' },
          ],
          columns: pdfCols,
          rows: allReport.projects.map((p) =>
            activeColumns.map((col) => {
              switch (col.key) {
                case 'code':
                  return p.project_code;
                case 'name':
                  return p.project_name;
                case 'expenses':
                  return formatUsd(p.total_expenses);
                case 'purchases':
                  return formatUsd(p.total_purchases);
                case 'total_cost':
                  return formatUsd(p.total_project_cost);
                case 'contract':
                  return formatUsd(p.contract_amount);
                case 'budget':
                  return formatUsd(p.project_budget);
                case 'remaining':
                  return formatUsd(p.remaining_budget);
                case 'net_profit':
                  return p.has_financial_data ? formatUsd(p.net_profit) : '$0.00 (No data)';
                default:
                  return '';
              }
            })
          ),
          columnAlignments: columnAlignmentsForPdf,
          summaryRows: [
            { label: 'Total Expenses (USD)', value: formatUsd(allReport.totals.totalExpenses) },
            { label: 'Total Purchases (USD)', value: formatUsd(allReport.totals.totalPurchases) },
            { label: 'Total Project Cost (USD)', value: formatUsd(allReport.totals.totalCost), highlight: 'navy' },
            { label: 'Total Contract Amount (USD)', value: formatUsd(allReport.totals.contractAmount) },
            { label: 'Total Allocated Budget (USD)', value: formatUsd(allReport.totals.projectBudget) },
            {
              label: 'Remaining Portfolio Budget (USD)',
              value: formatUsd(allReport.totals.remainingBudget),
              highlight: allReport.totals.remainingBudget >= 0 ? 'positive' : 'negative',
            },
            {
              label: 'Total Profit / Loss (USD)',
              value: allReport.totals.hasFinancialData ? formatUsd(allReport.totals.netProfit) : '$0.00 (No financial data)',
              highlight: !allReport.totals.hasFinancialData ? 'muted' : allReport.totals.netProfit >= 0 ? 'positive' : 'negative',
            },
          ],
          note: 'All grand totals are in USD ($). Total Project Cost = Total Expenses + Total Purchases. Profit / Loss = Contract Amount − Total Project Cost.',
        });
      } else if (reportType === 'profit-loss' && pnlReport) {
        const s = pnlReport.summary;
        const scopeLabel = singleProjectInfo ? `${singleProjectInfo.project_code} — ${singleProjectInfo.project_name}` : 'All Projects';
        await exportA4Pdf({
          filename: `Profit_And_Loss_Statement_${today}.pdf`,
          company: activeCompany,
          documentTitle: 'PROFIT & LOSS STATEMENT',
          subtitle: scopeLabel,
          documentDate: today,
          preparedBy,
          orientation,
          projectInfo: singleProjectInfo ? buildProjectInfoRows(singleProjectInfo) : undefined,
          metadata: [
            { label: 'Scope', value: scopeLabel },
            { label: 'Date From', value: pnlFrom ? formatDisplayDate(pnlFrom) : 'All Dates' },
            { label: 'Date To', value: pnlTo ? formatDisplayDate(pnlTo) : 'All Dates' },
            { label: 'Projects Included', value: String(pnlReport.projects.length) },
          ],
          columns: pdfCols,
          rows: pnlReport.projects.map((p) =>
            activeColumns.map((col) => {
              switch (col.key) {
                case 'code':
                  return p.project_code;
                case 'name':
                  return p.project_name;
                case 'contract':
                  return formatUsd(p.contract_amount);
                case 'expenses':
                  return formatUsd(p.total_expenses);
                case 'purchases':
                  return formatUsd(p.total_purchases);
                case 'total_cost':
                  return formatUsd(p.total_project_cost);
                case 'net_profit':
                  return p.has_financial_data ? formatUsd(p.net_profit) : '$0.00 (No financial data)';
                case 'remaining':
                  return formatUsd(p.remaining_budget);
                default:
                  return '';
              }
            })
          ),
          columnAlignments: columnAlignmentsForPdf,
          summaryRows: [
            { label: 'Total Expenses (USD)', value: formatUsd(s.totalExpenses) },
            { label: 'Total Purchases (USD)', value: formatUsd(s.totalPurchases) },
            { label: 'Total Project Cost (USD)', value: formatUsd(s.totalProjectCost ?? s.actualProjectCosts), highlight: 'navy' },
            { label: 'Contract Amount (USD)', value: formatUsd(s.contractAmount) },
            {
              label: 'Remaining Budget (USD)',
              value: formatUsd(s.remainingBudget),
              highlight: s.remainingBudget >= 0 ? 'positive' : 'negative',
            },
            {
              label: 'Profit / Loss (USD)',
              value: pnlReport.hasFinancialData ? formatUsd(s.netProfit) : '$0.00 (No financial data)',
              highlight: !pnlReport.hasFinancialData ? 'muted' : s.netProfit >= 0 ? 'positive' : 'negative',
            },
          ],
          note: 'All grand totals are in USD ($). Total Project Cost = Total Expenses + Total Purchases. Profit / Loss = Contract Amount − Total Project Cost. Remaining Budget = Project Budget − Total Project Cost.',
        });
      }
    } finally {
      setExporting(false);
    }
  };

  const reportTitles: Record<ReportType, string> = {
    'project-financial': 'PROJECT FINANCIAL REPORT',
    'daily-expenses': 'DAILY EXPENSES REPORT',
    'supplier-purchases': 'SUPPLIER PURCHASE REPORT',
    'all-projects': 'ALL PROJECTS FINANCIAL REPORT',
    'profit-loss': 'PROFIT & LOSS STATEMENT',
  };

  const renderProjectInfoSection = (p: Project) => {
    const infoRows = buildProjectInfoRows(p);
    return (
      <div>
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#0F2342] mb-1.5">
          PROJECT INFORMATION
        </h3>
        <div className="overflow-hidden border border-slate-300 rounded">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-[11px] font-bold text-[#0F2342]">
                <th className="py-1.5 px-3 w-48 border-r border-slate-200">Field</th>
                <th className="py-1.5 px-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {infoRows.map((row) => (
                <tr key={row.field}>
                  <td className="py-1.5 px-3 font-semibold text-slate-600 bg-slate-50/70 border-r border-slate-200 whitespace-nowrap">
                    {row.field}
                  </td>
                  <td className="py-1.5 px-3 font-medium text-slate-900 font-mono tabular-nums">
                    {row.details}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderMobileReportContent = () => {
    if (loading) {
      return (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-8 text-center text-sm text-[#64748B] shadow-xs">
          Generating report...
        </div>
      );
    }

    if (reportType === 'project-financial' && projReport) {
      const p = projReport.project;
      const meta: MobileReportMetaItem[] = [
        { label: 'Location:', value: p.location || '—', icon: 'location' },
        {
          label: 'Status:',
          value: p.status,
          icon: 'status',
          tone: p.status === 'Cancelled' ? 'negative' : 'positive',
        },
        { label: 'Transactions:', value: String(projReport.transactions.length), icon: 'count' },
      ];
      const rows: MobileReportTransactionRow[] = projReport.transactions.map((t, idx) => ({
        key: `${t.category}-${t.id}-${idx}`,
        date: formatDisplayDate(t.date),
        badge: t.category,
        badgeTone: t.category.toLowerCase().includes('purchase') ? 'amber' : 'blue',
        description: t.description,
        subline:
          [t.payment_method, t.reference, t.sh_amount !== null && t.sh_amount !== undefined ? `${formatShilling(t.sh_amount)} SH.` : null]
            .filter(Boolean)
            .join(' · ') || undefined,
        amount: formatUsd(t.usd_amount ?? t.amount),
      }));
      const summaryLeft: MobileReportSummaryItem[] = [
        { label: 'Total Expenses (USD)', value: formatUsd(p.total_expenses) },
        { label: 'Total Purchases (USD)', value: formatUsd(p.total_purchases) },
        { label: 'Total Project Cost (USD)', value: formatUsd(p.total_project_cost), tone: 'navy' },
      ];
      const summaryRight: MobileReportSummaryItem[] = [
        { label: 'Contract Amount (USD)', value: formatUsd(p.contract_amount) },
        {
          label: 'Remaining Budget (USD)',
          value: formatUsd(p.remaining_budget),
          tone: p.remaining_budget >= 0 ? 'positive' : 'negative',
        },
        {
          label: 'Profit / Loss (USD)',
          value: p.has_financial_data ? formatUsd(p.net_profit) : '$0.00',
          tone: !p.has_financial_data ? 'default' : p.net_profit >= 0 ? 'positive' : 'negative',
        },
      ];
      return (
        <MobileReportView
          company={effectiveCompany}
          documentDate={today}
          preparedBy={preparedBy}
          bannerTitle={`${p.project_code} — ${p.project_name}`}
          bannerSubtitle="Project Financial Report"
          project={p}
          metadataItems={meta}
          sectionTitle="Project Transactions"
          transactionRows={rows}
          emptyMessage="No transactions recorded for this project."
          summaryLeft={summaryLeft}
          summaryRight={summaryRight}
          formatUsd={formatUsd}
        />
      );
    }

    if (reportType === 'daily-expenses' && dailyReport) {
      const scopeLabel = singleProjectInfo
        ? `${singleProjectInfo.project_code} — ${singleProjectInfo.project_name}`
        : 'All Projects';
      const meta: MobileReportMetaItem[] = [
        { label: 'From:', value: dailyFrom ? formatDisplayDate(dailyFrom) : 'All Dates', icon: 'date' },
        { label: 'To:', value: dailyTo ? formatDisplayDate(dailyTo) : 'All Dates', icon: 'date' },
        { label: 'Expense Count:', value: String(dailyReport.count), icon: 'count' },
      ];
      const rows: MobileReportTransactionRow[] = dailyReport.rows.map((r) => ({
        key: `exp-${r.id}`,
        date: formatDisplayDate(r.expense_date),
        badge: r.expense_type || 'Expense',
        badgeTone: 'blue',
        description: r.description,
        subline:
          [
            r.project_code,
            r.payment_method,
            r.sh_amount !== null && r.sh_amount !== undefined ? `${formatShilling(r.sh_amount)} SH.` : null,
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
        amount: formatUsd(r.usd_amount ?? r.amount),
      }));
      return (
        <MobileReportView
          company={effectiveCompany}
          documentDate={today}
          preparedBy={preparedBy}
          bannerTitle={scopeLabel}
          bannerSubtitle="Daily Expenses Report"
          project={singleProjectInfo}
          metadataItems={meta}
          sectionTitle="Daily Expense Entries"
          transactionRows={rows}
          emptyMessage="No expenses found for the selected date range."
          summaryLeft={[{ label: 'Expense Count', value: String(dailyReport.count), tone: 'navy' }]}
          summaryRight={[{ label: 'Total Expenses (USD)', value: formatUsd(dailyReport.totalAmount), tone: 'navy' }]}
          formatUsd={formatUsd}
        />
      );
    }

    if (reportType === 'supplier-purchases' && supReport) {
      const supLabel =
        purchaseSupplierId === 'all'
          ? 'All Suppliers'
          : suppliers.find((s) => String(s.id) === purchaseSupplierId)?.name || 'Selected Supplier';
      const bannerTitle = singleProjectInfo
        ? `${singleProjectInfo.project_code} — ${singleProjectInfo.project_name}`
        : supLabel;
      const bannerSubtitle = singleProjectInfo ? `Supplier Purchases · ${supLabel}` : 'Supplier Purchase Report';
      const meta: MobileReportMetaItem[] = [
        { label: 'From:', value: purchaseFrom ? formatDisplayDate(purchaseFrom) : 'All Dates', icon: 'date' },
        { label: 'To:', value: purchaseTo ? formatDisplayDate(purchaseTo) : 'All Dates', icon: 'date' },
        { label: 'Orders:', value: String(supReport.count), icon: 'count' },
      ];
      const rows: MobileReportTransactionRow[] = supReport.rows.map((r) => ({
        key: `pur-${r.id}`,
        date: formatDisplayDate(r.purchase_date),
        badge: r.payment_status,
        badgeTone: r.payment_status === 'Paid' ? 'emerald' : 'amber',
        description: r.item_description,
        subline:
          [
            r.supplier_name,
            r.project_code,
            `${r.quantity} ${r.unit_label}`,
            r.sh_amount !== null && r.sh_amount !== undefined ? `${formatShilling(r.sh_amount)} SH.` : null,
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
        amount: formatUsd(r.usd_amount ?? r.total_amount),
      }));
      return (
        <MobileReportView
          company={effectiveCompany}
          documentDate={today}
          preparedBy={preparedBy}
          bannerTitle={bannerTitle}
          bannerSubtitle={bannerSubtitle}
          project={singleProjectInfo}
          metadataItems={meta}
          sectionTitle="Purchase Orders"
          transactionRows={rows}
          emptyMessage="No supplier purchases found for the selected filters."
          summaryLeft={[{ label: 'Purchase Orders', value: String(supReport.count), tone: 'navy' }]}
          summaryRight={[{ label: 'Total Purchased (USD)', value: formatUsd(supReport.totalAmount), tone: 'navy' }]}
          formatUsd={formatUsd}
        />
      );
    }

    if (reportType === 'all-projects' && allReport) {
      const meta: MobileReportMetaItem[] = [
        { label: 'Status Filter:', value: allProjectsStatus, icon: 'status', tone: 'navy' },
        {
          label: 'From:',
          value: allFrom ? formatDisplayDate(allFrom) : 'All Dates',
          icon: 'date',
        },
        { label: 'Projects:', value: String(allReport.projects.length), icon: 'count' },
      ];
      const projectRows: MobileReportProjectRow[] = allReport.projects.map((p) => ({
        key: `all-${p.id}`,
        code: p.project_code,
        name: p.project_name,
        status: p.status,
        contract: formatUsd(p.contract_amount),
        expenses: formatUsd(p.total_expenses),
        purchases: formatUsd(p.total_purchases),
        totalCost: formatUsd(p.total_project_cost),
        remaining: formatUsd(p.remaining_budget),
        profitLoss: p.has_financial_data ? formatUsd(p.net_profit) : '$0.00',
        profitPositive: p.net_profit >= 0,
        hasFinancialData: p.has_financial_data,
      }));
      const summaryLeft: MobileReportSummaryItem[] = [
        { label: 'Total Expenses (USD)', value: formatUsd(allReport.totals.totalExpenses) },
        { label: 'Total Purchases (USD)', value: formatUsd(allReport.totals.totalPurchases) },
        { label: 'Total Project Cost (USD)', value: formatUsd(allReport.totals.totalCost), tone: 'navy' },
      ];
      const summaryRight: MobileReportSummaryItem[] = [
        { label: 'Contract Amount (USD)', value: formatUsd(allReport.totals.contractAmount) },
        {
          label: 'Remaining Budget (USD)',
          value: formatUsd(allReport.totals.remainingBudget),
          tone: allReport.totals.remainingBudget >= 0 ? 'positive' : 'negative',
        },
        {
          label: 'Profit / Loss (USD)',
          value: allReport.totals.hasFinancialData ? formatUsd(allReport.totals.netProfit) : '$0.00',
          tone: !allReport.totals.hasFinancialData
            ? 'default'
            : allReport.totals.netProfit >= 0
            ? 'positive'
            : 'negative',
        },
      ];
      return (
        <MobileReportView
          company={effectiveCompany}
          documentDate={today}
          preparedBy={preparedBy}
          bannerTitle="All Projects Portfolio"
          bannerSubtitle={`Portfolio Status: ${allProjectsStatus}`}
          project={null}
          metadataItems={meta}
          sectionTitle="Projects Financial Summary"
          projectRows={projectRows}
          emptyMessage="No projects match the selected status filter."
          summaryLeft={summaryLeft}
          summaryRight={summaryRight}
          formatUsd={formatUsd}
        />
      );
    }

    if (reportType === 'profit-loss' && pnlReport) {
      const s = pnlReport.summary;
      const scopeLabel = singleProjectInfo
        ? `${singleProjectInfo.project_code} — ${singleProjectInfo.project_name}`
        : 'All Projects (Consolidated)';
      const meta: MobileReportMetaItem[] = [
        { label: 'From:', value: pnlFrom ? formatDisplayDate(pnlFrom) : 'All Dates', icon: 'date' },
        { label: 'To:', value: pnlTo ? formatDisplayDate(pnlTo) : 'All Dates', icon: 'date' },
        { label: 'Projects:', value: String(pnlReport.projects.length), icon: 'count' },
      ];
      const projectRows: MobileReportProjectRow[] = pnlReport.projects.map((p) => ({
        key: `pnl-${p.id}`,
        code: p.project_code,
        name: p.project_name,
        status: p.status,
        contract: formatUsd(p.contract_amount),
        expenses: formatUsd(p.total_expenses),
        purchases: formatUsd(p.total_purchases),
        totalCost: formatUsd(p.total_project_cost),
        remaining: formatUsd(p.remaining_budget),
        profitLoss: p.has_financial_data ? formatUsd(p.net_profit) : '$0.00',
        profitPositive: p.net_profit >= 0,
        hasFinancialData: p.has_financial_data,
      }));
      const summaryLeft: MobileReportSummaryItem[] = [
        { label: 'Total Expenses (USD)', value: formatUsd(s.totalExpenses) },
        { label: 'Total Purchases (USD)', value: formatUsd(s.totalPurchases) },
        {
          label: 'Total Project Cost (USD)',
          value: formatUsd(s.totalProjectCost ?? s.actualProjectCosts),
          tone: 'navy',
        },
      ];
      const summaryRight: MobileReportSummaryItem[] = [
        { label: 'Contract Amount (USD)', value: formatUsd(s.contractAmount) },
        {
          label: 'Remaining Budget (USD)',
          value: formatUsd(s.remainingBudget),
          tone: s.remainingBudget >= 0 ? 'positive' : 'negative',
        },
        {
          label: 'Profit / Loss (USD)',
          value: pnlReport.hasFinancialData ? formatUsd(s.netProfit) : '$0.00',
          tone: !pnlReport.hasFinancialData ? 'default' : s.netProfit >= 0 ? 'positive' : 'negative',
        },
      ];
      return (
        <MobileReportView
          company={effectiveCompany}
          documentDate={today}
          preparedBy={preparedBy}
          bannerTitle={scopeLabel}
          bannerSubtitle="Profit & Loss Statement"
          project={singleProjectInfo}
          metadataItems={meta}
          sectionTitle="Project Profit & Loss"
          projectRows={projectRows}
          emptyMessage="No projects available for the selected filter."
          summaryLeft={summaryLeft}
          summaryRight={summaryRight}
          formatUsd={formatUsd}
        />
      );
    }

    return (
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 text-center text-xs text-[#64748B] shadow-xs">
        Select a project or filter above to view the report.
      </div>
    );
  };

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Dynamic @page print orientation */}
      <style>{`@media print { @page { size: A4 ${orientation}; margin: 11mm 12mm; } }`}</style>

      {/* Controls Header */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 lg:gap-4">
        <div className="hidden lg:block">
          <h2 className="text-xl font-bold text-[#071E3D]">Financial Reports</h2>
          <p className="text-sm text-slate-500">
            Customize columns, choose currency display and A4 paper layout, then print or download as PDF.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 h-10 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span className="truncate">
              <span className="sm:hidden">Print A4</span>
              <span className="hidden sm:inline">Print A4 ({orientation === 'portrait' ? 'Vertical' : 'Horizontal'})</span>
            </span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={exporting || loading}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 h-10 text-xs sm:text-sm font-semibold text-white app-btn-gradient rounded-xl disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{exporting ? 'Generating...' : 'Download PDF'}</span>
          </button>
        </div>
      </div>

      {/* Report Type Selector, Filters, Paper Layout & Customize Report Columns */}
      <div className="no-print app-card p-3 sm:p-4 space-y-3 sm:space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl w-full xl:w-fit overflow-x-auto">
            {[
              { id: 'project-financial', label: 'A. Project Financial' },
              { id: 'daily-expenses', label: 'B. Daily Expenses' },
              { id: 'supplier-purchases', label: 'C. Supplier Purchases' },
              { id: 'all-projects', label: 'D. All Projects Summary' },
              { id: 'profit-loss', label: 'E. Profit & Loss Statement' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setReportType(item.id as ReportType)}
                className={`px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  reportType === item.id ? 'bg-white text-[#0B4A99] shadow-sm font-semibold' : 'text-slate-600 font-medium hover:text-[#071E3D]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="hidden md:flex flex-wrap items-center gap-3">
            {/* Paper Orientation Selector */}
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600">Paper Layout:</span>
              <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl">
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`px-2.5 py-1 text-xs rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    orientation === 'portrait' ? 'app-nav-active text-white font-semibold' : 'text-slate-600 font-medium hover:text-[#071E3D]'
                  }`}
                >
                  Portrait (Vertical)
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`px-2.5 py-1 text-xs rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    orientation === 'landscape' ? 'app-nav-active text-white font-semibold' : 'text-slate-600 font-medium hover:text-[#071E3D]'
                  }`}
                >
                  Landscape (Horizontal)
                </button>
              </div>
            </div>

            {/* Currency Display Selector */}
            {reportType !== 'all-projects' && reportType !== 'profit-loss' && (
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-600">Currency Display:</span>
                <select
                  value={currencyMode}
                  onChange={(e) => handleCurrencyModeChange(e.target.value as CurrencyDisplayMode)}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                >
                  <option value="both">Both (SH. &amp; USD)</option>
                  <option value="usd">US Dollar (USD)</option>
                  <option value="sh">Somaliland Shilling (SH.)</option>
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Report Specific Filters */}
        {reportType === 'project-financial' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Select Project</label>
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_code} — {p.project_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date From</label>
              <input
                type="date"
                value={projFrom}
                onChange={(e) => setProjFrom(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date To</label>
              <input
                type="date"
                value={projTo}
                onChange={(e) => setProjTo(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              />
            </div>
          </div>
        )}

        {reportType === 'daily-expenses' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date From</label>
              <input
                type="date"
                value={dailyFrom}
                onChange={(e) => setDailyFrom(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date To</label>
              <input
                type="date"
                value={dailyTo}
                onChange={(e) => setDailyTo(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Project</label>
              <select
                value={dailyProjectId}
                onChange={(e) => setDailyProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              >
                <option value="all">All Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_code} — {p.project_name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {reportType === 'supplier-purchases' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date From</label>
              <input
                type="date"
                value={purchaseFrom}
                onChange={(e) => setPurchaseFrom(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date To</label>
              <input
                type="date"
                value={purchaseTo}
                onChange={(e) => setPurchaseTo(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier</label>
              <select
                value={purchaseSupplierId}
                onChange={(e) => setPurchaseSupplierId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              >
                <option value="all">All Suppliers</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Project</label>
              <select
                value={purchaseProjectId}
                onChange={(e) => setPurchaseProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              >
                <option value="all">All Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_code} — {p.project_name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {reportType === 'all-projects' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Project Status</label>
              <select
                value={allProjectsStatus}
                onChange={(e) => setAllProjectsStatus(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Planning">Planning</option>
                <option value="On Hold">On Hold</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date From</label>
              <input
                type="date"
                value={allFrom}
                onChange={(e) => setAllFrom(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date To</label>
              <input
                type="date"
                value={allTo}
                onChange={(e) => setAllTo(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              />
            </div>
          </div>
        )}

        {reportType === 'profit-loss' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Project Scope</label>
              <select
                value={pnlProjectId}
                onChange={(e) => setPnlProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              >
                <option value="all">All Projects (Consolidated P&amp;L)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_code} — {p.project_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date From</label>
              <input
                type="date"
                value={pnlFrom}
                onChange={(e) => setPnlFrom(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date To</label>
              <input
                type="date"
                value={pnlTo}
                onChange={(e) => setPnlTo(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
              />
            </div>
          </div>
        )}

        {/* Mobile Collapsible PDF/Print Options Toggle */}
        <div className="md:hidden pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setMobileOptionsOpen((prev) => !prev)}
            className="w-full flex items-center justify-between text-xs font-semibold text-[#0B4A99] py-1"
          >
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>PDF Columns &amp; Paper Options</span>
            </span>
            {mobileOptionsOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>

        {/* Customize Report Columns & Paper Options */}
        <div className={`${mobileOptionsOpen ? 'block space-y-3' : 'hidden'} md:block pt-3 border-t border-slate-100`}>
          <div className="md:hidden flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl">
              <button
                type="button"
                onClick={() => setOrientation('portrait')}
                className={`px-2.5 py-1 text-xs rounded-lg transition-colors whitespace-nowrap ${
                  orientation === 'portrait' ? 'app-nav-active text-white font-semibold' : 'text-slate-600 font-medium'
                }`}
              >
                Portrait
              </button>
              <button
                type="button"
                onClick={() => setOrientation('landscape')}
                className={`px-2.5 py-1 text-xs rounded-lg transition-colors whitespace-nowrap ${
                  orientation === 'landscape' ? 'app-nav-active text-white font-semibold' : 'text-slate-600 font-medium'
                }`}
              >
                Landscape
              </button>
            </div>

            {reportType !== 'all-projects' && reportType !== 'profit-loss' && (
              <select
                value={currencyMode}
                onChange={(e) => handleCurrencyModeChange(e.target.value as CurrencyDisplayMode)}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-xl bg-[#F8FAFC] text-slate-800"
              >
                <option value="both">Both (SH. &amp; USD)</option>
                <option value="usd">US Dollar (USD)</option>
                <option value="sh">Somaliland Shilling (SH.)</option>
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#0F8FF4]" />
              <span className="text-xs font-bold text-[#071E3D]">Customize Report Columns</span>
              <span className="hidden sm:inline text-[11px] text-slate-500">
                (Unchecked columns are excluded from Print Preview and PDF download)
              </span>
            </div>
            <button
              type="button"
              onClick={selectAllColumns}
              className="text-xs font-semibold text-[#0B4A99] hover:underline cursor-pointer"
            >
              Show All Columns
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {REPORT_COLUMNS[reportType].map((col) => {
              const checked = selectedColumnsByReport[reportType].includes(col.key);
              const isOnlyLeft = checked && selectedColumnsByReport[reportType].length <= 1;
              return (
                <label
                  key={col.key}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer select-none transition-colors ${
                    checked
                      ? 'bg-[#EFF6FF] border-[#0F8FF4] text-[#0B4A99]'
                      : 'bg-[#F8FAFC] border-slate-200 text-slate-500 hover:bg-slate-100'
                  } ${isOnlyLeft ? 'opacity-70 cursor-not-allowed' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isOnlyLeft}
                    onChange={() => toggleColumn(col.key)}
                    className="rounded border-slate-300 text-[#0B4A99] focus:ring-[#0F8FF4]"
                  />
                  <span>{col.label}</span>
                </label>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile Report View (App / PWA) */}
      <div className="md:hidden print:hidden">{renderMobileReportContent()}</div>

      {/* Desktop & A4 Printable Preview Frame */}
      <div
        className={`hidden md:block print:block print-container bg-white border border-slate-200 rounded-lg p-4 sm:p-8 mx-auto shadow-sm transition-all ${
          orientation === 'landscape' ? 'max-w-[297mm]' : 'max-w-[210mm]'
        }`}
      >
        {/* Company Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5 pb-5 border-b-2 border-[#0F2342]">
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <CompanyLogo src={activeCompany?.logo_url} className="w-20 h-20 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight text-[#0F2342] leading-tight">
                {activeCompany?.company_name || 'A-MIISAAN CONSTRUCTION CO.'}
              </h1>
              <p className="text-xs text-slate-600 mt-0.5 leading-snug">{activeCompany?.address}</p>
              <p className="text-xs text-slate-600 leading-snug">
                {activeCompany?.phone} · {activeCompany?.email}
              </p>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0086D7] mt-1.5">
                {reportTitles[reportType]}
              </p>
            </div>
          </div>

          <div className="shrink-0 sm:min-w-[205px] bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 space-y-1 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500 font-medium">Date</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">{formatDisplayDate(today)}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500 font-medium">Prepared By</span>
              <span className="font-semibold text-slate-900 text-right">{preparedBy}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500 font-medium">Currency</span>
              <span className="font-mono font-semibold text-slate-900">USD ($)</span>
            </div>
            {singleProjectInfo && (
              <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-200">
                <span className="text-slate-500 font-medium">Project</span>
                <span className="font-mono font-bold text-[#0F2342]">{singleProjectInfo.project_code}</span>
              </div>
            )}
          </div>
        </div>

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">Generating report...</div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* REPORT A: PROJECT FINANCIAL */}
            {reportType === 'project-financial' && projReport && (
              <>
                {renderProjectInfoSection(projReport.project)}

                <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-4">
                    <span>
                      Location: <strong className="text-slate-900">{projReport.project.location || '—'}</strong>
                    </span>
                    <span>
                      Status: <strong className="text-slate-900">{projReport.project.status}</strong>
                    </span>
                  </div>
                  <span>
                    Transactions: <strong className="font-mono text-[#0F2342]">{projReport.transactions.length}</strong>
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-[#0F2342] text-white font-semibold">
                        {activeColumns.map((col) => (
                          <th
                            key={col.key}
                            className={`py-2 px-2.5 whitespace-nowrap ${col.align === 'right' ? 'text-right' : ''}`}
                          >
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {projReport.transactions.length === 0 ? (
                        <tr>
                          <td colSpan={activeColumns.length} className="py-8 text-center text-slate-500">
                            No transactions recorded for this project.
                          </td>
                        </tr>
                      ) : (
                        projReport.transactions.map((t, idx) => (
                          <tr key={`${t.category}-${t.id}-${idx}`} className="even:bg-slate-50/70">
                            {activeColumns.map((col) => {
                              switch (col.key) {
                                case 'date':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 font-mono whitespace-nowrap">
                                      {formatDisplayDate(t.date)}
                                    </td>
                                  );
                                case 'type':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 font-medium whitespace-nowrap">
                                      {t.category}
                                    </td>
                                  );
                                case 'description':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-slate-900">
                                      {t.description}
                                    </td>
                                  );
                                case 'method':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 whitespace-nowrap">
                                      {t.payment_method}
                                    </td>
                                  );
                                case 'ref':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 font-mono text-slate-500 whitespace-nowrap">
                                      {t.reference || '—'}
                                    </td>
                                  );
                                case 'currency':
                                  return (
                                    <td
                                      key={col.key}
                                      className="py-1.5 px-2.5 font-mono font-medium text-slate-700 whitespace-nowrap"
                                    >
                                      {t.currency || 'USD'}
                                    </td>
                                  );
                                case 'sh':
                                  return (
                                    <td
                                      key={col.key}
                                      className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap"
                                    >
                                      {t.sh_amount !== null && t.sh_amount !== undefined ? formatShilling(t.sh_amount) : '—'}
                                    </td>
                                  );
                                case 'usd':
                                  return (
                                    <td
                                      key={col.key}
                                      className="py-1.5 px-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap"
                                    >
                                      {formatUsd(t.usd_amount ?? t.amount)}
                                    </td>
                                  );
                                default:
                                  return null;
                              }
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end">
                  <div className="w-full sm:w-84 bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total Expenses (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(projReport.project.total_expenses)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total Purchases (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(projReport.project.total_purchases)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200">
                      <span className="font-bold text-slate-900">Total Project Cost (USD)</span>
                      <span className="font-mono font-bold text-[#0F2342] tabular-nums">
                        {formatUsd(projReport.project.total_project_cost)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Contract Amount (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(projReport.project.contract_amount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Remaining Budget (USD)</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          projReport.project.remaining_budget >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatUsd(projReport.project.remaining_budget)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-300">
                      <span className="font-bold text-[#0F2342]">Profit / Loss (USD)</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          !projReport.project.has_financial_data
                            ? 'text-slate-500'
                            : projReport.project.net_profit >= 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        {projReport.project.has_financial_data
                          ? formatUsd(projReport.project.net_profit)
                          : '$0.00 (No financial data)'}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* REPORT B: DAILY EXPENSES */}
            {reportType === 'daily-expenses' && dailyReport && (
              <>
                {singleProjectInfo && renderProjectInfoSection(singleProjectInfo)}

                <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap gap-4">
                    <span>
                      From:{' '}
                      <strong className="font-mono text-slate-900">
                        {dailyFrom ? formatDisplayDate(dailyFrom) : 'All Dates'}
                      </strong>
                    </span>
                    <span>
                      To:{' '}
                      <strong className="font-mono text-slate-900">
                        {dailyTo ? formatDisplayDate(dailyTo) : 'All Dates'}
                      </strong>
                    </span>
                    <span>
                      Scope:{' '}
                      <strong className="text-slate-900">
                        {singleProjectInfo
                          ? `${singleProjectInfo.project_code} — ${singleProjectInfo.project_name}`
                          : 'All Projects'}
                      </strong>
                    </span>
                  </div>
                  <div className="px-2.5 py-1 bg-[#0F2342] text-white rounded font-mono font-semibold text-xs">
                    Expense Count: {dailyReport.count}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-[#0F2342] text-white font-semibold">
                        {activeColumns.map((col) => (
                          <th
                            key={col.key}
                            className={`py-2 px-2.5 whitespace-nowrap ${col.align === 'right' ? 'text-right' : ''}`}
                          >
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {dailyReport.rows.length === 0 ? (
                        <tr>
                          <td colSpan={activeColumns.length} className="py-8 text-center text-slate-500">
                            No expenses found for the selected date range.
                          </td>
                        </tr>
                      ) : (
                        dailyReport.rows.map((r) => (
                          <tr key={r.id} className="even:bg-slate-50/70">
                            {activeColumns.map((col) => {
                              switch (col.key) {
                                case 'date':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 font-mono whitespace-nowrap">
                                      {formatDisplayDate(r.expense_date)}
                                    </td>
                                  );
                                case 'project':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 whitespace-nowrap">
                                      <strong className="font-mono text-[#0F2342]">{r.project_code}</strong> · {r.project_name}
                                    </td>
                                  );
                                case 'type':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-slate-700 whitespace-nowrap">
                                      {r.expense_type || 'Other Project Expenses'}
                                    </td>
                                  );
                                case 'description':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-slate-900">
                                      {r.description}
                                    </td>
                                  );
                                case 'method':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 whitespace-nowrap">
                                      {r.payment_method}
                                    </td>
                                  );
                                case 'ref':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 font-mono text-slate-500 whitespace-nowrap">
                                      {r.reference_number || '—'}
                                    </td>
                                  );
                                case 'currency':
                                  return (
                                    <td
                                      key={col.key}
                                      className="py-1.5 px-2.5 font-mono font-medium text-slate-700 whitespace-nowrap"
                                    >
                                      {r.currency || 'USD'}
                                    </td>
                                  );
                                case 'sh':
                                  return (
                                    <td
                                      key={col.key}
                                      className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap"
                                    >
                                      {r.sh_amount !== null && r.sh_amount !== undefined ? formatShilling(r.sh_amount) : '—'}
                                    </td>
                                  );
                                case 'usd':
                                  return (
                                    <td
                                      key={col.key}
                                      className="py-1.5 px-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap"
                                    >
                                      {formatUsd(r.usd_amount ?? r.amount)}
                                    </td>
                                  );
                                default:
                                  return null;
                              }
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end">
                  <div className="w-full sm:w-80 bg-slate-50 border border-slate-200 rounded-md p-3.5 flex justify-between text-xs">
                    <span className="font-bold text-[#0F2342]">Total Period Expenses (USD)</span>
                    <span className="font-mono font-bold text-[#0F2342] tabular-nums">
                      {formatUsd(dailyReport.totalAmount)}
                    </span>
                  </div>
                </div>
              </>
            )}

            {/* REPORT C: SUPPLIER PURCHASES */}
            {reportType === 'supplier-purchases' && supReport && (
              <>
                {singleProjectInfo && renderProjectInfoSection(singleProjectInfo)}

                <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap gap-4">
                    <span>
                      From:{' '}
                      <strong className="font-mono text-slate-900">
                        {purchaseFrom ? formatDisplayDate(purchaseFrom) : 'All Dates'}
                      </strong>
                    </span>
                    <span>
                      To:{' '}
                      <strong className="font-mono text-slate-900">
                        {purchaseTo ? formatDisplayDate(purchaseTo) : 'All Dates'}
                      </strong>
                    </span>
                    <span>
                      Scope:{' '}
                      <strong className="text-slate-900">
                        {singleProjectInfo
                          ? `${singleProjectInfo.project_code} — ${singleProjectInfo.project_name}`
                          : 'All Projects'}
                      </strong>
                    </span>
                  </div>
                  <div className="px-2.5 py-1 bg-[#0F2342] text-white rounded font-mono font-semibold text-xs">
                    Purchase Orders: {supReport.count}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-[#0F2342] text-white font-semibold">
                        {activeColumns.map((col) => (
                          <th
                            key={col.key}
                            className={`py-2 px-2.5 whitespace-nowrap ${col.align === 'right' ? 'text-right' : ''}`}
                          >
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {supReport.rows.length === 0 ? (
                        <tr>
                          <td colSpan={activeColumns.length} className="py-8 text-center text-slate-500">
                            No supplier purchases found for the selected filters.
                          </td>
                        </tr>
                      ) : (
                        supReport.rows.map((r) => (
                          <tr key={r.id} className="even:bg-slate-50/70">
                            {activeColumns.map((col) => {
                              switch (col.key) {
                                case 'date':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 font-mono whitespace-nowrap">
                                      {formatDisplayDate(r.purchase_date)}
                                    </td>
                                  );
                                case 'supplier':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 font-medium text-slate-900">
                                      {r.supplier_name}
                                    </td>
                                  );
                                case 'project':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 whitespace-nowrap font-mono text-[#0F2342]">
                                      {r.project_code}
                                    </td>
                                  );
                                case 'description':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-slate-800">
                                      {r.item_description}
                                    </td>
                                  );
                                case 'qty':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                      {r.quantity} {r.unit_label}
                                    </td>
                                  );
                                case 'status':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 whitespace-nowrap">
                                      {r.payment_status}
                                    </td>
                                  );
                                case 'currency':
                                  return (
                                    <td
                                      key={col.key}
                                      className="py-1.5 px-2.5 font-mono font-medium text-slate-700 whitespace-nowrap"
                                    >
                                      {r.currency || 'USD'}
                                    </td>
                                  );
                                case 'sh':
                                  return (
                                    <td
                                      key={col.key}
                                      className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap"
                                    >
                                      {r.sh_amount !== null && r.sh_amount !== undefined ? formatShilling(r.sh_amount) : '—'}
                                    </td>
                                  );
                                case 'usd':
                                  return (
                                    <td
                                      key={col.key}
                                      className="py-1.5 px-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap"
                                    >
                                      {formatUsd(r.usd_amount ?? r.total_amount)}
                                    </td>
                                  );
                                default:
                                  return null;
                              }
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end">
                  <div className="w-full sm:w-80 bg-slate-50 border border-slate-200 rounded-md p-3.5 flex justify-between text-xs">
                    <span className="font-bold text-[#0F2342]">Total Purchased Amount (USD)</span>
                    <span className="font-mono font-bold text-[#0F2342] tabular-nums">
                      {formatUsd(supReport.totalAmount)}
                    </span>
                  </div>
                </div>
              </>
            )}

            {/* REPORT D: ALL PROJECTS (never displays single-project information block) */}
            {reportType === 'all-projects' && allReport && (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-[#0F2342] text-white font-semibold">
                        {activeColumns.map((col) => (
                          <th
                            key={col.key}
                            className={`py-2 px-2.5 whitespace-nowrap ${col.align === 'right' ? 'text-right' : ''}`}
                          >
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {allReport.projects.length === 0 ? (
                        <tr>
                          <td colSpan={activeColumns.length} className="py-8 text-center text-slate-500">
                            No projects match the selected status filter.
                          </td>
                        </tr>
                      ) : (
                        allReport.projects.map((p) => (
                          <tr key={p.id} className="even:bg-slate-50/70">
                            {activeColumns.map((col) => {
                              switch (col.key) {
                                case 'code':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 font-mono font-semibold text-[#0F2342] whitespace-nowrap">
                                      {p.project_code}
                                    </td>
                                  );
                                case 'name':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-slate-900">
                                      <span className="font-medium">{p.project_name}</span>
                                      <span className="block text-[10px] text-slate-500">
                                        {p.client_name} · {p.status}
                                      </span>
                                    </td>
                                  );
                                case 'expenses':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                      {formatUsd(p.total_expenses)}
                                    </td>
                                  );
                                case 'purchases':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                      {formatUsd(p.total_purchases)}
                                    </td>
                                  );
                                case 'total_cost':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-right font-mono font-semibold text-rose-700 tabular-nums whitespace-nowrap">
                                      {formatUsd(p.total_project_cost)}
                                    </td>
                                  );
                                case 'contract':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                                      {formatUsd(p.contract_amount)}
                                    </td>
                                  );
                                case 'budget':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                      {formatUsd(p.project_budget)}
                                    </td>
                                  );
                                case 'remaining':
                                  return (
                                    <td
                                      key={col.key}
                                      className={`py-1.5 px-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                                        p.remaining_budget >= 0 ? 'text-blue-700' : 'text-red-700'
                                      }`}
                                    >
                                      {formatUsd(p.remaining_budget)}
                                    </td>
                                  );
                                case 'net_profit':
                                  return (
                                    <td
                                      key={col.key}
                                      className={`py-1.5 px-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                                        !p.has_financial_data
                                          ? 'text-slate-500 font-normal'
                                          : p.net_profit >= 0
                                          ? 'text-emerald-700'
                                          : 'text-red-700'
                                      }`}
                                    >
                                      {p.has_financial_data ? formatUsd(p.net_profit) : '$0.00 (No data)'}
                                    </td>
                                  );
                                default:
                                  return null;
                              }
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end">
                  <div className="w-full sm:w-84 bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total Expenses (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(allReport.totals.totalExpenses)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total Purchases (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(allReport.totals.totalPurchases)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-slate-200">
                      <span className="font-bold text-slate-900">Total Project Cost (USD)</span>
                      <span className="font-mono font-bold text-[#0F2342] tabular-nums">
                        {formatUsd(allReport.totals.totalCost)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total Contract Amount (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(allReport.totals.contractAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total Allocated Budget (USD)</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatUsd(allReport.totals.projectBudget)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Remaining Portfolio Budget (USD)</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          allReport.totals.remainingBudget >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatUsd(allReport.totals.remainingBudget)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-300">
                      <span className="font-bold text-[#0F2342]">Profit / Loss (USD)</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          !allReport.totals.hasFinancialData
                            ? 'text-slate-500'
                            : allReport.totals.netProfit >= 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        {allReport.totals.hasFinancialData
                          ? formatUsd(allReport.totals.netProfit)
                          : '$0.00 (No financial data)'}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* REPORT E: PROFIT & LOSS STATEMENT */}
            {reportType === 'profit-loss' && pnlReport && (
              <>
                {singleProjectInfo && renderProjectInfoSection(singleProjectInfo)}

                <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap gap-4">
                    <span>
                      Scope:{' '}
                      <strong className="text-slate-900">
                        {singleProjectInfo
                          ? `${singleProjectInfo.project_code} — ${singleProjectInfo.project_name}`
                          : 'All Projects (Consolidated)'}
                      </strong>
                    </span>
                    <span>
                      From:{' '}
                      <strong className="font-mono text-slate-900">
                        {pnlFrom ? formatDisplayDate(pnlFrom) : 'All Dates'}
                      </strong>
                    </span>
                    <span>
                      To:{' '}
                      <strong className="font-mono text-slate-900">
                        {pnlTo ? formatDisplayDate(pnlTo) : 'All Dates'}
                      </strong>
                    </span>
                  </div>
                  {!pnlReport.hasFinancialData && (
                    <span className="px-2.5 py-1 bg-slate-200 text-slate-700 rounded font-semibold text-xs">
                      No financial data recorded
                    </span>
                  )}
                </div>

                {/* Structured Income Statement */}
                <div className="border border-slate-300 rounded-md overflow-hidden text-xs">
                  <div className="bg-[#0F2342] text-white font-bold px-3.5 py-2 uppercase tracking-wider text-[11px]">
                    Profit &amp; Loss Summary (Contract Amount − Total Project Cost)
                  </div>
                  <div className="divide-y divide-slate-200">
                    <div className="flex justify-between px-3.5 py-2 bg-emerald-50/40">
                      <span className="font-semibold text-slate-800">Total Contract Amount (USD)</span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {formatUsd(pnlReport.summary.contractAmount)}
                      </span>
                    </div>

                    <div className="flex justify-between px-3.5 py-2">
                      <span className="text-slate-700">Less: Total Expenses (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(pnlReport.summary.totalExpenses)}
                      </span>
                    </div>

                    <div className="flex justify-between px-3.5 py-2">
                      <span className="text-slate-700">Less: Total Purchases (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(pnlReport.summary.totalPurchases)}
                      </span>
                    </div>

                    <div className="flex justify-between px-3.5 py-2 bg-rose-50/40 font-semibold">
                      <span className="text-slate-900">Total Project Cost (Expenses + Purchases)</span>
                      <span className="font-mono text-rose-700 tabular-nums">
                        ({formatUsd(pnlReport.summary.totalProjectCost ?? pnlReport.summary.actualProjectCosts)})
                      </span>
                    </div>

                    <div className="flex justify-between px-3.5 py-2.5 bg-slate-100 font-bold text-sm">
                      <span className="text-[#0F2342]">Profit / Loss (Contract Amount − Total Project Cost)</span>
                      <span
                        className={`font-mono tabular-nums ${
                          !pnlReport.hasFinancialData
                            ? 'text-slate-500'
                            : pnlReport.summary.netProfit >= 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        {pnlReport.hasFinancialData ? formatUsd(pnlReport.summary.netProfit) : '$0.00 (No financial data)'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Project-level P&L Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-[#0F2342] text-white font-semibold">
                        {activeColumns.map((col) => (
                          <th
                            key={col.key}
                            className={`py-2 px-2.5 whitespace-nowrap ${col.align === 'right' ? 'text-right' : ''}`}
                          >
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {pnlReport.projects.length === 0 ? (
                        <tr>
                          <td colSpan={activeColumns.length} className="py-8 text-center text-slate-500">
                            No projects available for the selected filter.
                          </td>
                        </tr>
                      ) : (
                        pnlReport.projects.map((p) => (
                          <tr key={p.id} className="even:bg-slate-50/70">
                            {activeColumns.map((col) => {
                              switch (col.key) {
                                case 'code':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 font-mono font-semibold text-[#0F2342] whitespace-nowrap">
                                      {p.project_code}
                                    </td>
                                  );
                                case 'name':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-slate-900">
                                      <span className="font-medium">{p.project_name}</span>
                                      <span className="block text-[10px] text-slate-500">{p.status}</span>
                                    </td>
                                  );
                                case 'contract':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                                      {formatUsd(p.contract_amount)}
                                    </td>
                                  );
                                case 'expenses':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                      {formatUsd(p.total_expenses)}
                                    </td>
                                  );
                                case 'purchases':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                      {formatUsd(p.total_purchases)}
                                    </td>
                                  );
                                case 'total_cost':
                                  return (
                                    <td key={col.key} className="py-1.5 px-2.5 text-right font-mono font-semibold text-rose-700 tabular-nums whitespace-nowrap">
                                      {formatUsd(p.total_project_cost)}
                                    </td>
                                  );
                                case 'net_profit':
                                  return (
                                    <td
                                      key={col.key}
                                      className={`py-1.5 px-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                                        !p.has_financial_data
                                          ? 'text-slate-500 font-normal'
                                          : p.net_profit >= 0
                                          ? 'text-emerald-700'
                                          : 'text-red-700'
                                      }`}
                                    >
                                      {p.has_financial_data ? formatUsd(p.net_profit) : '$0.00 (No financial data)'}
                                    </td>
                                  );
                                case 'remaining':
                                  return (
                                    <td
                                      key={col.key}
                                      className={`py-1.5 px-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                                        p.remaining_budget >= 0 ? 'text-blue-700' : 'text-red-700'
                                      }`}
                                    >
                                      {formatUsd(p.remaining_budget)}
                                    </td>
                                  );
                                default:
                                  return null;
                              }
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* 6-Row Financial Summary Box */}
                <div className="flex justify-end">
                  <div className="w-full sm:w-84 bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total Expenses (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(pnlReport.summary.totalExpenses)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total Purchases (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(pnlReport.summary.totalPurchases)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200">
                      <span className="font-bold text-slate-900">Total Project Cost (USD)</span>
                      <span className="font-mono font-bold text-[#0F2342] tabular-nums">
                        {formatUsd(pnlReport.summary.totalProjectCost ?? pnlReport.summary.actualProjectCosts)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Contract Amount (USD)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatUsd(pnlReport.summary.contractAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Remaining Budget (USD)</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          pnlReport.summary.remainingBudget >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatUsd(pnlReport.summary.remainingBudget)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-300">
                      <span className="font-bold text-[#0F2342]">Profit / Loss (USD)</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          !pnlReport.hasFinancialData
                            ? 'text-slate-500'
                            : pnlReport.summary.netProfit >= 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        {pnlReport.hasFinancialData ? formatUsd(pnlReport.summary.netProfit) : '$0.00 (No financial data)'}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Signature & Footer */}
        <div className="mt-10 pt-5 border-t border-slate-200 grid grid-cols-2 gap-8 text-xs">
          <div>
            <div className="border-t border-slate-400 w-48 pt-1.5">
              <p className="font-semibold text-slate-900">Prepared By: {preparedBy}</p>
              <p className="text-slate-500">Accountant / Finance Office</p>
            </div>
          </div>
          <div className="flex justify-end">
            <div className="border-t border-slate-400 w-48 pt-1.5 text-right">
              <p className="font-semibold text-slate-900">{activeCompany?.signature_name}</p>
              <p className="text-slate-500">{activeCompany?.signature_title}</p>
            </div>
          </div>
        </div>

        <div className="mt-6 pt-2.5 border-t border-slate-200 text-center text-[11px] text-slate-500">
          {activeCompany?.footer_text}
        </div>
      </div>
    </div>
  );
}
