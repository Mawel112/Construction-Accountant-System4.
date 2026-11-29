import React, { useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Building2,
  Receipt,
  FileSpreadsheet,
  ShoppingCart,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  Home,
  FileText,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { CompanyLogo } from './CompanyLogo.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type { UserPermissions } from '../types/index.ts';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  permission: keyof Omit<UserPermissions, 'allowedProjectIds'>;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard' },
  { label: 'Projects', to: '/projects', icon: Building2, permission: 'projects' },
  { label: 'Expenses', to: '/expenses', icon: Receipt, permission: 'expenses' },
  { label: 'Quotations', to: '/quotations', icon: FileSpreadsheet, permission: 'quotations' },
  { label: 'Purchases', to: '/purchases', icon: ShoppingCart, permission: 'purchases' },
  { label: 'Reports', to: '/reports', icon: BarChart3, permission: 'reports' },
  { label: 'Users & Settings', to: '/settings', icon: Settings, permission: 'settings' },
];

const MOBILE_BOTTOM_CANDIDATES: NavItem[] = [
  { label: 'Home', to: '/', icon: Home, permission: 'dashboard' },
  { label: 'Reports', to: '/reports', icon: BarChart3, permission: 'reports' },
  { label: 'Projects', to: '/projects', icon: FileText, permission: 'projects' },
  { label: 'Settings', to: '/settings', icon: Settings, permission: 'settings' },
  { label: 'Expenses', to: '/expenses', icon: Receipt, permission: 'expenses' },
  { label: 'Purchases', to: '/purchases', icon: ShoppingCart, permission: 'purchases' },
  { label: 'Quotations', to: '/quotations', icon: FileSpreadsheet, permission: 'quotations' },
];

const PAGE_TITLES: Array<{ prefix: string; title: string }> = [
  { prefix: '/projects/', title: 'Projects / Financial Ledger' },
  { prefix: '/projects', title: 'Projects Management' },
  { prefix: '/expenses', title: 'Expenses Management' },
  { prefix: '/quotations/', title: 'Quotations / Project Financial Summary' },
  { prefix: '/quotations', title: 'Quotations Management' },
  { prefix: '/purchases', title: 'Purchases & Suppliers' },
  { prefix: '/reports', title: 'Financial Reports & A4 Printing' },
  { prefix: '/settings', title: 'Users, Permissions & Company Settings' },
  { prefix: '/', title: 'Financial Overview' },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, company, logout, hasPermission } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const visibleNav = NAV_ITEMS.filter((item) => hasPermission(item.permission));
  const mobileBottomTabs = useMemo(
    () => MOBILE_BOTTOM_CANDIDATES.filter((item) => hasPermission(item.permission)).slice(0, 4),
    [hasPermission]
  );

  const pageTitle =
    PAGE_TITLES.find((entry) =>
      entry.prefix === '/' ? location.pathname === '/' : location.pathname.startsWith(entry.prefix)
    )?.title ?? 'Accountant Workspace';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const currencyLabel = company?.currency || 'USD';
  const roleLabel = user?.role === 'admin' ? 'Admin' : 'Accountant';

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 overflow-x-clip">
      {/* Mobile Drawer Backdrop */}
      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-[rgba(15,23,42,0.5)] lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Left Navy Sidebar (Always Fixed on Desktop + Slide-Out Drawer on Mobile) */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 lg:z-30 w-64 bg-[#0F2342] text-slate-100 flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-5 border-b border-[rgba(255,255,255,0.12)]">
          <div className="flex items-center gap-3 min-w-0">
            <CompanyLogo src={company?.logo_url} className="w-11 h-11 bg-white" />
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-tight text-white truncate">
                {company?.company_name || 'A-MIISAAN CONSTRUCTION CO.'}
              </p>
              <p className="text-xs text-[#FBBF24] font-medium truncate">Accountant System</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden text-slate-300 hover:text-white p-1.5 min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main Navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[rgba(255,255,255,0.14)] text-white border border-[rgba(255,255,255,0.18)]'
                      : 'text-slate-300 hover:bg-[rgba(255,255,255,0.07)] hover:text-white border border-transparent'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0 text-[#FBBF24]" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[rgba(255,255,255,0.12)] space-y-2.5">
          <div className="mb-1 px-1">
            <p className="text-sm font-semibold text-white truncate">{user?.full_name}</p>
            <p className="text-xs text-slate-300 truncate">
              {user?.role === 'admin' ? 'Administrator' : 'Accountant'} · {user?.email}
            </p>
          </div>
          <div className="lg:hidden">
            <PWAInstallButton />
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium text-slate-200 bg-[rgba(255,255,255,0.1)] hover:bg-[rgba(255,255,255,0.18)] rounded-md transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64 print:pl-0">
        {/* Fixed Mobile Navy Top Brand Bar */}
        <header className="no-print lg:hidden fixed top-0 inset-x-0 z-30 bg-[#0F2342] text-white px-3.5 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] border-b border-[rgba(255,255,255,0.12)] shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <CompanyLogo src={company?.logo_url} className="w-9 h-9 bg-white rounded-xl" />
              <div className="min-w-0">
                <p className="text-sm font-bold tracking-tight text-white truncate">
                  {company?.company_name || 'A-MIISAAN CONSTRUCTION CO.'}
                </p>
                <p className="text-xs text-[#FBBF24] font-medium truncate">Accountant System</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-xl border border-[rgba(255,255,255,0.24)] bg-[rgba(255,255,255,0.1)] hover:bg-[rgba(255,255,255,0.18)] text-white transition-colors"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Desktop White Sticky Header */}
        <header className="no-print hidden lg:flex sticky top-0 z-20 h-14 bg-white border-b border-slate-200 px-6 items-center justify-between gap-4">
          <h1 className="text-base font-semibold text-slate-900 truncate">{pageTitle}</h1>

          <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0 whitespace-nowrap">
            <PWAInstallButton compact />
            <span className="font-mono">
              Currency: <strong className="text-slate-900">{currencyLabel}</strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              Role: <strong className="text-slate-900">{roleLabel}</strong>
            </span>
          </div>
        </header>

        <main className="flex-1 px-3 pt-[calc(4.5rem+env(safe-area-inset-top))] pb-24 sm:px-6 sm:pt-[calc(5rem+env(safe-area-inset-top))] sm:pb-24 lg:p-8 print:p-0 max-w-[1440px] w-full mx-auto">
          {/* Mobile Page Title & Metadata Header */}
          <div className="no-print lg:hidden mb-3.5">
            <h1 className="text-[22px] leading-tight font-bold tracking-tight text-[#0F2342] truncate">{pageTitle}</h1>
            <p className="mt-1 text-xs text-[#64748B] flex items-center gap-2 whitespace-nowrap">
              <span>
                Currency: <strong className="font-semibold text-[#0F2342]">{currencyLabel}</strong>
              </span>
              <span className="text-[#CBD5E1]" aria-hidden="true">
                •
              </span>
              <span>
                Role: <strong className="font-semibold text-[#0F2342]">{roleLabel}</strong>
              </span>
            </p>
          </div>

          {children}
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar */}
      {mobileBottomTabs.length > 0 && (
        <nav
          aria-label="Mobile Quick Navigation"
          className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#FFFFFF] border-t border-[#E2E8F0] pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,35,66,0.06)]"
        >
          <div
            className="grid items-center h-15"
            style={{ gridTemplateColumns: `repeat(${mobileBottomTabs.length}, minmax(0, 1fr))` }}
          >
            {mobileBottomTabs.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `relative flex flex-col items-center justify-center min-h-[48px] h-full gap-0.5 px-1 transition-colors ${
                      isActive ? 'text-[#0284C7]' : 'text-[#475569] hover:text-[#0F172A]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-[#0284C7]' : 'text-[#475569]'}`} />
                      <span
                        className={`text-[11px] leading-tight whitespace-nowrap ${
                          isActive ? 'font-semibold text-[#0284C7]' : 'font-medium text-[#475569]'
                        }`}
                      >
                        {item.label}
                      </span>
                      {isActive && (
                        <span className="mt-0.5 h-0.5 w-10 rounded-full bg-[#0284C7]" aria-hidden="true" />
                      )}
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
