import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Filter, Printer, Search, X } from 'lucide-react';
import { api, extractApiError } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';
import { CompanyLogo } from '../components/CompanyLogo.tsx';
import {
  MobileReportView,
  type MobileReportMetaItem,
  type MobileReportSummaryItem,
  type MobileReportTransactionRow,
} from '../components/MobileReportView.tsx';
import { formatDisplayDate, formatShilling, formatUsd } from '../utils/format.ts';
import { exportA4Pdf } from '../utils/pdfExport.ts';
import type { QuotationDocument } from '../types/index.ts';

export function QuotationDocumentPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { showError } = useToast();
  const [doc, setDoc] = useState<QuotationDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  // In-project filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'All' | 'Expense' | 'Purchase'>('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const allItems = doc?.items ?? [];
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isFiltered =
    normalizedQuery.length > 0 || typeFilter !== 'All' || dateFrom.length > 0 || dateTo.length > 0;

  const filteredItems = useMemo(() => {
    if (!isFiltered) return allItems;
    return allItems.filter((item) => {
      if (typeFilter !== 'All' && item.source_type !== typeFilter) return false;
      if (dateFrom && item.date < dateFrom) return false;
      if (dateTo && item.date > dateTo) return false;
      if (normalizedQuery) {
        const haystack = [
          item.description,
          item.reference_number,
          item.payment_method,
          item.source_type,
          item.currency,
          item.date,
          formatDisplayDate(item.date),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [allItems, isFiltered, typeFilter, dateFrom, dateTo, normalizedQuery]);

  const { filteredExpenses, filteredPurchases, filteredTotal } = useMemo(() => {
    let expenses = 0;
    let purchases = 0;
    for (const item of filteredItems) {
      const val = Number(item.usd_amount ?? item.amount ?? 0);
      if (item.source_type === 'Purchase') purchases += val;
      else expenses += val;
    }
    return {
      filteredExpenses: expenses,
      filteredPurchases: purchases,
      filteredTotal: expenses + purchases,
    };
  }, [filteredItems]);

  const clearFilters = () => {
    setSearchQuery('');
    setTypeFilter('All');
    setDateFrom('');
    setDateTo('');
  };

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await api.get<QuotationDocument>(`/quotations/${projectId}`);
        if (active) setDoc(res.data);
      } catch (err) {
        if (active) showError(extractApiError(err, 'Failed to load quotation document.'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [projectId, showError]);

  if (loading) {
    return <div className="h-96 app-card animate-pulse" />;
  }

  if (!doc) {
    return (
      <div className="app-card border border-red-200 p-6">
        <p className="text-sm text-red-700">Quotation document could not be loaded.</p>
        <Link to="/quotations" className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#0B4A99] hover:underline">
          <ArrowLeft className="w-4 h-4" /> Back to Quotations
        </Link>
      </div>
    );
  }

  const { company, project, documentDate, preparedBy, items } = doc;

  const activeFilterSummaryParts = [
    normalizedQuery ? `"${searchQuery.trim()}"` : null,
    typeFilter !== 'All' ? typeFilter : null,
    dateFrom || dateTo ? `${dateFrom ? formatDisplayDate(dateFrom) : 'Start'} – ${dateTo ? formatDisplayDate(dateTo) : 'Now'}` : null,
  ].filter(Boolean);
  const activeFilterLabel = activeFilterSummaryParts.join(' · ');

  const handleDownloadPdf = async () => {
    setExporting(true);
    try {
      await exportA4Pdf({
        filename: `${project.project_code}_Quotation_Summary${normalizedQuery ? `_${searchQuery.trim().replace(/[^a-zA-Z0-9_-]+/g, '_')}` : ''}.pdf`,
        company,
        documentTitle: company.quotation_header || 'PROJECT QUOTATION / FINANCIAL SUMMARY',
        subtitle: isFiltered
          ? `${project.project_code} — ${project.project_name} (Filter: ${activeFilterLabel})`
          : `${project.project_code} — ${project.project_name}`,
        documentDate,
        preparedBy,
        metadata: [
          { label: 'Project Name', value: project.project_name },
          { label: 'Project Code', value: project.project_code },
          { label: 'Client Name', value: project.client_name },
          { label: 'Location', value: project.location },
          { label: 'Start Date', value: formatDisplayDate(project.start_date) },
          { label: 'Expected End', value: formatDisplayDate(project.expected_completion_date) },
        ],
        columns: ['Date', 'Type', 'Description', 'Reference', 'Currency', 'Total (SH.)', 'Total (USD)'],
        rows: filteredItems.map((item) => [
          formatDisplayDate(item.date),
          item.source_type,
          item.description,
          item.reference_number || '—',
          item.currency || 'USD',
          item.sh_amount !== null && item.sh_amount !== undefined ? formatShilling(item.sh_amount) : '—',
          formatUsd(item.usd_amount ?? item.amount),
        ]),
        columnAlignments: { 5: 'right', 6: 'right' },
        summaryRows: isFiltered
          ? [
              { label: 'Filtered Expenses (USD)', value: formatUsd(filteredExpenses) },
              { label: 'Filtered Purchases (USD)', value: formatUsd(filteredPurchases) },
              { label: 'Filtered Total (USD)', value: formatUsd(filteredTotal), highlight: 'navy' },
              { label: 'Overall Project Cost (USD)', value: formatUsd(project.total_project_cost) },
              { label: 'Contract Amount (USD)', value: formatUsd(project.contract_amount) },
              {
                label: 'Profit / Loss (USD)',
                value: project.has_financial_data ? formatUsd(project.profit_loss) : '$0.00',
                highlight: !project.has_financial_data ? 'muted' : project.profit_loss >= 0 ? 'positive' : 'negative',
              },
            ]
          : [
              { label: 'Total Expenses (USD)', value: formatUsd(project.total_expenses) },
              { label: 'Total Purchases (USD)', value: formatUsd(project.total_purchases) },
              { label: 'Total Project Cost (USD)', value: formatUsd(project.total_project_cost), highlight: 'navy' },
              { label: 'Contract Amount (USD)', value: formatUsd(project.contract_amount) },
              {
                label: 'Remaining Budget (USD)',
                value: formatUsd(project.remaining_budget),
                highlight: project.remaining_budget >= 0 ? 'positive' : 'negative',
              },
              {
                label: 'Profit / Loss (USD)',
                value: project.has_financial_data ? formatUsd(project.profit_loss) : '$0.00',
                highlight: !project.has_financial_data ? 'muted' : project.profit_loss >= 0 ? 'positive' : 'negative',
              },
            ],
        // note: 'All grand totals are in USD ($). Total Project Cost = Total Expenses + Total Purchases. Profit / Loss = Contract Amount - Total Project Cost. Remaining Budget = Project Budget - Total Project Cost.',
      });
    } finally {
      setExporting(false);
    }
  };

  const mobileMetadata: MobileReportMetaItem[] = [
    { label: 'Location:', value: project.location || '—', icon: 'location' },
    {
      label: 'Status:',
      value: project.status,
      icon: 'status',
      tone: project.status === 'Cancelled' ? 'negative' : 'positive',
    },
    {
      label: isFiltered ? 'Matching:' : 'Transactions:',
      value: isFiltered ? `${filteredItems.length} / ${items.length}` : String(items.length),
      icon: 'count',
    },
  ];

  const mobileTransactions: MobileReportTransactionRow[] = filteredItems.map((item) => ({
    key: `${item.source_type}-${item.id}`,
    date: formatDisplayDate(item.date),
    badge: item.source_type,
    badgeTone: item.source_type === 'Purchase' ? 'amber' : 'blue',
    description: item.description,
    subline:
      item.sh_amount !== null && item.sh_amount !== undefined
        ? `${item.reference_number ? `${item.reference_number} · ` : ''}${formatShilling(item.sh_amount)} SH.`
        : item.reference_number || undefined,
    amount: formatUsd(item.usd_amount ?? item.amount),
  }));

  const mobileSummaryLeft: MobileReportSummaryItem[] = isFiltered
    ? [
        { label: 'Filtered Expenses', value: formatUsd(filteredExpenses) },
        { label: 'Filtered Purchases', value: formatUsd(filteredPurchases) },
        { label: 'Filtered Total (USD)', value: formatUsd(filteredTotal), tone: 'navy' },
      ]
    : [
        { label: 'Total Expenses (USD)', value: formatUsd(project.total_expenses) },
        { label: 'Total Purchases (USD)', value: formatUsd(project.total_purchases) },
        { label: 'Total Project Cost (USD)', value: formatUsd(project.total_project_cost), tone: 'navy' },
      ];

  const mobileSummaryRight: MobileReportSummaryItem[] = isFiltered
    ? [
        { label: 'Project Total Cost', value: formatUsd(project.total_project_cost) },
        { label: 'Contract Amount (USD)', value: formatUsd(project.contract_amount) },
        {
          label: 'Profit / Loss (USD)',
          value: project.has_financial_data ? formatUsd(project.profit_loss) : '$0.00',
          tone: !project.has_financial_data ? 'default' : project.profit_loss >= 0 ? 'positive' : 'negative',
        },
      ]
    : [
        { label: 'Contract Amount (USD)', value: formatUsd(project.contract_amount) },
        {
          label: 'Remaining Budget (USD)',
          value: formatUsd(project.remaining_budget),
          tone: project.remaining_budget >= 0 ? 'positive' : 'negative',
        },
        {
          label: 'Profit / Loss (USD)',
          value: project.has_financial_data ? formatUsd(project.profit_loss) : '$0.00',
          tone: !project.has_financial_data ? 'default' : project.profit_loss >= 0 ? 'positive' : 'negative',
        },
      ];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Toolbar (hidden in print) */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <Link
          to="/quotations"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#0B4A99] hover:underline w-fit py-1"
        >
          <ArrowLeft className="w-4 h-4" /> All Project Quotations
        </Link>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 h-10 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print A4</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={exporting}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 h-10 text-xs sm:text-sm font-semibold text-white app-btn-gradient rounded-xl disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{exporting ? 'Generating...' : 'Download PDF'}</span>
          </button>
        </div>
      </div>

      {/* In-Project Quotation Filter Bar */}
      <div className="no-print app-card p-3 sm:p-4 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          {/* Specific Item Search (e.g. wastaad, alaab, ref) */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search inside project (e.g., wastaad, alaab, ref)..."
              aria-label="Filter transactions inside project"
              className="w-full h-10 pl-10 pr-9 text-sm bg-[#F8FAFC] focus:bg-white border border-slate-200 rounded-xl text-[#071E3D] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-[#0B4A99] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Type Filter Pills */}
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl shrink-0">
            {(['All', 'Expense', 'Purchase'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap flex-1 sm:flex-none cursor-pointer ${
                  typeFilter === t ? 'bg-white text-[#0B4A99] font-semibold shadow-sm' : 'text-slate-600 font-medium hover:text-[#071E3D]'
                }`}
              >
                {t === 'All' ? 'All Types' : t === 'Expense' ? 'Expenses' : 'Purchases'}
              </button>
            ))}
          </div>

          {/* Date Range Filter */}
          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Filter from date"
              title="From date"
              className="h-10 px-2.5 text-xs font-mono bg-[#F8FAFC] focus:bg-white border border-slate-200 rounded-xl text-[#071E3D] focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Filter to date"
              title="To date"
              className="h-10 px-2.5 text-xs font-mono bg-[#F8FAFC] focus:bg-white border border-slate-200 rounded-xl text-[#071E3D] focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
            />
          </div>
        </div>

        {isFiltered && (
          <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[#0B4A99] min-w-0">
              <Filter className="w-3.5 h-3.5 shrink-0 text-[#0F8FF4]" />
              <span className="font-semibold">
                Filter: {activeFilterLabel}
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-700">
                Showing <strong className="font-mono">{filteredItems.length}</strong> of{' '}
                <strong className="font-mono">{items.length}</strong>
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-700">
                Filtered Total: <strong className="font-mono text-[#0B4A99]">{formatUsd(filteredTotal)}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0B4A99] bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
        )}
      </div>

      {/* Mobile Document View (App / PWA) */}
      <div className="md:hidden print:hidden">
        <MobileReportView
          company={company}
          documentDate={documentDate}
          preparedBy={preparedBy}
          bannerTitle={`${project.project_code} — ${project.project_name}`}
          bannerSubtitle={
            isFiltered
              ? `Filtered: ${activeFilterLabel}`
              : company.quotation_header || 'Project Quotation / Financial Report'
          }
          project={project}
          metadataItems={mobileMetadata}
          sectionTitle={isFiltered ? `Filtered Transactions (${filteredItems.length})` : 'Project Transactions'}
          transactionRows={mobileTransactions}
          emptyMessage={
            isFiltered
              ? 'No items match your current filter inside this project.'
              : 'No expenses or purchases recorded for this project yet.'
          }
          summaryLeft={mobileSummaryLeft}
          summaryRight={mobileSummaryRight}
          formatUsd={formatUsd}
        />
      </div>

      {/* Desktop & A4 Printable Document Sheet */}
      <div className="hidden md:block print:block print-container bg-white border border-slate-200 rounded-lg p-6 sm:p-10 max-w-[210mm] mx-auto shadow-sm">
        {/* Document Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6 pb-6 border-b-2 border-[#0F2342]">
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <CompanyLogo src={company.logo_url} className="w-20 h-20 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#0F2342] leading-tight">
                {company.company_name}
              </h1>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">{company.address}</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                {company.phone} · {company.email}
              </p>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0086D7] mt-2">
                {company.quotation_header || 'PROJECT QUOTATION / FINANCIAL SUMMARY'}
              </p>
            </div>
          </div>

          <div className="shrink-0 sm:min-w-[215px] bg-slate-50 border border-slate-200 rounded-md px-4 py-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500 font-medium">Document Date</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatDisplayDate(documentDate)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500 font-medium">Project Code</span>
              <span className="font-mono font-bold text-[#0F2342]">{project.project_code}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500 font-medium">Currency</span>
              <span className="font-mono font-semibold text-slate-900">USD ($)</span>
            </div>
          </div>
        </div>

        {/* Project Information Block */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5 bg-slate-50 border border-slate-200 rounded-md p-4 my-6 text-xs">
          <div className="flex justify-between gap-2">
            <span className="font-semibold text-slate-500">Project Name:</span>
            <span className="font-semibold text-slate-900 text-right">{project.project_name}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="font-semibold text-slate-500">Client Name:</span>
            <span className="font-medium text-slate-900 text-right">{project.client_name}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="font-semibold text-slate-500">Project Start Date:</span>
            <span className="font-mono text-slate-900">{formatDisplayDate(project.start_date)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="font-semibold text-slate-500">Expected Completion:</span>
            <span className="font-mono text-slate-900">{formatDisplayDate(project.expected_completion_date)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="font-semibold text-slate-500">Location:</span>
            <span className="text-slate-900 text-right">{project.location}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="font-semibold text-slate-500">Project Budget (USD):</span>
            <span className="font-mono font-semibold text-slate-900">{formatUsd(project.project_budget)}</span>
          </div>
        </div>

        {/* Active Filter Note inside A4 Document */}
        {isFiltered && (
          <div className="mb-4 px-3 py-2 bg-[#EBF3FB] border border-[#BFDBFE] rounded text-xs text-[#0F2342] flex items-center justify-between gap-4">
            <span>
              <strong>Active Filter:</strong> {activeFilterLabel}
            </span>
            <span className="font-mono">
              Showing {filteredItems.length} of {items.length} transactions
            </span>
          </div>
        )}

        {/* Itemized Costs Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#0F2342] text-white text-xs font-semibold">
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Description</th>
                <th className="py-2.5 px-3">Reference</th>
                <th className="py-2.5 px-3">Currency</th>
                <th className="py-2.5 px-3 text-right">Total (SH.)</th>
                <th className="py-2.5 px-3 text-right">Total (USD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    {isFiltered
                      ? 'No items match your current filter inside this project.'
                      : 'No expenses or purchases recorded for this project yet.'}
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => (
                  <tr key={`${item.source_type}-${item.id}`} className="even:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                      {formatDisplayDate(item.date)}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-700 whitespace-nowrap">{item.source_type}</td>
                    <td className="py-2.5 px-3 text-slate-900">{item.description}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                      {item.reference_number || '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-medium text-slate-700 whitespace-nowrap">
                      {item.currency || 'USD'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {item.sh_amount !== null && item.sh_amount !== undefined ? formatShilling(item.sh_amount) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatUsd(item.usd_amount ?? item.amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Financial Summary */}
        <div className="mt-8 flex flex-col sm:flex-row justify-end gap-6 items-start">
          {/* <div className="text-xs text-slate-600 max-w-sm space-y-1.5">
            <p className="font-semibold text-slate-800">Financial Calculation Note</p>
            <p>
              All totals are calculated from verified project transactions in USD ($). Total Project Cost = Total Expenses + Total Purchases. Profit / Loss = Contract Amount − Total Project Cost. Remaining Budget = Project Budget − Total Project Cost.
            </p>
          </div> */}

          <div className="w-full sm:w-80 bg-slate-50/70 border border-slate-200 rounded-md p-4 space-y-2.5 text-xs">
            {isFiltered ? (
              <>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-600">Filtered Expenses (USD)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatUsd(filteredExpenses)}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-600">Filtered Purchases (USD)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatUsd(filteredPurchases)}
                  </span>
                </div>
                <div className="flex justify-between gap-4 pt-2 border-t border-slate-200">
                  <span className="font-bold text-[#0F2342]">Filtered Total (USD)</span>
                  <span className="font-mono font-bold text-[#0F2342] tabular-nums">
                    {formatUsd(filteredTotal)}
                  </span>
                </div>
                <div className="flex justify-between gap-4 pt-2 border-t border-slate-200">
                  <span className="text-slate-600">Overall Project Cost (USD)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatUsd(project.total_project_cost)}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-600">Contract Amount (USD)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatUsd(project.contract_amount)}
                  </span>
                </div>
                <div className="flex justify-between gap-4 pt-2 border-t border-slate-200 text-[13px]">
                  <span className="font-bold text-slate-900">Overall Profit / Loss (USD)</span>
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
              </>
            ) : (
              <>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-600">Total Expenses (USD)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatUsd(project.total_expenses)}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-600">Total Purchases (USD)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatUsd(project.total_purchases)}
                  </span>
                </div>
                <div className="flex justify-between gap-4 pt-2 border-t border-slate-200">
                  <span className="font-bold text-slate-900">Total Project Cost (USD)</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {formatUsd(project.total_project_cost)}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-600">Contract Amount (USD)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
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
                <div className="flex justify-between gap-4 pt-2 border-t border-slate-200 text-[13px]">
                  <span className="font-bold text-slate-900">Profit / Loss (USD)</span>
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
              </>
            )}
          </div>
        </div>

        {/* Signature & Footer */}
        <div className="mt-14 pt-6 border-t border-slate-200 grid grid-cols-2 gap-8 text-xs">
          <div>
            <div className="border-t border-slate-400 w-48 pt-2">
              <p className="font-semibold text-slate-900">Prepared By: {preparedBy}</p>
              <p className="text-slate-500">Accountant / Finance Department</p>
            </div>
          </div>
          <div className="flex justify-end">
            <div className="border-t border-slate-400 w-48 pt-2 text-right">
              <p className="font-semibold text-slate-900">{company.signature_name}</p>
              <p className="text-slate-500">{company.signature_title}</p>
            </div>
          </div>
        </div>

        <div className="mt-8 pt-3 border-t border-slate-200 text-center text-[11px] text-slate-500">
          {company.footer_text}
        </div>
      </div>
    </div>
  );
}
