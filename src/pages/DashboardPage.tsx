import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  AreaChart,
  Area,
  Cell,
} from 'recharts';
import { motion } from 'motion/react';
import {
  Building2,
  Receipt,
  ShoppingCart,
  FileSpreadsheet,
  Wallet,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  ArrowUpRight,
  Plus,
  Filter,
  RotateCcw,
} from 'lucide-react';
import { api, extractApiError } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { formatDisplayDate, formatUsd } from '../utils/format.ts';

interface DashboardResponse {
  summary: {
    totalProjects: number;
    totalContractAmount: number;
    recognizedRevenue: number;
    unrecognizedContractValue: number;
    totalExpenses: number;
    directExpenses: number;
    operatingExpenses: number;
    totalPurchases: number | null;
    materialsConsumed: number | null;
    directProjectCosts: number;
    grossProfit: number;
    netProfit: number;
    totalQuotations: number | null;
    totalBudget: number;
    actualProjectCosts: number;
    totalProjectCost: number;
    remainingBalance: number;
    totalProfit: number | null;
    hasFinancialData: boolean;
    deduplicatedCount: number;
    deduplicatedAmount: number;
    calculableProfitCount: number;
    pendingRevenueCount: number;
  };
  projectsBreakdown: Array<{
    id: number;
    project_code: string;
    project_name: string;
    status: string;
    is_approved_contract: boolean;
    contract_amount: number;
    recognized_revenue: number;
    budget: number;
    expenses: number;
    direct_expenses: number;
    operating_expenses: number;
    purchases: number;
    materials_consumed: number;
    direct_project_costs: number;
    gross_profit: number;
    net_profit: number;
    total_cost: number;
    remaining_budget: number;
    has_financial_data: boolean;
  }>;
  monthlyTrend: Array<{
    month: string;
    revenue: number;
    expenses: number;
    purchases: number;
    directCosts: number;
    operatingExpenses: number;
    total: number;
    netProfit: number;
  }>;
  recentTransactions: Array<{
    id: string;
    date: string;
    type: 'Revenue' | 'Expense' | 'Purchase';
    project_code: string;
    project_name: string;
    description: string;
    amount: number;
  }>;
}

type StatusFilter = 'All' | 'Active' | 'Planning' | 'Completed' | 'On Hold';
type TrendView = 'pnl' | 'costs';
type TxFilter = 'All' | 'Revenue' | 'Expense' | 'Purchase';

export function DashboardPage() {
  const { hasPermission } = useAuth();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [allProjectsList, setAllProjectsList] = useState<Array<{ id: number; project_code: string; project_name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Filters
  const [projectIdFilter, setProjectIdFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [trendView, setTrendView] = useState<TrendView>('pnl');
  const [txFilter, setTxFilter] = useState<TxFilter>('All');

  const loadDashboard = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await api.get<DashboardResponse>('/dashboard', {
          params: {
            from: dateFrom || undefined,
            to: dateTo || undefined,
            projectId: projectIdFilter !== 'all' ? projectIdFilter : undefined,
          },
        });
        if (!res.data || typeof res.data !== 'object' || !res.data.summary || !Array.isArray(res.data.projectsBreakdown)) {
          throw new Error('Unexpected response from backend API.');
        }
        setData({
          ...res.data,
          monthlyTrend: Array.isArray(res.data.monthlyTrend) ? res.data.monthlyTrend : [],
          recentTransactions: Array.isArray(res.data.recentTransactions) ? res.data.recentTransactions : [],
        });
        if (projectIdFilter === 'all' && !dateFrom && !dateTo) {
          setAllProjectsList(
            res.data.projectsBreakdown.map((p) => ({
              id: p.id,
              project_code: p.project_code,
              project_name: p.project_name,
            }))
          );
        }
        setError('');
      } catch (err) {
        setError(extractApiError(err, 'Failed to load dashboard summary.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [dateFrom, dateTo, projectIdFilter]
  );

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  // Populate project selector options cleanly on first load if filtered initially
  useEffect(() => {
    if (allProjectsList.length === 0) {
      api
        .get<Array<{ id: number; project_code: string; project_name: string }>>('/projects')
        .then((res) => {
          setAllProjectsList(res.data.map((p) => ({ id: p.id, project_code: p.project_code, project_name: p.project_name })));
        })
        .catch(() => {
          // Non-fatal if user lacks projects route permission; fallback to dashboard breakdown
        });
    }
  }, [allProjectsList.length]);

  const filteredProjects = useMemo(() => {
    if (!data) return [];
    if (statusFilter === 'All') return data.projectsBreakdown;
    return data.projectsBreakdown.filter((p) => p.status === statusFilter);
  }, [data, statusFilter]);

  const filteredTransactions = useMemo(() => {
    if (!data) return [];
    if (txFilter === 'All') return data.recentTransactions;
    return data.recentTransactions.filter((t) => t.type === txFilter);
  }, [data, txFilter]);

  const projectIdByCode = useMemo(() => {
    if (!data) return new Map<string, number>();
    return new Map(data.projectsBreakdown.map((p) => [p.project_code, p.id]));
  }, [data]);

  const hasActiveFilter = projectIdFilter !== 'all' || Boolean(dateFrom) || Boolean(dateTo);

  const resetFilters = () => {
    setProjectIdFilter('all');
    setDateFrom('');
    setDateTo('');
  };

  if (loading && !data) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <div className="h-32 sm:h-24 bg-gradient-to-r from-[#0F2342] to-[#1e3a6e] rounded-2xl animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-28 sm:h-32 bg-white border border-slate-200 rounded-xl animate-pulse p-4 sm:p-5" />
          ))}
        </div>
        <div className="h-64 sm:h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-6 text-sm text-red-700">
        {error || 'Dashboard data unavailable.'}
      </div>
    );
  }

  const { summary, monthlyTrend } = data;
  const totalCost = summary.totalProjectCost ?? summary.actualProjectCosts ?? 0;
  const totalPurchasesVal = summary.totalPurchases ?? 0;
  const utilizationPct =
    summary.totalBudget > 0 ? Math.min(100, Math.round((totalCost / summary.totalBudget) * 100)) : 0;
  const expensesShare =
    totalCost > 0 ? Math.round((summary.totalExpenses / totalCost) * 100) : 0;
  const purchasesShare =
    totalCost > 0 ? 100 - expensesShare : 0;
  const profitLoss = summary.totalProfit ?? summary.netProfit ?? 0;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Executive Color Banner Header */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="relative overflow-hidden rounded-2xl sm:rounded-xl bg-gradient-to-br sm:bg-gradient-to-r from-[#0F2342] via-[#163461] to-[#1D4E89] text-white p-4 sm:p-6 shadow-sm"
      >
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 sm:gap-4">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-white">
              Company Financial Overview
            </h2>
            <p className="text-xs sm:text-sm text-slate-100 mt-1 sm:mt-1.5 leading-relaxed">
              Live project budgets, operating expenses, supplier procurement, and net balances in USD ($).
            </p>
          </div>

          <div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadDashboard(true)}
              disabled={refreshing}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 min-h-[40px] py-2 text-[11px] sm:text-xs font-medium text-white bg-white/10 hover:bg-white/20 border border-white/20 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            {hasPermission('expenses') && (
              <Link
                to="/expenses"
                className="inline-flex items-center justify-center gap-1 px-2 sm:px-4 min-h-[40px] py-2 text-[11px] sm:text-xs font-semibold text-[#0F2342] bg-amber-400 hover:bg-amber-300 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Record Expense</span>
              </Link>
            )}
            {hasPermission('purchases') && (
              <Link
                to="/purchases"
                className="inline-flex items-center justify-center gap-1 px-2 sm:px-4 min-h-[40px] py-2 text-[11px] sm:text-xs font-semibold text-white bg-emerald-500 hover:bg-emerald-400 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Record Purchase</span>
              </Link>
            )}
            {hasPermission('reports') && (
              <Link
                to="/reports"
                className="col-span-full sm:col-auto inline-flex items-center justify-center gap-1.5 px-4 min-h-[40px] py-2 text-xs font-medium text-white bg-white/12 hover:bg-white/20 border border-white/20 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap"
              >
                <span>Reports</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </Link>
            )}
          </div>
        </div>
      </motion.div>

      {/* 7-Card KPI Overview Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {/* Card 1: TOTAL PROJECTS */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.03 }}
          whileHover={{ y: -2 }}
          className="bg-white border border-slate-200 border-t-4 border-t-[#0F2342] rounded-xl p-3.5 sm:p-5 shadow-xs hover:shadow-md transition-shadow"
        >
          <div className="flex items-start justify-between gap-2 sm:gap-3">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-slate-500 leading-tight">
                TOTAL PROJECTS
              </p>
              <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-bold text-[#0F2342] font-mono tabular-nums truncate">
                {summary.totalProjects}
              </p>
            </div>
            <div className="p-2 sm:p-2.5 rounded-lg bg-indigo-50 text-[#0F2342] shrink-0">
              <Building2 className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="mt-3 sm:mt-4 flex items-center justify-between text-[11px] sm:text-xs text-slate-500 gap-1.5">
            <span className="truncate">Active &amp; planned contracts</span>
            {hasPermission('projects') && (
              <Link to="/projects" className="text-[#0F2342] font-semibold hover:underline shrink-0">
                View
              </Link>
            )}
          </div>
        </motion.div>

        {/* Card 2: TOTAL EXPENSES */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.06 }}
          whileHover={{ y: -2 }}
          className="bg-white border border-slate-200 border-t-4 border-t-rose-500 rounded-xl p-3.5 sm:p-5 shadow-xs hover:shadow-md transition-shadow"
        >
          <div className="flex items-start justify-between gap-2 sm:gap-3">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-slate-500 leading-tight">
                TOTAL EXPENSES
              </p>
              <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-bold text-rose-700 font-mono tabular-nums truncate">
                {formatUsd(summary.totalExpenses)}
              </p>
            </div>
            <div className="p-2 sm:p-2.5 rounded-lg bg-rose-50 text-rose-600 shrink-0">
              <Receipt className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="mt-3 sm:mt-4 flex items-center justify-between text-[11px] sm:text-xs text-slate-500 gap-1.5">
            <span className="truncate">{expensesShare}% of total project spend</span>
            {hasPermission('expenses') && (
              <Link to="/expenses" className="text-rose-700 font-semibold hover:underline shrink-0">
                Ledger
              </Link>
            )}
          </div>
        </motion.div>

        {/* Card 3: TOTAL PURCHASES */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.09 }}
          whileHover={{ y: -2 }}
          className="bg-white border border-slate-200 border-t-4 border-t-amber-500 rounded-xl p-3.5 sm:p-5 shadow-xs hover:shadow-md transition-shadow"
        >
          <div className="flex items-start justify-between gap-2 sm:gap-3">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-slate-500 leading-tight">
                TOTAL PURCHASES
              </p>
              <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-bold text-amber-700 font-mono tabular-nums truncate">
                {summary.totalPurchases !== null ? formatUsd(totalPurchasesVal) : 'Restricted'}
              </p>
            </div>
            <div className="p-2 sm:p-2.5 rounded-lg bg-amber-50 text-amber-600 shrink-0">
              <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="mt-3 sm:mt-4 flex items-center justify-between text-[11px] sm:text-xs text-slate-500 gap-1.5">
            <span className="truncate">{purchasesShare}% of total project spend</span>
            {hasPermission('purchases') && (
              <Link to="/purchases" className="text-amber-700 font-semibold hover:underline shrink-0">
                Orders
              </Link>
            )}
          </div>
        </motion.div>

        {/* Card 4: TOTAL QUOTATIONS */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.12 }}
          whileHover={{ y: -2 }}
          className="bg-white border border-slate-200 border-t-4 border-t-sky-500 rounded-xl p-3.5 sm:p-5 shadow-xs hover:shadow-md transition-shadow"
        >
          <div className="flex items-start justify-between gap-2 sm:gap-3">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-slate-500 leading-tight">
                TOTAL QUOTATIONS
              </p>
              <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-bold text-sky-700 font-mono tabular-nums truncate">
                {summary.totalQuotations !== null ? summary.totalQuotations : '—'}
              </p>
            </div>
            <div className="p-2 sm:p-2.5 rounded-lg bg-sky-50 text-sky-600 shrink-0">
              <FileSpreadsheet className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="mt-3 sm:mt-4 flex items-center justify-between text-[11px] sm:text-xs text-slate-500 gap-1.5">
            <span className="truncate">Live linked project summaries</span>
            {hasPermission('quotations') && (
              <Link to="/quotations" className="text-sky-700 font-semibold hover:underline shrink-0">
                Open
              </Link>
            )}
          </div>
        </motion.div>

        {/* Card 5: TOTAL BUDGET */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.15 }}
          whileHover={{ y: -2 }}
          className="bg-white border border-slate-200 border-t-4 border-t-blue-600 rounded-xl p-3.5 sm:p-5 shadow-xs hover:shadow-md transition-shadow"
        >
          <div className="flex items-start justify-between gap-2 sm:gap-3">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-slate-500 leading-tight">
                TOTAL BUDGET
              </p>
              <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-bold text-blue-700 font-mono tabular-nums truncate">
                {formatUsd(summary.totalBudget)}
              </p>
            </div>
            <div className="p-2 sm:p-2.5 rounded-lg bg-blue-50 text-blue-700 shrink-0">
              <Wallet className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="mt-3 sm:mt-4">
            <div className="flex items-center justify-between text-[11px] sm:text-xs text-slate-500 mb-1.5">
              <span>Utilization</span>
              <span className="font-mono font-semibold text-slate-800">{utilizationPct}%</span>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  utilizationPct > 95 ? 'bg-red-500' : utilizationPct > 75 ? 'bg-amber-500' : 'bg-blue-600'
                }`}
                style={{ width: `${utilizationPct}%` }}
              />
            </div>
          </div>
        </motion.div>

        {/* Card 6: REMAINING BALANCE */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.18 }}
          whileHover={{ y: -2 }}
          className={`bg-white border border-slate-200 border-t-4 ${
            summary.remainingBalance >= 0 ? 'border-t-emerald-500' : 'border-t-red-600'
          } rounded-xl p-3.5 sm:p-5 shadow-xs hover:shadow-md transition-shadow`}
        >
          <div className="flex items-start justify-between gap-2 sm:gap-3">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-slate-500 leading-tight">
                REMAINING BALANCE
              </p>
              <p
                className={`mt-1.5 sm:mt-2 text-lg sm:text-2xl font-bold font-mono tabular-nums truncate ${
                  summary.remainingBalance >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatUsd(summary.remainingBalance)}
              </p>
            </div>
            <div
              className={`p-2 sm:p-2.5 rounded-lg shrink-0 ${
                summary.remainingBalance >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'
              }`}
            >
              {summary.remainingBalance >= 0 ? (
                <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <TrendingDown className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </div>
          </div>
          <div className="mt-3 sm:mt-4 text-[11px] sm:text-xs text-slate-500 font-mono truncate">
            Total Cost: {formatUsd(totalCost)}
          </div>
        </motion.div>

        {/* Card 7: TOTAL PROFIT / LOSS (USD) */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.21 }}
          whileHover={{ y: -2 }}
          className={`bg-white border border-slate-200 border-t-4 ${
            !summary.hasFinancialData
              ? 'border-t-slate-400'
              : profitLoss >= 0
              ? 'border-t-emerald-600'
              : 'border-t-red-600'
          } rounded-xl p-3.5 sm:p-5 col-span-2 shadow-xs hover:shadow-md transition-shadow`}
        >
          <div className="flex flex-row items-center justify-between gap-3 sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                TOTAL PROFIT / LOSS (USD)
              </p>
              <p
                className={`mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums truncate ${
                  !summary.hasFinancialData
                    ? 'text-slate-700'
                    : profitLoss >= 0
                    ? 'text-emerald-700'
                    : 'text-red-700'
                }`}
              >
                {formatUsd(summary.hasFinancialData ? profitLoss : 0)}
              </p>
              <p className="mt-1.5 sm:mt-2 text-[10.5px] sm:text-xs text-slate-500 leading-snug">
                Calculated as Contract Amount − Total Project Cost.
              </p>
            </div>

            <div className="shrink-0 bg-slate-50/80 border border-slate-200 rounded-lg px-2.5 py-2 sm:px-4 sm:py-3 text-[11px] sm:text-xs space-y-1.5 sm:space-y-2 w-[142px] sm:w-auto sm:min-w-[220px]">
              <div className="flex items-center justify-between gap-2 sm:gap-4">
                <span className="text-slate-500 truncate">Expenses Share</span>
                <span className="font-mono font-semibold text-rose-700">{expensesShare}%</span>
              </div>
              <div className="flex items-center justify-between gap-2 sm:gap-4">
                <span className="text-slate-500 truncate">Purchases Share</span>
                <span className="font-mono font-semibold text-amber-700">{purchasesShare}%</span>
              </div>
              <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden flex">
                <div className="bg-rose-500 h-full" style={{ width: `${expensesShare}%` }} />
                <div className="bg-amber-500 h-full" style={{ width: `${purchasesShare}%` }} />
              </div>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Date & Project Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-2 sm:gap-3 shadow-xs">
        <div className="grid grid-cols-3 gap-2 sm:gap-3 flex-1">
          <div className="min-w-0">
            <label className="flex items-center gap-1 text-[10.5px] sm:text-xs font-semibold text-slate-700 mb-1 truncate">
              <Filter className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#0F2342] shrink-0" />
              <span className="truncate">Project Scope</span>
            </label>
            <select
              value={projectIdFilter}
              onChange={(e) => setProjectIdFilter(e.target.value)}
              className="w-full px-1.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0F2342] min-w-0"
            >
              <option value="all">All Permitted Projects</option>
              {allProjectsList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.project_code} — {p.project_name}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0">
            <label className="block text-[10.5px] sm:text-xs font-semibold text-slate-700 mb-1 truncate">Date From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-1.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342] min-w-0"
            />
          </div>
          <div className="min-w-0">
            <label className="block text-[10.5px] sm:text-xs font-semibold text-slate-700 mb-1 truncate">Date To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-1.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342] min-w-0"
            />
          </div>
        </div>

        <div className="flex items-center justify-end lg:justify-start gap-2 shrink-0">
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          )}
          <span className="text-[11px] sm:text-xs text-slate-500 font-mono">
            {summary.totalProjects} project(s)
          </span>
        </div>
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-5 shadow-xs min-w-0">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2 sm:gap-3 mb-3 sm:mb-4">
            <div className="min-w-0">
              <h3 className="text-xs sm:text-base font-semibold text-slate-900 leading-snug">
                Project Budget vs. Actual Costs
              </h3>
              <p className="text-[10px] sm:text-xs text-slate-500 leading-tight mt-0.5 line-clamp-2">
                Project budget vs. direct project costs &amp; operating expenses
              </p>
            </div>
            <div className="flex items-center gap-0.5 sm:gap-1 p-0.5 sm:p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
              {(['All', 'Active', 'Planning', 'Completed'] as StatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-1.5 sm:px-2.5 py-1 text-[10px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === st ? 'bg-[#0F2342] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="h-44 sm:h-72 flex items-center justify-center text-xs sm:text-sm text-slate-500 text-center px-2">
              No projects match "{statusFilter}".
            </div>
          ) : (
            <div className="h-44 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={filteredProjects} margin={{ top: 6, right: 6, left: -8, bottom: 2 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="project_code" tick={{ fontSize: 10, fill: '#475569' }} />
                  <YAxis
                    width={42}
                    tick={{ fontSize: 10, fill: '#475569' }}
                    tickFormatter={(v: number) =>
                      Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`
                    }
                  />
                  <Tooltip
                    formatter={(val) => formatUsd(Number(val ?? 0))}
                    contentStyle={{
                      borderColor: '#CBD5E1',
                      borderRadius: '8px',
                      fontSize: '12px',
                      boxShadow: '0 4px 12px rgba(15,35,66,0.08)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                  <Bar dataKey="budget" name="Project Budget" fill="#10B981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="direct_project_costs" name="Direct Costs" fill="#E11D48" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="operating_expenses" name="Operating Exp." fill="#F59E0B" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-5 shadow-xs min-w-0">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2 sm:gap-3 mb-3 sm:mb-4">
            <div className="min-w-0">
              <h3 className="text-xs sm:text-base font-semibold text-slate-900 leading-snug">
                Monthly Profit &amp; Loss Trend
              </h3>
              <p className="text-[10px] sm:text-xs text-slate-500 leading-tight mt-0.5 line-clamp-2">
                Monthly recognized revenue vs. direct &amp; operating outflows
              </p>
            </div>
            <div className="flex items-center gap-0.5 sm:gap-1 p-0.5 sm:p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full w-fit">
              <button
                type="button"
                onClick={() => setTrendView('pnl')}
                className={`px-1.5 sm:px-2.5 py-1 text-[10px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  trendView === 'pnl' ? 'bg-[#0F2342] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Revenue vs Costs
              </button>
              <button
                type="button"
                onClick={() => setTrendView('costs')}
                className={`px-1.5 sm:px-2.5 py-1 text-[10px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  trendView === 'costs' ? 'bg-[#0F2342] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cost Breakdown
              </button>
            </div>
          </div>

          {monthlyTrend.length === 0 ? (
            <div className="h-44 sm:h-72 flex items-center justify-center text-xs sm:text-sm text-slate-500 text-center px-2">
              No financial activity recorded for the selected date range.
            </div>
          ) : (
            <div className="h-44 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlyTrend} margin={{ top: 6, right: 6, left: -8, bottom: 2 }}>
                  <defs>
                    <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="totGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#E11D48" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#E11D48" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="opGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#475569' }} />
                  <YAxis
                    width={42}
                    tick={{ fontSize: 10, fill: '#475569' }}
                    tickFormatter={(v: number) =>
                      Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`
                    }
                  />
                  <Tooltip
                    formatter={(val) => formatUsd(Number(val ?? 0))}
                    contentStyle={{
                      borderColor: '#CBD5E1',
                      borderRadius: '8px',
                      fontSize: '12px',
                      boxShadow: '0 4px 12px rgba(15,35,66,0.08)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                  {trendView === 'pnl' ? (
                    <>
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Recognized Revenue"
                        stroke="#10B981"
                        strokeWidth={2.2}
                        fill="url(#revGrad)"
                      />
                      <Area
                        type="monotone"
                        dataKey="total"
                        name="Actual Costs"
                        stroke="#E11D48"
                        strokeWidth={2.2}
                        fill="url(#totGrad)"
                      />
                    </>
                  ) : (
                    <>
                      <Area
                        type="monotone"
                        dataKey="directCosts"
                        name="Direct Project Costs"
                        stroke="#E11D48"
                        strokeWidth={2.2}
                        fill="url(#totGrad)"
                      />
                      <Area
                        type="monotone"
                        dataKey="operatingExpenses"
                        name="Operating Expenses"
                        stroke="#F59E0B"
                        strokeWidth={2.2}
                        fill="url(#opGrad)"
                      />
                    </>
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Project-Level Profit & Loss Summary Table + Remaining Budget Chart */}
      {filteredProjects.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 sm:gap-6">
          <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-semibold text-slate-900">Project-Level Profit &amp; Loss</h3>
                <p className="text-[11px] sm:text-xs text-slate-500">
                  Contract amount, expenses, purchases, total cost &amp; profit / loss (Contract Amount − Total Cost)
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 shrink-0">{filteredProjects.length} project(s)</span>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredProjects.map((p) => (
                <div key={p.id} className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link to={`/projects/${p.id}`} className="text-sm font-semibold text-[#0F2342] hover:underline block truncate">
                        <span className="font-mono">{p.project_code}</span> · {p.project_name}
                      </Link>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {p.status} · Budget: {formatUsd(p.budget)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] font-semibold uppercase text-slate-500">Profit / Loss</p>
                      <p
                        className={`text-sm font-mono font-bold tabular-nums ${
                          !p.has_financial_data
                            ? 'text-slate-500'
                            : p.net_profit >= 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        {formatUsd(p.has_financial_data ? p.net_profit : 0)}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 bg-slate-50 rounded-lg p-2.5 text-[11px]">
                    <div className="flex justify-between gap-1">
                      <span className="text-slate-500">Contract</span>
                      <span className="font-mono font-medium text-slate-800">{formatUsd(p.contract_amount)}</span>
                    </div>
                    <div className="flex justify-between gap-1">
                      <span className="text-slate-500">Total Cost</span>
                      <span className="font-mono font-semibold text-slate-900">{formatUsd(p.total_cost)}</span>
                    </div>
                    <div className="flex justify-between gap-1">
                      <span className="text-slate-500">Expenses</span>
                      <span className="font-mono text-rose-700">{formatUsd(p.expenses)}</span>
                    </div>
                    <div className="flex justify-between gap-1">
                      <span className="text-slate-500">Purchases</span>
                      <span className="font-mono text-amber-700">{formatUsd(p.purchases)}</span>
                    </div>
                    <div className="col-span-2 flex justify-between gap-1 pt-1 border-t border-slate-200">
                      <span className="text-slate-500">Remaining Budget</span>
                      <span
                        className={`font-mono font-semibold ${
                          p.remaining_budget >= 0 ? 'text-blue-700' : 'text-red-700'
                        }`}
                      >
                        {formatUsd(p.remaining_budget)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                    <th className="py-3 px-4">Project</th>
                    <th className="py-3 px-3 text-right">Contract</th>
                    <th className="py-3 px-3 text-right">Expenses</th>
                    <th className="py-3 px-3 text-right">Purchases</th>
                    <th className="py-3 px-3 text-right">Total Cost</th>
                    <th className="py-3 px-3 text-right">Profit / Loss</th>
                    <th className="py-3 px-4 text-right">Rem. Budget</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredProjects.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4">
                        <Link to={`/projects/${p.id}`} className="font-semibold text-[#0F2342] hover:underline">
                          <span className="font-mono">{p.project_code}</span> · {p.project_name}
                        </Link>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {p.status} · Budget: {formatUsd(p.budget)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatUsd(p.contract_amount)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-rose-700 whitespace-nowrap">
                        {formatUsd(p.expenses)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                        {formatUsd(p.purchases)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatUsd(p.total_cost)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                        {!p.has_financial_data ? (
                          <span className="text-slate-500 font-normal" title="No financial transactions recorded">
                            $0.00
                          </span>
                        ) : (
                          <span className={p.net_profit >= 0 ? 'text-emerald-700' : 'text-red-700'}>
                            {formatUsd(p.net_profit)}
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          p.remaining_budget >= 0 ? 'text-blue-700' : 'text-red-700'
                        }`}
                      >
                        {formatUsd(p.remaining_budget)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-xs">
            <div className="mb-3 sm:mb-4">
              <h3 className="text-sm sm:text-base font-semibold text-slate-900">Remaining Budget by Project</h3>
              <p className="text-[11px] sm:text-xs text-slate-500">Project Budget − Actual Costs (Separate from Profit)</p>
            </div>
            <div className="h-56 sm:h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={filteredProjects} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis type="category" dataKey="project_code" width={48} tick={{ fontSize: 12, fill: '#0F2342', fontWeight: 600 }} />
                  <Tooltip
                    formatter={(val) => formatUsd(Number(val ?? 0))}
                    contentStyle={{ borderColor: '#CBD5E1', borderRadius: '8px', fontSize: '12px' }}
                  />
                  <Bar dataKey="remaining_budget" name="Remaining Budget (USD)" radius={[0, 4, 4, 0]}>
                    {filteredProjects.map((entry) => (
                      <Cell key={entry.id} fill={entry.remaining_budget >= 0 ? '#2563EB' : '#EF4444'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Recent Activity Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-slate-900">Recent Financial Transactions</h3>
            <p className="text-[11px] sm:text-xs text-slate-500">Latest verified revenue, expense &amp; purchase entries (USD Base)</p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto max-w-full">
            {(['All', 'Revenue', 'Expense', 'Purchase'] as TxFilter[]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setTxFilter(type)}
                className={`px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  txFilter === type ? 'bg-[#0F2342] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {type === 'All' ? 'All Entries' : `${type}s`}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile Transactions Cards */}
        <div className="md:hidden divide-y divide-slate-200">
          {filteredTransactions.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No transactions recorded for this filter.
            </div>
          ) : (
            filteredTransactions.map((tx) => {
              const targetProjectId = projectIdByCode.get(tx.project_code);
              return (
                <div key={tx.id} className="p-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                      <span>{formatDisplayDate(tx.date)}</span>
                      <span>·</span>
                      <span
                        className={`font-sans font-semibold ${
                          tx.type === 'Revenue'
                            ? 'text-emerald-700'
                            : tx.type === 'Expense'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {tx.type}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-900 mt-1 line-clamp-2">{tx.description}</p>
                    <div className="text-[11px] text-slate-500 mt-1 truncate">
                      {targetProjectId ? (
                        <Link to={`/projects/${targetProjectId}`} className="hover:underline">
                          <span className="font-mono font-semibold text-[#0F2342]">{tx.project_code}</span> · {tx.project_name}
                        </Link>
                      ) : (
                        <>
                          <span className="font-mono font-semibold text-[#0F2342]">{tx.project_code}</span> · {tx.project_name}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {formatUsd(tx.amount)}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Transactions Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Project</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4 text-right">Amount (USD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No transactions recorded for this filter.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx) => {
                  const targetProjectId = projectIdByCode.get(tx.project_code);
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {formatDisplayDate(tx.date)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {targetProjectId ? (
                          <Link to={`/projects/${targetProjectId}`} className="hover:underline">
                            <span className="font-mono font-semibold text-[#0F2342]">{tx.project_code}</span>
                            <span className="text-slate-400 mx-1.5">·</span>
                            <span className="text-slate-700">{tx.project_name}</span>
                          </Link>
                        ) : (
                          <>
                            <span className="font-mono font-semibold text-[#0F2342]">{tx.project_code}</span>
                            <span className="text-slate-400 mx-1.5">·</span>
                            <span className="text-slate-700">{tx.project_name}</span>
                          </>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            tx.type === 'Revenue'
                              ? 'text-emerald-700'
                              : tx.type === 'Expense'
                              ? 'text-rose-700'
                              : 'text-amber-700'
                          }
                        >
                          {tx.type}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-800">{tx.description}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatUsd(tx.amount)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
