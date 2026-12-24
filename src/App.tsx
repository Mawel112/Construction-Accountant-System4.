import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ToastProvider } from './context/ToastContext.tsx';
import { Layout } from './components/Layout.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { ProjectsPage } from './pages/ProjectsPage.tsx';
import { ProjectDetailPage } from './pages/ProjectDetailPage.tsx';
import { ExpensesPage } from './pages/ExpensesPage.tsx';
import { QuotationsPage } from './pages/QuotationsPage.tsx';
import { QuotationDocumentPage } from './pages/QuotationDocumentPage.tsx';
import { PurchasesPage } from './pages/PurchasesPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import type { UserPermissions } from './types/index.ts';
import { TOKEN_STORAGE_KEY } from './services/api.ts';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected application error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F3F6FA] p-4">
          <div className="w-full max-w-md app-card p-7 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl app-icon-rose text-white flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-[#071E3D]">Unable to load page</h2>
            <p className="text-sm text-slate-600">{this.state.message}</p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-sm font-semibold text-white app-btn-gradient rounded-xl cursor-pointer"
              >
                Reload
              </button>
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem(TOKEN_STORAGE_KEY);
                  window.location.href = '/login';
                }}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
              >
                Return to Login
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ProtectedRoute({
  permission,
  children,
}: {
  permission?: keyof Omit<UserPermissions, 'allowedProjectIds'>;
  children: React.ReactNode;
}) {
  const { user, loading, hasPermission } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F6FA] text-sm font-medium text-slate-500">
        Loading workspace...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (permission && !hasPermission(permission)) {
    return (
      <Layout>
        <div className="app-card p-8 max-w-lg mx-auto mt-10 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl app-icon-rose text-white flex items-center justify-center mb-4">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-[#071E3D]">Access Restricted</h2>
          <p className="mt-2 text-sm text-slate-600">
            Your account does not have permission to access this module. Contact your Administrator if you require access.
          </p>
          <Link
            to="/"
            className="mt-5 inline-block px-5 py-2.5 text-sm font-semibold text-white app-btn-gradient rounded-xl"
          >
            Return to Dashboard
          </Link>
        </div>
      </Layout>
    );
  }

  return <Layout>{children}</Layout>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AppErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <ToastProvider>
            <Routes>
            <Route
              path="/login"
              element={
                <PublicOnlyRoute>
                  <LoginPage />
                </PublicOnlyRoute>
              }
            />
            <Route
              path="/"
              element={
                <ProtectedRoute permission="dashboard">
                  <DashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/projects"
              element={
                <ProtectedRoute permission="projects">
                  <ProjectsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/projects/:id"
              element={
                <ProtectedRoute permission="projects">
                  <ProjectDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/expenses"
              element={
                <ProtectedRoute permission="expenses">
                  <ExpensesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/quotations"
              element={
                <ProtectedRoute permission="quotations">
                  <QuotationsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/quotations/:projectId"
              element={
                <ProtectedRoute permission="quotations">
                  <QuotationDocumentPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchases"
              element={
                <ProtectedRoute permission="purchases">
                  <PurchasesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports"
              element={
                <ProtectedRoute permission="reports">
                  <ReportsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute permission="settings">
                  <SettingsPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <OfflineIndicator />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </AppErrorBoundary>
  );
}
