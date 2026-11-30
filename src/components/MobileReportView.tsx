import {
  BarChart3,
  Calendar,
  CheckCircle2,
  FileText,
  Info,
  List,
  MapPin,
} from 'lucide-react';
import { CompanyLogo } from './CompanyLogo.tsx';
import { formatDisplayDate } from '../utils/format.ts';
import type { CompanySettings, Project } from '../types/index.ts';

export interface MobileReportMetaItem {
  label: string;
  value: string;
  tone?: 'navy' | 'positive' | 'negative';
  icon?: 'location' | 'status' | 'count' | 'date';
}

export interface MobileReportTransactionRow {
  key: string;
  date: string;
  badge: string;
  badgeTone?: 'blue' | 'amber' | 'emerald' | 'slate';
  description: string;
  subline?: string;
  amount: string;
}

export interface MobileReportProjectRow {
  key: string;
  code: string;
  name: string;
  status: string;
  contract: string;
  expenses: string;
  purchases: string;
  totalCost: string;
  remaining: string;
  profitLoss: string;
  profitPositive: boolean;
  hasFinancialData: boolean;
}

export interface MobileReportSummaryItem {
  label: string;
  value: string;
  tone?: 'default' | 'navy' | 'positive' | 'negative';
}

interface MobileReportViewProps {
  company: CompanySettings;
  documentDate: string;
  preparedBy: string;
  bannerTitle: string;
  bannerSubtitle: string;
  project?: Project | null;
  metadataItems: MobileReportMetaItem[];
  sectionTitle: string;
  transactionRows?: MobileReportTransactionRow[];
  projectRows?: MobileReportProjectRow[];
  emptyMessage?: string;
  summaryLeft: MobileReportSummaryItem[];
  summaryRight: MobileReportSummaryItem[];
  formatUsd: (val: number) => string;
}

export function MobileReportView({
  company,
  documentDate,
  preparedBy,
  bannerTitle,
  bannerSubtitle,
  project,
  metadataItems,
  sectionTitle,
  transactionRows,
  projectRows,
  emptyMessage = 'No records available for the selected filters.',
  summaryLeft,
  summaryRight,
  formatUsd,
}: MobileReportViewProps) {
  const renderMetaIcon = (icon?: MobileReportMetaItem['icon']) => {
    switch (icon) {
      case 'location':
        return <MapPin className="w-4 h-4 text-[#0F2342] shrink-0" />;
      case 'status':
        return <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />;
      case 'date':
        return <Calendar className="w-4 h-4 text-[#0F2342] shrink-0" />;
      default:
        return <List className="w-4 h-4 text-[#0F2342] shrink-0" />;
    }
  };

  const badgeClass = (tone?: MobileReportTransactionRow['badgeTone']) => {
    switch (tone) {
      case 'amber':
        return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
      case 'emerald':
        return 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]';
      case 'slate':
        return 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]';
      default:
        return 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]';
    }
  };

  const summaryValueClass = (tone?: MobileReportSummaryItem['tone']) => {
    switch (tone) {
      case 'positive':
        return 'text-[#059669]';
      case 'negative':
        return 'text-[#DC2626]';
      case 'navy':
        return 'text-[#0F2342]';
      default:
        return 'text-[#0F172A]';
    }
  };

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3 shadow-sm space-y-3">
      {/* Company Header */}
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#E2E8F0]">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <CompanyLogo src={company.logo_url} className="w-12 h-12 rounded-xl shrink-0" />
          <div className="min-w-0">
            <h2 className="text-[12.5px] font-bold tracking-tight text-[#0F2342] leading-tight truncate">
              {company.company_name}
            </h2>
            {company.address && (
              <p className="text-[10px] text-[#475569] leading-snug mt-0.5 truncate">{company.address}</p>
            )}
            <p className="text-[10px] text-[#475569] leading-snug truncate">
              {company.phone}
              {company.phone && company.email ? ' | ' : ''}
              {company.email}
            </p>
          </div>
        </div>

        <div className="shrink-0 text-right text-[10px] leading-snug space-y-0.5">
          <p className="text-[#475569]">
            Date: <strong className="font-mono text-[#0F2342]">{formatDisplayDate(documentDate)}</strong>
          </p>
          <p className="text-[#475569]">
            Currency: <strong className="font-mono text-[#0F2342]">{company.currency || 'USD'} ($)</strong>
          </p>
          <p className="text-[#475569] truncate max-w-[130px]">
            Prepared By: <strong className="text-[#0F2342]">{preparedBy}</strong>
          </p>
        </div>
      </div>

      {/* Navy Title Pill Banner */}
      <div className="bg-[#0F2342] text-white rounded-xl px-3.5 py-2.5 flex items-center gap-3 shadow-xs">
        <div className="w-9 h-9 rounded-lg bg-[rgba(255,255,255,0.12)] flex items-center justify-center shrink-0">
          <FileText className="w-5 h-5 text-white" />
        </div>
        <div className="min-w-0">
          <p className="text-[15px] font-bold tracking-tight text-white leading-tight truncate">{bannerTitle}</p>
          <p className="text-[11px] text-[#CBD5E1] leading-tight mt-0.5 truncate">{bannerSubtitle}</p>
        </div>
      </div>

      {/* Project Information Card (Single-Project Mode) */}
      {project && (
        <div className="border border-[#CBD5E1] rounded-xl overflow-hidden bg-white">
          <div className="inline-flex items-center gap-1.5 bg-[#0F2342] text-white px-3 py-1.5 rounded-br-xl text-[11px] font-bold">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>Project Information</span>
          </div>

          <div className="p-2.5 grid grid-cols-1 min-[360px]:grid-cols-2 gap-x-2.5 gap-y-1.5 text-[10px]">
            <div className="space-y-1.5">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5">
                <span className="bg-[#EBF3FB] text-[#0F2342] font-semibold px-2 py-1 rounded truncate">
                  Project:
                </span>
                <span className="font-mono font-semibold text-[#0F172A] truncate">
                  {project.project_code} — {project.project_name}
                </span>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5">
                <span className="bg-[#EBF3FB] text-[#0F2342] font-semibold px-2 py-1 rounded truncate">
                  Client:
                </span>
                <span className="font-medium text-[#0F172A] truncate">{project.client_name || '—'}</span>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5">
                <span className="bg-[#EBF3FB] text-[#0F2342] font-semibold px-2 py-1 rounded truncate">
                  Start Date:
                </span>
                <span className="font-mono text-[#0F172A] truncate">{formatDisplayDate(project.start_date)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] items-center gap-1.5">
                <span className="bg-[#EBF3FB] text-[#0F2342] font-semibold px-2 py-1 rounded truncate">
                  Expected Completion:
                </span>
                <span className="font-mono text-[#0F172A] truncate text-right">
                  {formatDisplayDate(project.expected_completion_date)}
                </span>
              </div>
              <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] items-center gap-1.5">
                <span className="bg-[#EBF3FB] text-[#0F2342] font-semibold px-2 py-1 rounded truncate">
                  Contract Quote (USD):
                </span>
                <span className="font-mono font-semibold text-[#0F172A] truncate text-right tabular-nums">
                  {formatUsd(project.contract_amount)}
                </span>
              </div>
              <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] items-center gap-1.5">
                <span className="bg-[#EBF3FB] text-[#0F2342] font-semibold px-2 py-1 rounded truncate">
                  Recognized Revenue:
                </span>
                <span className="font-mono text-[#0F172A] truncate text-right tabular-nums">
                  {formatUsd(project.recognized_revenue)}
                </span>
              </div>
              <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] items-center gap-1.5">
                <span className="bg-[#EBF3FB] text-[#0F2342] font-semibold px-2 py-1 rounded truncate">
                  Project Budget (USD):
                </span>
                <span className="font-mono font-semibold text-[#0F172A] truncate text-right tabular-nums">
                  {formatUsd(project.project_budget)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3-Column Metadata Strip */}
      {metadataItems.length > 0 && (
        <div
          className="border border-[#E2E8F0] rounded-xl px-2 py-2 grid divide-x divide-[#E2E8F0] bg-white"
          style={{ gridTemplateColumns: `repeat(${Math.min(3, metadataItems.length)}, minmax(0, 1fr))` }}
        >
          {metadataItems.slice(0, 3).map((item) => (
            <div key={item.label} className="flex items-center gap-1.5 px-1.5 min-w-0">
              {renderMetaIcon(item.icon)}
              <div className="min-w-0">
                <p className="text-[9.5px] text-[#64748B] leading-tight truncate">{item.label}</p>
                <p
                  className={`text-[11px] font-bold leading-tight truncate ${
                    item.tone === 'positive'
                      ? 'text-[#059669]'
                      : item.tone === 'negative'
                      ? 'text-[#DC2626]'
                      : 'text-[#0F2342]'
                  }`}
                >
                  {item.value}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Transactions / Projects Card */}
      <div className="border border-[#CBD5E1] rounded-xl overflow-hidden bg-white">
        <div className="bg-[#0F2342] text-white px-3 py-2 flex items-center gap-2 text-xs font-bold">
          <List className="w-4 h-4 shrink-0" />
          <span className="truncate">{sectionTitle}</span>
        </div>

        {transactionRows ? (
          transactionRows.length === 0 ? (
            <div className="py-6 px-3 text-center text-xs text-[#64748B]">{emptyMessage}</div>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {transactionRows.map((row) => (
                <div key={row.key} className="px-2.5 py-2 flex items-center gap-2 text-[11px]">
                  <div className="flex items-center gap-1 text-[#475569] font-mono shrink-0 text-[10px]">
                    <Calendar className="w-3 h-3 text-[#64748B] shrink-0" />
                    <span>{row.date}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[9.5px] font-semibold shrink-0 whitespace-nowrap max-w-[82px] truncate ${badgeClass(
                      row.badgeTone
                    )}`}
                  >
                    {row.badge}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[#0F172A] font-medium truncate">{row.description}</p>
                    {row.subline && <p className="text-[9.5px] text-[#64748B] truncate">{row.subline}</p>}
                  </div>
                  <span className="font-mono font-bold text-[#0F2342] tabular-nums shrink-0 text-[11px]">
                    {row.amount}
                  </span>
                </div>
              ))}
            </div>
          )
        ) : projectRows ? (
          projectRows.length === 0 ? (
            <div className="py-6 px-3 text-center text-xs text-[#64748B]">{emptyMessage}</div>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {projectRows.map((row) => (
                <div key={row.key} className="px-3 py-2.5 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-[#0F2342]">{row.code}</span>
                      <span className="text-[#64748B] mx-1">·</span>
                      <span className="font-semibold text-[#0F172A]">{row.name}</span>
                    </div>
                    <span
                      className={`font-mono font-bold tabular-nums shrink-0 ${
                        !row.hasFinancialData
                          ? 'text-[#64748B]'
                          : row.profitPositive
                          ? 'text-[#059669]'
                          : 'text-[#DC2626]'
                      }`}
                    >
                      {row.profitLoss}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10px] bg-[#F8FAFC] rounded-lg px-2 py-1.5">
                    <div>
                      <span className="text-[#64748B] block">Contract</span>
                      <span className="font-mono font-semibold text-[#0F172A]">{row.contract}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B] block">Total Cost</span>
                      <span className="font-mono font-semibold text-[#E11D48]">{row.totalCost}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[#64748B] block">Rem. Budget</span>
                      <span className="font-mono font-semibold text-[#1D4ED8]">{row.remaining}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : null}
      </div>

      {/* Financial Summary Card (2-Column Grid matching Mockup) */}
      {(summaryLeft.length > 0 || summaryRight.length > 0) && (
        <div className="border border-[#CBD5E1] rounded-xl overflow-hidden bg-white">
          <div className="bg-[#0F2342] text-white px-3 py-2 flex items-center gap-2 text-xs font-bold">
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span>Financial Summary</span>
          </div>

          <div
            className={`p-2.5 sm:p-3 grid gap-x-3 gap-y-2 text-[10.5px] ${
              summaryRight.length > 0 ? 'grid-cols-1 min-[360px]:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            <div
              className={`space-y-1.5 ${
                summaryRight.length > 0 ? 'min-[360px]:pr-3 min-[360px]:border-r min-[360px]:border-[#E2E8F0]' : ''
              }`}
            >
              {summaryLeft.map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-2">
                  <span className="text-[#475569] font-medium truncate">{item.label}</span>
                  <span className={`font-mono font-bold tabular-nums shrink-0 ${summaryValueClass(item.tone)}`}>
                    {item.value}
                  </span>
                </div>
              ))}
            </div>

            {summaryRight.length > 0 && (
              <div className="space-y-1.5 pt-2 min-[360px]:pt-0 border-t min-[360px]:border-t-0 border-[#E2E8F0]">
                {summaryRight.map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-2">
                    <span className="text-[#475569] font-medium truncate">{item.label}</span>
                    <span className={`font-mono font-bold tabular-nums shrink-0 ${summaryValueClass(item.tone)}`}>
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer Signature Note */}
      <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between text-[10px] text-[#64748B] gap-2">
        <span className="truncate">
          Prepared By: <strong className="text-[#0F2342]">{preparedBy}</strong>
        </span>
        <span className="truncate text-right">
          <strong className="text-[#0F2342]">{company.signature_name}</strong> · {company.signature_title}
        </span>
      </div>
    </div>
  );
}
