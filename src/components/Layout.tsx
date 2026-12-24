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
  const userInitial = (user?.full_name || 'A').trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-screen flex bg-[#F3F6FA] text-[#0F1E36] overflow-x-clip">
      {/* Mobile Drawer Backdrop */}
      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-[rgba(4,24,52,0.56)] lg:hidden backdrop-blur-[1px]"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Left Deep Ocean Navy Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 lg:z-30 w-[252px] app-sidebar-gradient text-slate-100 flex flex-col transition-transform duration-200 lg:translate-x-0 shadow-[4px_0_24px_rgba(3,22,49,0.18)] ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-0.5 rounded-2xl app-icon-blue shrink-0">
              <CompanyLogo src={company?.logo_url} className="w-10 h-10 bg-white rounded-[14px] border-0" />
            </div>
            <div className="min-w-0">
              <p className="text-[14px] font-bold tracking-tight text-white truncate">
                {company?.company_name || 'A-MIISAAN'}
              </p>
              <p className="text-[11px] text-[#7DD3FC] font-medium truncate">Accountant System</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden text-blue-100/80 hover:text-white p-1.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-white/10"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3.5 py-2 space-y-1.5 overflow-y-auto" aria-label="Main Navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-4 py-3 rounded-xl text-[13.5px] font-medium transition-all whitespace-nowrap ${
                    isActive
                      ? 'app-nav-active text-white font-semibold'
                      : 'text-[#C8DCF7] hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className={`w-[18px] h-[18px] shrink-0 ${isActive ? 'text-white' : 'text-[#8EC5FF]'}`} />
                    <span className="truncate">{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="px-3.5 pb-5 pt-3 border-t border-white/10 space-y-2">
          <div className="px-3 py-1.5">
            <p className="text-xs font-semibold text-white truncate">{user?.full_name}</p>
            <p className="text-[11px] text-[#93B8E8] truncate">
              {user?.role === 'admin' ? 'Administrator' : 'Accountant'}
            </p>
          </div>
          <div className="lg:hidden">
            <PWAInstallButton />
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] font-medium text-[#C8DCF7] hover:text-white hover:bg-white/10 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-[18px] h-[18px] text-[#8EC5FF] shrink-0" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-[252px] print:pl-0">
        {/* Fixed Mobile Navy Top Brand Bar */}
        <header className="no-print lg:hidden fixed top-0 inset-x-0 z-30 app-sidebar-gradient text-white px-3.5 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] shadow-md">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-0.5 rounded-xl app-icon-blue shrink-0">
                <CompanyLogo src={company?.logo_url} className="w-8 h-8 bg-white rounded-[10px] border-0" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold tracking-tight text-white truncate">
                  {company?.company_name || 'A-MIISAAN CONSTRUCTION CO.'}
                </p>
                <p className="text-[11px] text-[#7DD3FC] font-medium truncate">Accountant System</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="min-h-[42px] min-w-[42px] shrink-0 flex items-center justify-center rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 text-white transition-colors"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Desktop Crisp White Sticky Header */}
        <header className="no-print hidden lg:flex sticky top-0 z-20 h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200/80 px-8 items-center justify-between gap-4">
          <h1 className="text-[18px] font-bold tracking-tight text-[#071E3D] truncate">{pageTitle}</h1>

          <div className="flex items-center gap-3 shrink-0 whitespace-nowrap">
            <PWAInstallButton compact />
            <span className="text-xs font-medium text-slate-500">
              {roleLabel}
            </span>
            <div
              className="w-9 h-9 rounded-full app-icon-blue text-white text-sm font-bold flex items-center justify-center shrink-0"
              title={user?.full_name || 'User'}
            >
              {userInitial}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-1.5 text-xs font-semibold text-[#0F1E36] bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              Logout
            </button>
          </div>
        </header>

        <main className="flex-1 px-3 pt-[calc(4.75rem+env(safe-area-inset-top))] pb-24 sm:px-6 sm:pt-[calc(5.25rem+env(safe-area-inset-top))] sm:pb-24 lg:px-8 lg:py-7 print:p-0 max-w-[1440px] w-full mx-auto">
          {/* Mobile Page Title & Metadata Header */}
          <div className="no-print lg:hidden mb-4">
            <h1 className="text-[21px] leading-tight font-bold tracking-tight text-[#071E3D] truncate">{pageTitle}</h1>
            <p className="mt-1 text-xs text-slate-500 flex items-center gap-2 whitespace-nowrap">
              <span>
                Currency: <strong className="font-semibold text-[#071E3D]">{currencyLabel}</strong>
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span>
                Role: <strong className="font-semibold text-[#071E3D]">{roleLabel}</strong>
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
          className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-sm border-t border-slate-200/80 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_rgba(4,40,86,0.06)]"
        >
          <div
            className="grid items-center h-16"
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
                      isActive ? 'text-[#0F8FF4]' : 'text-slate-500 hover:text-[#071E3D]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-[#0F8FF4]' : 'text-slate-500'}`} />
                      <span
                        className={`text-[11px] leading-tight whitespace-nowrap ${
                          isActive ? 'font-semibold text-[#0B4A99]' : 'font-medium text-slate-500'
                        }`}
                      >
                        {item.label}
                      </span>
                      {isActive && (
                        <span className="mt-0.5 h-1 w-8 rounded-full app-nav-active" aria-hidden="true" />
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
