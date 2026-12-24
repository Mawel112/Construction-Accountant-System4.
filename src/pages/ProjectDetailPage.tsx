import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Briefcase, FileSpreadsheet, Paperclip, Pencil, Plus, Trash2, TrendingDown, TrendingUp, Wallet, X } from 'lucide-react';
import { api, extractApiError } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { ProjectDocumentsSection } from '../components/ProjectDocumentsSection.tsx';
import { convertShToUsd, formatCurrency, formatDisplayDate, formatShilling, formatUsd, todayIsoDate } from '../utils/format.ts';
import type { Expense, Project, ProjectDocument, ProjectRevenue, Purchase, TransactionCurrency } from '../types/index.ts';

interface ProjectDetailResponse {
  project: Project;
  expenses: Expense[];
  purchases: Purchase[];
  revenues: ProjectRevenue[];
  documents?: ProjectDocument[];
}

const PAYMENT_METHODS = ['Bank Transfer', 'Cash', 'Cheque', 'Mobile Money'];

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { company, hasPermission } = useAuth();
  const { showSuccess, showError } = useToast();
  const symbol = company?.currency_symbol || '$';
  const exchangeRate = Number(company?.exchange_rate || 8500);

  const initialTab = searchParams.get('tab');
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [activeTab, setActiveTab] = useState<'revenues' | 'expenses' | 'purchases' | 'documents'>(
    initialTab === 'documents' || initialTab === 'expenses' || initialTab === 'purchases' ? initialTab : 'revenues'
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Revenue Modal
  const [revModalOpen, setRevModalOpen] = useState(false);
  const [editingRev, setEditingRev] = useState<ProjectRevenue | null>(null);
  const [revForm, setRevForm] = useState({
    revenue_date: todayIsoDate(),
    description: '',
    currency: 'USD' as TransactionCurrency,
    amount: '',
    payment_method: 'Bank Transfer',
    reference_number: '',
    status: 'Recognized' as 'Recognized' | 'Pending',
    notes: '',
  });
  const [savingRev, setSavingRev] = useState(false);
  const [deleteRevTarget, setDeleteRevTarget] = useState<ProjectRevenue | null>(null);
  const [deletingRev, setDeletingRev] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<ProjectDetailResponse>(`/projects/${id}`);
      setDetail(res.data);
      setError('');
    } catch (err) {
      setError(extractApiError(err, 'Failed to load project ledger.'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const openNewRevenue = () => {
    setEditingRev(null);
    setRevForm({
      revenue_date: todayIsoDate(),
      description: '',
      currency: 'USD',
      amount: '',
      payment_method: 'Bank Transfer',
      reference_number: '',
      status: 'Recognized',
      notes: '',
    });
    setRevModalOpen(true);
  };

  const openEditRevenue = (r: ProjectRevenue) => {
    setEditingRev(r);
    setRevForm({
      revenue_date: r.revenue_date,
      description: r.description,
      currency: r.currency || 'USD',
      amount: String(r.original_amount ?? r.amount),
      payment_method: r.payment_method || 'Bank Transfer',
      reference_number: r.reference_number || '',
      status: r.status || 'Recognized',
      notes: r.notes || '',
    });
    setRevModalOpen(true);
  };

  const handleSaveRevenue = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRev(true);
    try {
      const payload = {
        ...revForm,
        amount: Number(revForm.amount),
      };
      if (editingRev) {
        await api.put(`/projects/${id}/revenues/${editingRev.id}`, payload);
        showSuccess('Revenue entry updated.');
      } else {
        await api.post(`/projects/${id}/revenues`, payload);
        showSuccess('Recognized revenue recorded for project.');
      }
      setRevModalOpen(false);
      await loadDetail();
    } catch (err) {
      showError(extractApiError(err, 'Failed to save revenue entry.'));
    } finally {
      setSavingRev(false);
    }
  };

  const handleDeleteRevenue = async () => {
    if (!deleteRevTarget) return;
    setDeletingRev(true);
    try {
      await api.delete(`/projects/${id}/revenues/${deleteRevTarget.id}`);
      showSuccess('Revenue entry deleted.');
      setDeleteRevTarget(null);
      await loadDetail();
    } catch (err) {
      showError(extractApiError(err, 'Failed to delete revenue entry.'));
    } finally {
      setDeletingRev(false);
    }
  };

  if (loading && !detail) {
    return <div className="h-64 app-card animate-pulse" />;
  }

  if (error || !detail) {
    return (
      <div className="app-card border border-red-200 p-6">
        <p className="text-sm text-red-700">{error || 'Project not found.'}</p>
        <Link to="/projects" className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#0B4A99] hover:underline">
          <ArrowLeft className="w-4 h-4" /> Back to Projects
        </Link>
      </div>
    );
  }

  const { project, expenses, purchases, revenues, documents = [] } = detail;

  const switchTab = (tab: 'revenues' | 'expenses' | 'purchases' | 'documents') => {
    setActiveTab(tab);
    setSearchParams(tab === 'revenues' ? {} : { tab }, { replace: true });
  };
  const enteredRevAmount = Number(revForm.amount || 0);
  const previewRevUsd =
    revForm.currency === 'SH.'
      ? convertShToUsd(Number.isFinite(enteredRevAmount) ? enteredRevAmount : 0, exchangeRate)
      : Number((Number.isFinite(enteredRevAmount) ? enteredRevAmount : 0).toFixed(2));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <Link to="/projects" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0B4A99] mb-2">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Projects
          </Link>
          <h2 className="text-xl font-bold text-[#071E3D]">
            <span className="font-mono text-[#0B4A99] mr-2">{project.project_code}</span>
            {project.project_name}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            {project.client_name} · {project.location} · {formatDisplayDate(project.start_date)} –{' '}
            {formatDisplayDate(project.expected_completion_date)} ·{' '}
            <span className="font-semibold text-[#071E3D]">{project.status}</span>
            {!project.is_approved_contract && (
              <span className="ml-2 text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                Unapproved Contract (Revenue = $0.00)
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={openNewRevenue}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Record Revenue</span>
          </button>
          {hasPermission('quotations') && (
            <Link
              to={`/quotations/${project.id}`}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white app-btn-gradient rounded-xl whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Open Live Quotation</span>
            </Link>
          )}
        </div>
      </div>

      {/* Project Financial & Profit/Loss Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="app-card p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl app-icon-blue flex items-center justify-center shrink-0">
            <Briefcase className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Contract Amount</p>
            <p className="mt-0.5 text-lg font-bold text-[#071E3D] font-mono tabular-nums truncate">
              {formatCurrency(project.contract_amount, symbol)}
            </p>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 truncate">
              Budget: {formatCurrency(project.project_budget, symbol)}
            </p>
          </div>
        </div>

        <div className="app-card p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl app-icon-rose flex items-center justify-center shrink-0">
            <TrendingDown className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Total Project Cost</p>
            <p className="mt-0.5 text-lg font-bold text-rose-600 font-mono tabular-nums truncate">
              {formatCurrency(project.total_project_cost, symbol)}
            </p>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 truncate">
              Exp: {formatCurrency(project.total_expenses, symbol)} · Pur: {formatCurrency(project.total_purchases, symbol)}
            </p>
          </div>
        </div>

        <div className="app-card p-5 flex items-center gap-4">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
              project.remaining_budget >= 0 ? 'app-icon-emerald' : 'app-icon-amber'
            }`}
          >
            <Wallet className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Remaining Budget</p>
            <p
              className={`mt-0.5 text-lg font-bold font-mono tabular-nums truncate ${
                project.remaining_budget >= 0 ? 'text-emerald-600' : 'text-red-600'
              }`}
            >
              {formatCurrency(project.remaining_budget, symbol)}
            </p>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 truncate">
              Budget − Total Cost
            </p>
          </div>
        </div>

        <div className="app-card p-5 flex items-center gap-4">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
              !project.has_financial_data
                ? 'app-icon-navy'
                : project.profit_loss >= 0
                ? 'app-icon-teal'
                : 'app-icon-rose'
            }`}
          >
            <TrendingUp className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-500">Profit / Loss</p>
              {!project.has_financial_data && (
                <span className="text-[10px] font-semibold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">
                  No data
                </span>
              )}
            </div>
            <p
              className={`mt-0.5 text-lg font-bold font-mono tabular-nums truncate ${
                !project.has_financial_data
                  ? 'text-slate-600'
                  : project.profit_loss >= 0
                  ? 'text-emerald-600'
                  : 'text-red-600'
              }`}
            >
              {formatCurrency(project.has_financial_data ? project.profit_loss : 0, symbol)}
            </p>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 truncate">
              Contract − Total Project Cost
            </p>
          </div>
        </div>
      </div>

      {/* Scope & Exact Financial Breakdown Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div className="lg:col-span-2 app-card p-5 text-sm text-slate-700 space-y-2">
          <div>
            <span className="font-semibold text-[#071E3D] mr-2">Scope:</span>
            {project.description || 'No project scope description recorded.'}
          </div>
          <div className="text-xs text-slate-500 font-mono pt-2.5 border-t border-slate-100 flex flex-wrap gap-x-6 gap-y-1">
            <span>Recognized Revenue: <strong className="text-emerald-700">{formatCurrency(project.recognized_revenue, symbol)}</strong></span>
            <span>Pending Revenue: <strong className="text-amber-700">{formatCurrency(project.pending_revenue ?? 0, symbol)}</strong></span>
          </div>
        </div>

        <div className="app-card p-5 space-y-2 text-xs bg-[#F8FAFC]">
          <div className="flex justify-between gap-4">
            <span className="text-slate-600">Total Expenses (USD)</span>
            <span className="font-mono font-semibold text-[#071E3D] tabular-nums">
              {formatUsd(project.total_expenses)}
            </span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-600">Total Purchases (USD)</span>
            <span className="font-mono font-semibold text-[#071E3D] tabular-nums">
              {formatUsd(project.total_purchases)}
            </span>
          </div>
          <div className="flex justify-between gap-4 pt-2 border-t border-slate-200/80">
            <span className="font-bold text-[#071E3D]">Total Project Cost (USD)</span>
            <span className="font-mono font-bold text-[#071E3D] tabular-nums">
              {formatUsd(project.total_project_cost)}
            </span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-600">Contract Amount (USD)</span>
            <span className="font-mono font-semibold text-[#071E3D] tabular-nums">
              {formatUsd(project.contract_amount)}
            </span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-600">Remaining Budget (USD)</span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                project.remaining_budget >= 0 ? 'text-emerald-600' : 'text-red-600'
              }`}
            >
              {formatUsd(project.remaining_budget)}
            </span>
          </div>
          <div className="flex justify-between gap-4 pt-2 border-t border-slate-200/80 text-[13px]">
            <span className="font-bold text-[#071E3D]">Profit / Loss (USD)</span>
            <span
              className={`font-mono font-bold tabular-nums ${
                !project.has_financial_data
                  ? 'text-slate-500'
                  : project.profit_loss >= 0
                  ? 'text-emerald-600'
                  : 'text-red-600'
              }`}
            >
              {project.has_financial_data ? formatUsd(project.profit_loss) : '$0.00'}
            </span>
          </div>
        </div>
      </div>

      {/* Linked Activity Tabs */}
      <div className="app-card overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => switchTab('revenues')}
              className={`px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'revenues' ? 'bg-white text-[#0B4A99] font-semibold shadow-sm' : 'text-slate-600 font-medium hover:text-[#071E3D]'
              }`}
            >
              Recognized Revenue ({revenues.length})
            </button>
            <button
              type="button"
              onClick={() => switchTab('expenses')}
              className={`px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'expenses' ? 'bg-white text-[#0B4A99] font-semibold shadow-sm' : 'text-slate-600 font-medium hover:text-[#071E3D]'
              }`}
            >
              Expenses ({expenses.length})
            </button>
            {hasPermission('purchases') && (
              <button
                type="button"
                onClick={() => switchTab('purchases')}
                className={`px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'purchases' ? 'bg-white text-[#0B4A99] font-semibold shadow-sm' : 'text-slate-600 font-medium hover:text-[#071E3D]'
                }`}
              >
                Purchases ({purchases.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => switchTab('documents')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'documents' ? 'bg-white text-[#0B4A99] font-semibold shadow-sm' : 'text-slate-600 font-medium hover:text-[#071E3D]'
              }`}
            >
              <Paperclip className="w-3.5 h-3.5" />
              <span>Documents ({documents.length})</span>
            </button>
          </div>
        </div>

        {activeTab === 'revenues' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F5F8FC] border-b border-slate-100 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Description / Milestone</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Currency</th>
                  <th className="py-3 px-4 text-right">Amount (SH.)</th>
                  <th className="py-3 px-4 text-right">Amount (USD)</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {revenues.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-500">
                      No revenue receipts recorded for {project.project_code} yet. Recognized revenue defaults to{' '}
                      {project.recorded_revenue && project.is_approved_contract
                        ? formatUsd(project.recorded_revenue)
                        : '$0.00'}{' '}
                      (quotations and unapproved contracts are not counted).
                    </td>
                  </tr>
                ) : (
                  revenues.map((rev) => (
                    <tr key={rev.id} className="hover:bg-[#F8FAFD] transition-colors">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {formatDisplayDate(rev.revenue_date)}
                      </td>
                      <td className="py-3 px-4 text-slate-900">{rev.description}</td>
                      <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            rev.status === 'Recognized' && project.is_approved_contract
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }
                        >
                          {rev.status === 'Recognized' && !project.is_approved_contract
                            ? 'Unapproved Contract ($0)'
                            : rev.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{rev.payment_method}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {rev.reference_number || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-700 whitespace-nowrap">
                        {rev.currency || 'USD'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {rev.sh_amount !== null && rev.sh_amount !== undefined ? formatShilling(rev.sh_amount) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatUsd(rev.usd_amount ?? rev.amount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditRevenue(rev)}
                            className="p-1.5 text-slate-600 hover:text-[#0B4A99] rounded-lg hover:bg-blue-50"
                            title="Edit Revenue Entry"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteRevTarget(rev)}
                            className="p-1.5 text-slate-500 hover:text-red-700 rounded-lg hover:bg-red-50"
                            title="Delete Revenue Entry"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'expenses' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F5F8FC] border-b border-slate-100 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Expense Type</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Payment Method</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Currency</th>
                  <th className="py-3 px-4 text-right">Total (SH.)</th>
                  <th className="py-3 px-4 text-right">Total (USD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No expenses recorded for {project.project_code} yet.
                    </td>
                  </tr>
                ) : (
                  expenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-[#F8FAFD] transition-colors">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {formatDisplayDate(exp.expense_date)}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {exp.expense_type || 'Other Project Expenses'}
                      </td>
                      <td className="py-3 px-4 text-slate-900">{exp.description}</td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{exp.payment_method}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {exp.reference_number || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-700 whitespace-nowrap">
                        {exp.currency || 'USD'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {exp.sh_amount !== null && exp.sh_amount !== undefined ? formatShilling(exp.sh_amount) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatUsd(exp.usd_amount ?? exp.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'documents' ? (
          <ProjectDocumentsSection
            projectId={project.id}
            projectCode={project.project_code}
            documents={documents}
            onRefresh={loadDetail}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F5F8FC] border-b border-slate-100 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4">Currency</th>
                  <th className="py-3 px-4 text-right">Total (USD)</th>
                  <th className="py-3 px-4 text-right">Consumed (USD)</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {purchases.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No purchases recorded for {project.project_code} yet.
                    </td>
                  </tr>
                ) : (
                  purchases.map((pu) => (
                    <tr key={pu.id} className="hover:bg-[#F8FAFD] transition-colors">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {formatDisplayDate(pu.purchase_date)}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800">{pu.supplier_name}</td>
                      <td className="py-3 px-4 text-slate-800">{pu.item_description}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {pu.quantity} {pu.unit_label}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-700 whitespace-nowrap">
                        {pu.currency || 'USD'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatUsd(pu.usd_amount ?? pu.total_amount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-rose-700 tabular-nums whitespace-nowrap">
                        {formatUsd(pu.effective_consumed_amount ?? pu.total_amount)}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">{pu.payment_status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Record / Edit Revenue Modal */}
      {revModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#041D3D]/55 backdrop-blur-[1px] overflow-y-auto overscroll-contain p-3 sm:p-4">
          <div className="min-h-full flex items-end sm:items-center justify-center">
            <div className="w-full max-w-lg bg-white border border-slate-200/80 rounded-2xl shadow-[0_24px_50px_rgba(4,29,61,0.22)] flex flex-col max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] overflow-hidden">
              <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between shrink-0 bg-white">
                <h3 className="text-base font-bold text-[#071E3D]">
                  {editingRev ? 'Edit Revenue Receipt' : `Record Revenue — ${project.project_code}`}
                </h3>
                <button
                  type="button"
                  onClick={() => setRevModalOpen(false)}
                  className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveRevenue} className="flex flex-col flex-1 min-h-0">
                <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 overscroll-contain">
                  {!project.is_approved_contract && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs text-amber-800">
                      Note: Project status is currently <strong>{project.status}</strong>. Revenue is only recognized in P&amp;L when project status is Active, On Hold, or Completed.
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Revenue Date *</label>
                      <input
                        type="date"
                        required
                        value={revForm.revenue_date}
                        onChange={(e) => setRevForm({ ...revForm, revenue_date: e.target.value })}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Recognition Status *</label>
                      <select
                        value={revForm.status}
                        onChange={(e) => setRevForm({ ...revForm, status: e.target.value as 'Recognized' | 'Pending' })}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                      >
                        <option value="Recognized">Recognized (Earned Revenue)</option>
                        <option value="Pending">Pending / Unapproved</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Description / Progress Billing *</label>
                    <input
                      type="text"
                      required
                      value={revForm.description}
                      onChange={(e) => setRevForm({ ...revForm, description: e.target.value })}
                      placeholder="e.g., Milestone 1 Progress Payment — Slab Completion"
                      className="w-full px-3 py-2 text-sm border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Currency *</label>
                      <select
                        value={revForm.currency}
                        onChange={(e) => setRevForm({ ...revForm, currency: e.target.value as TransactionCurrency })}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                      >
                        <option value="USD">USD ($) — US Dollar</option>
                        <option value="SH.">SH. — Somaliland Shilling</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Amount ({revForm.currency === 'SH.' ? 'SH.' : 'USD $'}) *
                      </label>
                      <input
                        type="number"
                        required
                        min="0.01"
                        step="0.01"
                        value={revForm.amount}
                        onChange={(e) => setRevForm({ ...revForm, amount: e.target.value })}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                      />
                    </div>
                  </div>

                  {revForm.currency === 'SH.' && (
                    <div className="bg-[#F5F8FC] border border-slate-200/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-700 font-mono">
                      USD Equivalent: <strong className="text-emerald-700">{formatUsd(previewRevUsd)}</strong> (Rate: 1 USD ={' '}
                      {exchangeRate.toLocaleString('en-US')} SH.)
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Method</label>
                      <select
                        value={revForm.payment_method}
                        onChange={(e) => setRevForm({ ...revForm, payment_method: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Receipt / Reference #</label>
                      <input
                        type="text"
                        value={revForm.reference_number}
                        onChange={(e) => setRevForm({ ...revForm, reference_number: e.target.value })}
                        placeholder="REV-2026-001"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                    <textarea
                      rows={2}
                      value={revForm.notes}
                      onChange={(e) => setRevForm({ ...revForm, notes: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                    />
                  </div>
                </div>

                <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 bg-[#F5F8FC] flex items-center justify-end gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setRevModalOpen(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingRev}
                    className="px-5 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50 cursor-pointer"
                  >
                    {savingRev ? 'Saving...' : editingRev ? 'Update Revenue' : 'Save Revenue'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteRevTarget)}
        title="Delete Revenue Entry?"
        description="This removes the revenue entry and updates the project's recognized revenue and Profit & Loss."
        loading={deletingRev}
        onConfirm={handleDeleteRevenue}
        onCancel={() => setDeleteRevTarget(null)}
      />
    </div>
  );
}
