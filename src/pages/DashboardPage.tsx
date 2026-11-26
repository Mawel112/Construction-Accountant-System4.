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
  DollarSign,
  Layers,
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
      <div className="space-y-6">
        <div className="h-24 bg-gradient-to-r from-[#0F2342] to-[#1e3a6e] rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse p-5" />
          ))}
        </div>
        <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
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
  const utilizationPct =
    summary.totalBudget > 0 ? Math.min(100, Math.round((summary.actualProjectCosts / summary.totalBudget) * 100)) : 0;
  const directCostShare =
    summary.actualProjectCosts > 0 ? Math.round((summary.directProjectCosts / summary.actualProjectCosts) * 100) : 0;
  const operatingShare = summary.actualProjectCosts > 0 ? 100 - directCostShare : 0;

  return (
    <div className="space-y-6">
      {/* Executive Color Banner Header */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="relative overflow-hidden rounded-xl bg-gradient-to-r from-[#0F2342] via-[#163461] to-[#1D4E89] text-white p-6 shadow-sm"
      >
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              Company Financial Overview
            </h2>
            <p className="text-sm text-slate-100 mt-1.5 leading-relaxed">
              Verified Profit &amp; Loss from recognized contract revenue, direct project costs, operating expenses, and project budget utilization (USD).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadDashboard(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            {hasPermission('expenses') && (
              <Link
                to="/expenses"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0F2342] bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Expense</span>
              </Link>
            )}
            {hasPermission('purchases') && (
              <Link
                to="/purchases"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-500 hover:bg-emerald-400 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Purchase</span>
              </Link>
            )}
            {hasPermission('reports') && (
              <Link
                to="/reports"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-white/12 hover:bg-white/20 border border-white/20 rounded-lg transition-colors whitespace-nowrap"
              >
                <span>P&amp;L Reports</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        </div>
      </motion.div>

      {/* Date & Project Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
              <Filter className="w-3.5 h-3.5 text-[#0F2342]" />
              <span>Project Scope</span>
            </label>
            <select
              value={projectIdFilter}
              onChange={(e) => setProjectIdFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0F2342]"
            >
              <option value="all">All Permitted Projects</option>
              {allProjectsList.map((p) => (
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
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Date To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          )}
          <span className="text-xs text-slate-500 font-mono">
            {summary.totalProjects} project(s)
          </span>
        </div>
      </div>

      {/* Profit & Loss Statement KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.03 }}
          whileHover={{ y: -2 }}
          className="bg-white border border-slate-200 border-t-4 border-t-emerald-600 rounded-xl p-5 shadow-xs hover:shadow-md transition-shadow"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Recognized Revenue</p>
              <p className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
                {formatUsd(summary.recognizedRevenue)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 text-xs text-slate-500 space-y-0.5">
            <div>
              {summary.recognizedRevenue > 0
                ? 'Approved contract revenue recognized'
                : 'No recognized revenue recorded yet'}
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              Unrecognized Contract Value: {formatUsd(summary.unrecognizedContractValue)}
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.06 }}
          whileHover={{ y: -2 }}
          className="bg-white border border-slate-200 border-t-4 border-t-rose-500 rounded-xl p-5 shadow-xs hover:shadow-md transition-shadow"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Direct Project Costs</p>
              <p className="mt-2 text-2xl font-bold text-rose-700 font-mono tabular-nums">
                {formatUsd(summary.directProjectCosts)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-rose-50 text-rose-600">
              <Layers className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 text-xs text-slate-500 space-y-0.5 font-mono">
            <div>
              Direct Exp: {formatUsd(summary.directExpenses)} · Consumed Mat.: {formatUsd(summary.materialsConsumed ?? 0)}
            </div>
            {summary.deduplicatedCount > 0 && (
              <div className="text-[11px] text-emerald-700 font-sans">
                {summary.deduplicatedCount} duplicate ref(s) excluded ({formatUsd(summary.deduplicatedAmount)})
              </div>
            )}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.09 }}
          whileHover={{ y: -2 }}
          className={`bg-white border border-slate-200 border-t-4 ${
            !summary.hasFinancialData
              ? 'border-t-slate-400'
              : summary.grossProfit >= 0
              ? 'border-t-teal-600'
              : 'border-t-red-600'
          } rounded-xl p-5 shadow-xs hover:shadow-md transition-shadow`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Gross Profit</p>
              <p
                className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                  !summary.hasFinancialData
                    ? 'text-slate-700'
                    : summary.grossProfit >= 0
                    ? 'text-teal-700'
                    : 'text-red-700'
                }`}
              >
                {formatUsd(summary.hasFinancialData ? summary.grossProfit : 0)}
              </p>
            </div>
            <div
              className={`p-2.5 rounded-lg ${
                !summary.hasFinancialData
                  ? 'bg-slate-100 text-slate-500'
                  : summary.grossProfit >= 0
                  ? 'bg-teal-50 text-teal-700'
                  : 'bg-red-50 text-red-600'
              }`}
            >
              {summary.grossProfit >= 0 ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span>Budget − Direct Project Costs</span>
            {!summary.hasFinancialData && (
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold text-[11px]">
                No financial data
              </span>
            )}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.12 }}
          whileHover={{ y: -2 }}
          className="bg-white border border-slate-200 border-t-4 border-t-amber-500 rounded-xl p-5 shadow-xs hover:shadow-md transition-shadow"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Operating Expenses</p>
              <p className="mt-2 text-2xl font-bold text-amber-700 font-mono tabular-nums">
                {formatUsd(summary.operatingExpenses)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-amber-50 text-amber-600">
              <Receipt className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span>Admin, salaries, legal &amp; overhead</span>
            {hasPermission('expenses') && (
              <Link to="/expenses" className="text-amber-700 font-semibold hover:underline">
                Ledger
              </Link>
            )}
          </div>
        </motion.div>

        {/* Net Profit Featured Card */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.15 }}
          whileHover={{ y: -2 }}
          className={`bg-gradient-to-br ${
            !summary.hasFinancialData
              ? 'from-slate-50 to-white border-t-slate-500'
              : summary.netProfit >= 0
              ? 'from-emerald-50/70 to-white border-t-emerald-600'
              : 'from-red-50/70 to-white border-t-red-600'
          } border border-slate-200 border-t-4 rounded-xl p-5 sm:col-span-2 shadow-xs hover:shadow-md transition-shadow`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Net Profit / Loss (USD)</p>
                {!summary.hasFinancialData && (
                  <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-semibold text-[11px]">
                    No financial data
                  </span>
                )}
              </div>
              <p
                className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                  !summary.hasFinancialData
                    ? 'text-slate-700'
                    : summary.netProfit >= 0
                    ? 'text-emerald-700'
                    : 'text-red-700'
                }`}
              >
                {formatUsd(summary.hasFinancialData ? summary.netProfit : 0)}
              </p>
              <p className="mt-1.5 text-xs text-slate-600">
                {summary.hasFinancialData
                  ? `Project Budget (${formatUsd(summary.totalBudget)}) − Actual Costs (${formatUsd(summary.actualProjectCosts)})`
                  : 'No project budget or financial transactions recorded for this scope.'}
              </p>
            </div>

            <div className="shrink-0 bg-white border border-slate-200 rounded-lg px-4 py-3 text-xs space-y-1.5 min-w-[215px]">
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Direct Costs Share</span>
                <span className="font-mono font-semibold text-rose-700">{directCostShare}%</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Operating Exp. Share</span>
                <span className="font-mono font-semibold text-amber-700">{operatingShare}%</span>
              </div>
              <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden flex">
                <div className="bg-rose-500 h-full" style={{ width: `${directCostShare}%` }} />
                <div className="bg-amber-500 h-full" style={{ width: `${operatingShare}%` }} />
              </div>
            </div>
          </div>
        </motion.div>

        {/* Budget vs Remaining Budget (Explicitly separated from Profit) */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.18 }}
          whileHover={{ y: -2 }}
          className={`bg-white border border-slate-200 border-t-4 ${
            summary.remainingBalance >= 0 ? 'border-t-blue-600' : 'border-t-red-500'
          } rounded-xl p-5 shadow-xs hover:shadow-md transition-shadow`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Remaining Budget
              </p>
              <p
                className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                  summary.remainingBalance >= 0 ? 'text-blue-800' : 'text-red-700'
                }`}
              >
                {formatUsd(summary.remainingBalance)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-blue-50 text-blue-700">
              <Wallet className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
              <span>Budget {formatUsd(summary.totalBudget)} − Actual {formatUsd(summary.actualProjectCosts)}</span>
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

        {/* Portfolio Counts */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.21 }}
          whileHover={{ y: -2 }}
          className="bg-white border border-slate-200 border-t-4 border-t-[#0F2342] rounded-xl p-5 shadow-xs hover:shadow-md transition-shadow"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Projects &amp; Orders</p>
              <p className="mt-2 text-2xl font-bold text-[#0F2342] font-mono tabular-nums">
                {summary.totalProjects} <span className="text-sm font-normal text-slate-500">Projects</span>
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-indigo-50 text-[#0F2342]">
              <Building2 className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <ShoppingCart className="w-3.5 h-3.5 text-amber-600" />
              {summary.totalPurchases !== null ? formatUsd(summary.totalPurchases) : 'Restricted'}
            </span>
            <span className="flex items-center gap-1.5">
              <FileSpreadsheet className="w-3.5 h-3.5 text-sky-600" />
              {summary.totalQuotations !== null ? `${summary.totalQuotations} Quotes` : 'Restricted'}
            </span>
          </div>
        </motion.div>
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Project Budget vs. Actual Costs</h3>
              <p className="text-xs text-slate-500">Project budget vs. direct project costs &amp; operating expenses</p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(['All', 'Active', 'Planning', 'Completed'] as StatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === st ? 'bg-[#0F2342] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-sm text-slate-500">
              No projects match "{statusFilter}".
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={filteredProjects} margin={{ top: 10, right: 16, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="project_code" tick={{ fontSize: 12, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val) => formatUsd(Number(val ?? 0))}
                    contentStyle={{
                      borderColor: '#CBD5E1',
                      borderRadius: '8px',
                      fontSize: '12px',
                      boxShadow: '0 4px 12px rgba(15,35,66,0.08)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="budget" name="Project Budget" fill="#10B981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="direct_project_costs" name="Direct Costs" fill="#E11D48" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="operating_expenses" name="Operating Exp." fill="#F59E0B" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Monthly Profit &amp; Loss Trend</h3>
              <p className="text-xs text-slate-500">Monthly recognized revenue vs. direct &amp; operating outflows</p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setTrendView('pnl')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  trendView === 'pnl' ? 'bg-[#0F2342] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Revenue vs Costs
              </button>
              <button
                type="button"
                onClick={() => setTrendView('costs')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  trendView === 'costs' ? 'bg-[#0F2342] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cost Breakdown
              </button>
            </div>
          </div>

          {monthlyTrend.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-sm text-slate-500">
              No financial activity recorded for the selected date range.
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlyTrend} margin={{ top: 10, right: 16, left: 4, bottom: 4 }}>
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
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val) => formatUsd(Number(val ?? 0))}
                    contentStyle={{
                      borderColor: '#CBD5E1',
                      borderRadius: '8px',
                      fontSize: '12px',
                      boxShadow: '0 4px 12px rgba(15,35,66,0.08)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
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
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Project-Level Profit &amp; Loss</h3>
                <p className="text-xs text-slate-500">
                  Project budget, direct costs, gross profit, operating expenses &amp; net profit (Budget − Cost)
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500">{filteredProjects.length} project(s)</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                    <th className="py-3 px-4">Project</th>
                    <th className="py-3 px-3 text-right">Budget</th>
                    <th className="py-3 px-3 text-right">Direct Costs</th>
                    <th className="py-3 px-3 text-right">Gross Profit</th>
                    <th className="py-3 px-3 text-right">Op. Exp.</th>
                    <th className="py-3 px-3 text-right">Net Profit</th>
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
                          {p.status}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatUsd(p.budget)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-rose-700 whitespace-nowrap">
                        {formatUsd(p.direct_project_costs)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          !p.has_financial_data
                            ? 'text-slate-400'
                            : p.gross_profit >= 0
                            ? 'text-teal-700'
                            : 'text-red-700'
                        }`}
                      >
                        {formatUsd(p.has_financial_data ? p.gross_profit : 0)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                        {formatUsd(p.operating_expenses)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                        {!p.has_financial_data ? (
                          <span className="text-slate-500 font-normal" title="No financial transactions recorded">
                            $0.00 <span className="text-[10px] block font-sans">No financial data</span>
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

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="mb-4">
              <h3 className="text-base font-semibold text-slate-900">Remaining Budget by Project</h3>
              <p className="text-xs text-slate-500">Project Budget − Actual Costs (Separate from Profit)</p>
            </div>
            <div className="h-64">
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
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Recent Financial Transactions</h3>
            <p className="text-xs text-slate-500">Latest verified revenue, expense &amp; purchase entries (USD Base)</p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {(['All', 'Revenue', 'Expense', 'Purchase'] as TxFilter[]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setTxFilter(type)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  txFilter === type ? 'bg-[#0F2342] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {type === 'All' ? 'All Entries' : `${type}s`}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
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
