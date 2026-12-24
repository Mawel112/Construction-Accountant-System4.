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
  const { user, company, hasPermission } = useAuth();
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
      <div className="space-y-5">
        <div className="h-28 hero-navy-gradient rounded-[20px] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 app-card animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-28 app-card animate-pulse" />
          <div className="h-28 app-card animate-pulse" />
        </div>
        <div className="h-72 app-card animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="app-card border-red-200 p-6 text-sm text-red-700">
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
  const todayLabel = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const greetingName = user?.full_name?.trim() || 'Accountant';

  return (
    <div className="space-y-5">
      {/* Executive Welcome Hero Banner */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="hero-navy-gradient rounded-[20px] text-white px-5 py-5 sm:px-7 sm:py-6 shadow-[0_14px_30px_rgba(6,49,110,0.18)]"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-[26px] font-bold tracking-tight text-white leading-tight">
              Welcome back, {greetingName}
            </h2>
            <p className="text-xs sm:text-[13px] text-[#DCEBFF] mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{todayLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{company?.company_name || 'A-MIISAAN CONSTRUCTION CO.'}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadDashboard(true)}
              disabled={refreshing}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 h-10 text-xs font-semibold text-white bg-white/14 hover:bg-white/24 border border-white/20 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            {hasPermission('purchases') && (
              <Link
                to="/purchases"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 h-10 text-xs font-semibold text-white bg-white/14 hover:bg-white/24 border border-white/20 rounded-xl transition-colors whitespace-nowrap"
              >
                <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                <span>+ Purchase</span>
              </Link>
            )}
            {hasPermission('reports') && (
              <Link
                to="/reports"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 h-10 text-xs font-semibold text-white bg-white/14 hover:bg-white/24 border border-white/20 rounded-xl transition-colors whitespace-nowrap"
              >
                <span>Reports</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </Link>
            )}
            {hasPermission('expenses') && (
              <Link
                to="/expenses"
                className="inline-flex items-center justify-center gap-1.5 px-4 h-10 text-xs font-bold text-[#094997] bg-white hover:bg-[#EFF6FF] rounded-xl shadow-sm transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Add Expense</span>
              </Link>
            )}
          </div>
        </div>
      </motion.div>

      {/* Colorful Icon-Tile KPI Cards Grid (2 Rows x 4 Columns) */}
      <div className="grid grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
        {/* KPI 1: Total Projects */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.02 }}
          whileHover={{ y: -2 }}
          className="app-card app-card-hover p-4 sm:p-5 flex items-center gap-4 min-w-0"
        >
          <div className="w-12 h-12 rounded-2xl app-icon-blue text-white flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500 truncate">Total Projects</p>
            <p className="mt-0.5 text-[20px] font-bold text-[#071E3D] font-mono tabular-nums truncate">
              {summary.totalProjects}
            </p>
            {hasPermission('projects') && (
              <Link to="/projects" className="text-[11px] font-semibold text-[#0F8FF4] hover:underline">
                View directory
              </Link>
            )}
          </div>
        </motion.div>

        {/* KPI 2: Total Expenses */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.04 }}
          whileHover={{ y: -2 }}
          className="app-card app-card-hover p-4 sm:p-5 flex items-center gap-4 min-w-0"
        >
          <div className="w-12 h-12 rounded-2xl app-icon-rose text-white flex items-center justify-center shrink-0">
            <Receipt className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500 truncate">Total Expenses</p>
            <p className="mt-0.5 text-[20px] font-bold text-[#E11D48] font-mono tabular-nums truncate">
              {formatUsd(summary.totalExpenses)}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {expensesShare}% of total spend
            </p>
          </div>
        </motion.div>

        {/* KPI 3: Total Purchases */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.06 }}
          whileHover={{ y: -2 }}
          className="app-card app-card-hover p-4 sm:p-5 flex items-center gap-4 min-w-0"
        >
          <div className="w-12 h-12 rounded-2xl app-icon-amber text-white flex items-center justify-center shrink-0">
            <ShoppingCart className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500 truncate">Total Purchases</p>
            <p className="mt-0.5 text-[20px] font-bold text-[#D97706] font-mono tabular-nums truncate">
              {summary.totalPurchases !== null ? formatUsd(totalPurchasesVal) : 'Restricted'}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {purchasesShare}% of total spend
            </p>
          </div>
        </motion.div>

        {/* KPI 4: Total Quotations */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.08 }}
          whileHover={{ y: -2 }}
          className="app-card app-card-hover p-4 sm:p-5 flex items-center gap-4 min-w-0"
        >
          <div className="w-12 h-12 rounded-2xl app-icon-cyan text-white flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500 truncate">Total Quotations</p>
            <p className="mt-0.5 text-[20px] font-bold text-[#0284C7] font-mono tabular-nums truncate">
              {summary.totalQuotations !== null ? summary.totalQuotations : '—'}
            </p>
            {hasPermission('quotations') && (
              <Link to="/quotations" className="text-[11px] font-semibold text-[#0284C7] hover:underline">
                Open summaries
              </Link>
            )}
          </div>
        </motion.div>

        {/* KPI 5: Total Budget */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.1 }}
          whileHover={{ y: -2 }}
          className="app-card app-card-hover p-4 sm:p-5 flex items-center gap-4 min-w-0"
        >
          <div className="w-12 h-12 rounded-2xl app-icon-violet text-white flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500 truncate">Total Budget</p>
            <p className="mt-0.5 text-[20px] font-bold text-[#071E3D] font-mono tabular-nums truncate">
              {formatUsd(summary.totalBudget)}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {utilizationPct}% utilized
            </p>
          </div>
        </motion.div>

        {/* KPI 6: Total Project Cost */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.12 }}
          whileHover={{ y: -2 }}
          className="app-card app-card-hover p-4 sm:p-5 flex items-center gap-4 min-w-0"
        >
          <div className="w-12 h-12 rounded-2xl app-icon-navy text-white flex items-center justify-center shrink-0">
            <Receipt className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500 truncate">Total Project Cost</p>
            <p className="mt-0.5 text-[20px] font-bold text-[#071E3D] font-mono tabular-nums truncate">
              {formatUsd(totalCost)}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              Expenses + Purchases
            </p>
          </div>
        </motion.div>

        {/* KPI 7: Remaining Balance */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.14 }}
          whileHover={{ y: -2 }}
          className="app-card app-card-hover p-4 sm:p-5 flex items-center gap-4 min-w-0"
        >
          <div
            className={`w-12 h-12 rounded-2xl text-white flex items-center justify-center shrink-0 ${
              summary.remainingBalance >= 0 ? 'app-icon-emerald' : 'app-icon-rose'
            }`}
          >
            {summary.remainingBalance >= 0 ? (
              <TrendingUp className="w-5 h-5" />
            ) : (
              <TrendingDown className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500 truncate">Remaining Balance</p>
            <p
              className={`mt-0.5 text-[20px] font-bold font-mono tabular-nums truncate ${
                summary.remainingBalance >= 0 ? 'text-[#059669]' : 'text-[#DC2626]'
              }`}
            >
              {formatUsd(summary.remainingBalance)}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              Budget − Total Cost
            </p>
          </div>
        </motion.div>

        {/* KPI 8: Profit / Loss */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.16 }}
          whileHover={{ y: -2 }}
          className="app-card app-card-hover p-4 sm:p-5 flex items-center gap-4 min-w-0"
        >
          <div
            className={`w-12 h-12 rounded-2xl text-white flex items-center justify-center shrink-0 ${
              !summary.hasFinancialData
                ? 'app-icon-cyan'
                : profitLoss >= 0
                ? 'app-icon-teal'
                : 'app-icon-rose'
            }`}
          >
            {profitLoss >= 0 ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500 truncate">Profit / Loss (USD)</p>
            <p
              className={`mt-0.5 text-[20px] font-bold font-mono tabular-nums truncate ${
                !summary.hasFinancialData
                  ? 'text-[#071E3D]'
                  : profitLoss >= 0
                  ? 'text-[#059669]'
                  : 'text-[#DC2626]'
              }`}
            >
              {formatUsd(summary.hasFinancialData ? profitLoss : 0)}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              Contract − Total Cost
            </p>
          </div>
        </motion.div>
      </div>

      {/* Budget Progress Meter & Quick Financial Insight Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="app-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#071E3D]">Portfolio Budget Meter</h3>
              <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                {formatUsd(totalCost)} / {formatUsd(summary.totalBudget)}
              </p>
            </div>
            <span
              className={`text-sm font-bold font-mono tabular-nums ${
                utilizationPct > 95 ? 'text-[#DC2626]' : utilizationPct > 75 ? 'text-[#D97706]' : 'text-[#0D9488]'
              }`}
            >
              {utilizationPct}%
            </span>
          </div>
          <div className="h-2.5 w-full bg-[#E8EEF5] rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                utilizationPct > 95 ? 'bg-[#EF4444]' : utilizationPct > 75 ? 'bg-[#F59E0B]' : 'app-progress-fill'
              }`}
              style={{ width: `${utilizationPct}%` }}
            />
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            {summary.remainingBalance >= 0
              ? `${formatUsd(summary.remainingBalance)} remaining across ${summary.totalProjects} project(s).`
              : `${formatUsd(Math.abs(summary.remainingBalance))} over allocated budget.`}
          </p>
        </div>

        <div className="app-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl app-icon-cyan text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#071E3D]">Cost Split Overview</h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Expenses account for <strong className="text-[#071E3D] font-mono">{expensesShare}%</strong> and purchases for{' '}
                <strong className="text-[#0284C7] font-mono">{purchasesShare}%</strong> of total project cost.
              </p>
            </div>
          </div>
          {hasPermission('reports') && (
            <Link
              to="/reports"
              className="inline-flex items-center justify-center gap-1.5 px-4 h-10 text-xs font-semibold text-white app-btn-gradient rounded-xl whitespace-nowrap shrink-0"
            >
              <span>Open Reports</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      </div>

      {/* Date & Project Filter Bar */}
      <div className="app-card p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
          <div className="min-w-0">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5 truncate">
              <Filter className="w-3.5 h-3.5 text-[#0F8FF4] shrink-0" />
              <span className="truncate">Project Scope</span>
            </label>
            <select
              value={projectIdFilter}
              onChange={(e) => setProjectIdFilter(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4] min-w-0"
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
            <label className="block text-xs font-semibold text-slate-700 mb-1.5 truncate">Date From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4] min-w-0"
            />
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5 truncate">Date To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4] min-w-0"
            />
          </div>
        </div>

        <div className="flex items-center justify-end lg:justify-start gap-2.5 shrink-0 h-10">
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-3 h-9 text-xs font-semibold text-[#0B4A99] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
          <span className="text-xs text-slate-500 font-mono">
            {summary.totalProjects} project(s)
          </span>
        </div>
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        <div className="app-card p-4 sm:p-5 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-4">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-[#071E3D] leading-snug">
                Project Budget vs. Actual Costs
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Budget vs. direct costs &amp; operating expenses
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl overflow-x-auto max-w-full w-fit">
              {(['All', 'Active', 'Planning', 'Completed'] as StatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === st ? 'bg-white text-[#0B4A99] shadow-sm' : 'text-slate-600 hover:text-[#071E3D]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="h-56 sm:h-72 flex items-center justify-center text-sm text-slate-500 text-center px-2">
              No projects match "{statusFilter}".
            </div>
          ) : (
            <div className="h-56 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={filteredProjects} margin={{ top: 8, right: 8, left: -8, bottom: 2 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8EEF5" vertical={false} />
                  <XAxis dataKey="project_code" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    width={46}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) =>
                      Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`
                    }
                  />
                  <Tooltip
                    formatter={(val) => formatUsd(Number(val ?? 0))}
                    contentStyle={{
                      borderColor: '#E2E8F0',
                      borderRadius: '12px',
                      fontSize: '12px',
                      boxShadow: '0 8px 24px rgba(15,35,66,0.1)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="budget" name="Project Budget" fill="#00C2DE" radius={[8, 8, 0, 0]} />
                  <Bar dataKey="direct_project_costs" name="Direct Costs" fill="#2563EB" radius={[8, 8, 0, 0]} />
                  <Bar dataKey="operating_expenses" name="Operating Exp." fill="#F59E0B" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="app-card p-4 sm:p-5 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-4">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-[#071E3D] leading-snug">
                Monthly Profit &amp; Loss Trend
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Recognized revenue vs. direct &amp; operating outflows
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl overflow-x-auto max-w-full w-fit">
              <button
                type="button"
                onClick={() => setTrendView('pnl')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  trendView === 'pnl' ? 'bg-white text-[#0B4A99] shadow-sm' : 'text-slate-600 hover:text-[#071E3D]'
                }`}
              >
                Revenue vs Costs
              </button>
              <button
                type="button"
                onClick={() => setTrendView('costs')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  trendView === 'costs' ? 'bg-white text-[#0B4A99] shadow-sm' : 'text-slate-600 hover:text-[#071E3D]'
                }`}
              >
                Cost Breakdown
              </button>
            </div>
          </div>

          {monthlyTrend.length === 0 ? (
            <div className="h-56 sm:h-72 flex items-center justify-center text-sm text-slate-500 text-center px-2">
              No financial activity recorded for the selected date range.
            </div>
          ) : (
            <div className="h-56 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlyTrend} margin={{ top: 8, right: 8, left: -8, bottom: 2 }}>
                  <defs>
                    <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#00C2DE" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#00C2DE" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="totGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="opGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8EEF5" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    width={46}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) =>
                      Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`
                    }
                  />
                  <Tooltip
                    formatter={(val) => formatUsd(Number(val ?? 0))}
                    contentStyle={{
                      borderColor: '#E2E8F0',
                      borderRadius: '12px',
                      fontSize: '12px',
                      boxShadow: '0 8px 24px rgba(15,35,66,0.1)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  {trendView === 'pnl' ? (
                    <>
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Recognized Revenue"
                        stroke="#00B4D8"
                        strokeWidth={2.5}
                        fill="url(#revGrad)"
                      />
                      <Area
                        type="monotone"
                        dataKey="total"
                        name="Actual Costs"
                        stroke="#2563EB"
                        strokeWidth={2.5}
                        fill="url(#totGrad)"
                      />
                    </>
                  ) : (
                    <>
                      <Area
                        type="monotone"
                        dataKey="directCosts"
                        name="Direct Project Costs"
                        stroke="#2563EB"
                        strokeWidth={2.5}
                        fill="url(#totGrad)"
                      />
                      <Area
                        type="monotone"
                        dataKey="operatingExpenses"
                        name="Operating Expenses"
                        stroke="#10B981"
                        strokeWidth={2.5}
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
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 sm:gap-5">
          <div className="xl:col-span-2 app-card overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[15px] font-bold text-[#071E3D]">Project-Level Profit &amp; Loss</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Contract, expenses, purchases, total cost &amp; profit / loss
                </p>
              </div>
              {hasPermission('projects') && (
                <Link
                  to="/projects"
                  className="text-xs font-semibold text-[#0F8FF4] hover:underline shrink-0 whitespace-nowrap"
                >
                  All ↗
                </Link>
              )}
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredProjects.map((p) => (
                <div key={p.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link to={`/projects/${p.id}`} className="text-sm font-semibold text-[#071E3D] hover:text-[#0F8FF4] block truncate">
                        <span className="font-mono text-[#0B4A99]">{p.project_code}</span> · {p.project_name}
                      </Link>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {p.status} · Budget: {formatUsd(p.budget)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] font-semibold text-slate-500">Profit / Loss</p>
                      <p
                        className={`text-sm font-mono font-bold tabular-nums ${
                          !p.has_financial_data
                            ? 'text-slate-500'
                            : p.net_profit >= 0
                            ? 'text-[#059669]'
                            : 'text-[#DC2626]'
                        }`}
                      >
                        {formatUsd(p.has_financial_data ? p.net_profit : 0)}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 bg-[#F5F8FC] rounded-xl p-3 text-xs">
                    <div className="flex justify-between gap-1">
                      <span className="text-slate-500">Contract</span>
                      <span className="font-mono font-medium text-slate-800">{formatUsd(p.contract_amount)}</span>
                    </div>
                    <div className="flex justify-between gap-1">
                      <span className="text-slate-500">Total Cost</span>
                      <span className="font-mono font-semibold text-[#071E3D]">{formatUsd(p.total_cost)}</span>
                    </div>
                    <div className="flex justify-between gap-1">
                      <span className="text-slate-500">Expenses</span>
                      <span className="font-mono text-rose-600">{formatUsd(p.expenses)}</span>
                    </div>
                    <div className="flex justify-between gap-1">
                      <span className="text-slate-500">Purchases</span>
                      <span className="font-mono text-amber-600">{formatUsd(p.purchases)}</span>
                    </div>
                    <div className="col-span-2 flex justify-between gap-1 pt-1.5 border-t border-slate-200/80">
                      <span className="text-slate-500">Remaining Budget</span>
                      <span
                        className={`font-mono font-semibold ${
                          p.remaining_budget >= 0 ? 'text-[#0284C7]' : 'text-[#DC2626]'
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
                  <tr className="bg-[#F5F8FC] border-b border-slate-100 font-semibold text-slate-500">
                    <th className="py-3 px-5">Project</th>
                    <th className="py-3 px-3 text-right">Contract</th>
                    <th className="py-3 px-3 text-right">Expenses</th>
                    <th className="py-3 px-3 text-right">Purchases</th>
                    <th className="py-3 px-3 text-right">Total Cost</th>
                    <th className="py-3 px-3 text-right">Profit / Loss</th>
                    <th className="py-3 px-5 text-right">Rem. Budget</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProjects.map((p) => (
                    <tr key={p.id} className="hover:bg-[#F8FAFD] transition-colors">
                      <td className="py-3.5 px-5">
                        <Link to={`/projects/${p.id}`} className="font-semibold text-[#071E3D] hover:text-[#0F8FF4]">
                          <span className="font-mono text-[#0B4A99]">{p.project_code}</span> · {p.project_name}
                        </Link>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {p.status} · Budget: {formatUsd(p.budget)}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatUsd(p.contract_amount)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-rose-600 whitespace-nowrap">
                        {formatUsd(p.expenses)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-amber-600 whitespace-nowrap">
                        {formatUsd(p.purchases)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-semibold tabular-nums text-[#071E3D] whitespace-nowrap">
                        {formatUsd(p.total_cost)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                        {!p.has_financial_data ? (
                          <span className="text-slate-400 font-normal" title="No financial transactions recorded">
                            $0.00
                          </span>
                        ) : (
                          <span className={p.net_profit >= 0 ? 'text-[#059669]' : 'text-[#DC2626]'}>
                            {formatUsd(p.net_profit)}
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-3.5 px-5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          p.remaining_budget >= 0 ? 'text-[#0284C7]' : 'text-[#DC2626]'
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

          <div className="app-card p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-[15px] font-bold text-[#071E3D]">Remaining Budget</h3>
                <p className="text-xs text-slate-500 mt-0.5">Budget − Actual Costs by project</p>
              </div>
              {hasPermission('reports') && (
                <Link to="/reports" className="text-xs font-semibold text-[#0F8FF4] hover:underline shrink-0">
                  View ↗
                </Link>
              )}
            </div>
            <div className="h-60 sm:h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={filteredProjects} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8EEF5" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="project_code" width={48} tick={{ fontSize: 12, fill: '#071E3D', fontWeight: 600 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val) => formatUsd(Number(val ?? 0))}
                    contentStyle={{ borderColor: '#E2E8F0', borderRadius: '12px', fontSize: '12px' }}
                  />
                  <Bar dataKey="remaining_budget" name="Remaining Budget (USD)" radius={[0, 8, 8, 0]}>
                    {filteredProjects.map((entry) => (
                      <Cell key={entry.id} fill={entry.remaining_budget >= 0 ? '#00B4D8' : '#F43F5E'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Recent Activity Table */}
      <div className="app-card overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold text-[#071E3D]">Recent Financial Transactions</h3>
            <p className="text-xs text-slate-500 mt-0.5">Latest verified revenue, expense &amp; purchase entries (USD Base)</p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl w-fit overflow-x-auto max-w-full">
            {(['All', 'Revenue', 'Expense', 'Purchase'] as TxFilter[]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setTxFilter(type)}
                className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  txFilter === type ? 'bg-white text-[#0B4A99] shadow-sm' : 'text-slate-600 hover:text-[#071E3D]'
                }`}
              >
                {type === 'All' ? 'All Entries' : `${type}s`}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile Transactions Cards */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredTransactions.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No transactions recorded for this filter.
            </div>
          ) : (
            filteredTransactions.map((tx) => {
              const targetProjectId = projectIdByCode.get(tx.project_code);
              return (
                <div key={tx.id} className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                      <span>{formatDisplayDate(tx.date)}</span>
                      <span>·</span>
                      <span
                        className={`font-sans font-semibold ${
                          tx.type === 'Revenue'
                            ? 'text-[#059669]'
                            : tx.type === 'Expense'
                            ? 'text-rose-600'
                            : 'text-amber-600'
                        }`}
                      >
                        {tx.type}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[#071E3D] mt-1 line-clamp-2">{tx.description}</p>
                    <div className="text-[11px] text-slate-500 mt-1 truncate">
                      {targetProjectId ? (
                        <Link to={`/projects/${targetProjectId}`} className="hover:underline">
                          <span className="font-mono font-semibold text-[#0B4A99]">{tx.project_code}</span> · {tx.project_name}
                        </Link>
                      ) : (
                        <>
                          <span className="font-mono font-semibold text-[#0B4A99]">{tx.project_code}</span> · {tx.project_name}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono text-sm font-bold text-[#071E3D] tabular-nums">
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
              <tr className="bg-[#F5F8FC] border-b border-slate-100 text-xs font-semibold text-slate-500">
                <th className="py-3 px-5">Date</th>
                <th className="py-3 px-4">Project</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-5 text-right">Amount (USD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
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
                    <tr key={tx.id} className="hover:bg-[#F8FAFD] transition-colors">
                      <td className="py-3.5 px-5 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {formatDisplayDate(tx.date)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {targetProjectId ? (
                          <Link to={`/projects/${targetProjectId}`} className="hover:text-[#0F8FF4]">
                            <span className="font-mono font-semibold text-[#0B4A99]">{tx.project_code}</span>
                            <span className="text-slate-300 mx-1.5">·</span>
                            <span className="text-slate-700">{tx.project_name}</span>
                          </Link>
                        ) : (
                          <>
                            <span className="font-mono font-semibold text-[#0B4A99]">{tx.project_code}</span>
                            <span className="text-slate-300 mx-1.5">·</span>
                            <span className="text-slate-700">{tx.project_name}</span>
                          </>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            tx.type === 'Revenue'
                              ? 'text-[#059669]'
                              : tx.type === 'Expense'
                              ? 'text-rose-600'
                              : 'text-amber-600'
                          }
                        >
                          {tx.type}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-[#0F1E36]">{tx.description}</td>
                      <td className="py-3.5 px-5 text-right font-mono font-bold text-[#071E3D] tabular-nums whitespace-nowrap">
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
