import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, FileSpreadsheet, ArrowRight } from 'lucide-react';
import { api, extractApiError } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { formatCurrency, formatDisplayDate } from '../utils/format.ts';
import type { Project, ProjectStatus } from '../types/index.ts';

const STATUS_FILTERS: Array<'All' | ProjectStatus> = ['All', 'Planning', 'Active', 'On Hold', 'Completed', 'Cancelled'];

export function QuotationsPage() {
  const { company } = useAuth();
  const { showError } = useToast();
  const symbol = company?.currency_symbol || '$';

  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | ProjectStatus>('All');

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<Project[]>('/quotations', {
        params: {
          search: search || undefined,
          status: statusFilter !== 'All' ? statusFilter : undefined,
        },
      });
      setProjects(res.data);
    } catch (err) {
      showError(extractApiError(err, 'Failed to load quotation projects.'));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, showError]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  return (
    <div className="space-y-4 lg:space-y-6">
      <div className="hidden lg:block">
        <h2 className="text-xl font-bold text-slate-900">Quotations Management</h2>
        <p className="text-sm text-slate-600">
          Select any project below to open its live Quotation &amp; Project Financial Summary document.
        </p>
      </div>

      {/* Search & Filter */}
      <div className="bg-white border border-slate-200 rounded-xl lg:rounded-lg p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Project Code (e.g., PR1) or Project Name..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2342]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === st ? 'bg-white text-[#0F2342] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Project List */}
      <div className="bg-white border border-slate-200 rounded-xl lg:rounded-lg overflow-hidden shadow-xs">
        {/* Mobile Card View */}
        <div className="md:hidden divide-y divide-slate-200">
          {loading ? (
            <div className="py-8 px-4 text-center text-sm text-slate-400">Loading projects...</div>
          ) : projects.length === 0 ? (
            <div className="py-10 px-4 text-center text-sm text-slate-500">No matching projects found.</div>
          ) : (
            projects.map((p) => (
              <div key={p.id} className="p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-[#0F2342] bg-[#EBF3FB] px-2 py-0.5 rounded">
                        {p.project_code}
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          p.status === 'Active' ? 'text-[#059669]' : 'text-slate-500'
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                    <p className="mt-1 font-bold text-[#0F2342] truncate">{p.project_name}</p>
                    <p className="text-xs text-slate-500 truncate">{p.client_name}</p>
                  </div>
                  <Link
                    to={`/quotations/${p.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F2342] hover:bg-[#17335e] rounded-lg transition-colors shrink-0 shadow-xs"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Open Report</span>
                  </Link>
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Expenses</span>
                    <span className="font-mono text-slate-800 tabular-nums">{formatCurrency(p.total_expenses, symbol)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Purchases</span>
                    <span className="font-mono text-slate-800 tabular-nums">{formatCurrency(p.total_purchases, symbol)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600 font-medium">Total Cost</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(p.total_project_cost, symbol)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Contract</span>
                    <span className="font-mono text-slate-900 tabular-nums">{formatCurrency(p.contract_amount, symbol)}</span>
                  </div>
                  <div className="col-span-2 flex justify-between gap-2 pt-1.5 border-t border-slate-200">
                    <span className="font-bold text-[#0F2342]">Profit / Loss</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        p.profit_loss >= 0 ? 'text-[#059669]' : 'text-[#DC2626]'
                      }`}
                    >
                      {formatCurrency(p.profit_loss, symbol)}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Project Code</th>
                <th className="py-3 px-4">Project Name &amp; Client</th>
                <th className="py-3 px-4">Dates</th>
                <th className="py-3 px-4 text-right">Expenses</th>
                <th className="py-3 px-4 text-right">Purchases</th>
                <th className="py-3 px-4 text-right">Total Cost</th>
                <th className="py-3 px-4 text-right">Contract Amt</th>
                <th className="py-3 px-4 text-right">Profit / Loss</th>
                <th className="py-3 px-4 text-right">Document</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    Loading projects...
                  </td>
                </tr>
              ) : projects.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    No matching projects found.
                  </td>
                </tr>
              ) : (
                projects.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-[#0F2342] whitespace-nowrap">
                      {p.project_code}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-900">{p.project_name}</p>
                      <p className="text-xs text-slate-500">
                        {p.client_name} · {p.status}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {formatDisplayDate(p.start_date)} – {formatDisplayDate(p.expected_completion_date)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(p.total_expenses, symbol)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(p.total_purchases, symbol)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatCurrency(p.total_project_cost, symbol)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(p.contract_amount, symbol)}
                    </td>
                    <td
                      className={`py-3.5 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        p.profit_loss >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(p.profit_loss, symbol)}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <Link
                        to={`/quotations/${p.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F2342] hover:bg-[#17335e] rounded-md transition-colors"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Open Quotation</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
