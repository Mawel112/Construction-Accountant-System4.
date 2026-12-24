import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { extractApiError } from '../services/api.ts';
import { CompanyLogo } from '../components/CompanyLogo.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';

export function LoginPage() {
  const { login, company } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(identifier, password);
      navigate('/');
    } catch (err) {
      setError(extractApiError(err, 'Unable to sign in. Please verify your credentials.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen app-login-bg flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[420px]">
        <div className="bg-white rounded-[28px] shadow-[0_24px_60px_rgba(2,18,45,0.42)] px-7 py-9 sm:px-9 sm:py-10">
          <div className="flex flex-col items-center text-center">
            <div className="p-1.5 rounded-2xl app-icon-blue">
              <CompanyLogo
                src={company?.logo_url}
                className="w-14 h-14 bg-white rounded-[14px] border-0 shadow-inner"
              />
            </div>
            <h1 className="mt-4 text-xl sm:text-[22px] font-bold tracking-tight text-[#071E3D]">
              {company?.company_name || 'A-MIISAAN CONSTRUCTION CO.'}
            </h1>
            <p className="mt-1 text-xs sm:text-[13px] text-slate-500">
              Accountant Management &amp; Project Finance System
            </p>
          </div>

          <div className="mt-7">
            {error && (
              <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs sm:text-sm text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="identifier" className="sr-only">
                  Email or Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="identifier"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Email or Username"
                    className="w-full h-11 pl-10 pr-4 text-sm bg-[#F5F8FC] border border-slate-200 rounded-xl text-[#0F1E36] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4] transition-colors"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="sr-only">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-amber-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full h-11 pl-10 pr-11 text-sm bg-[#F5F8FC] border border-slate-200 rounded-xl text-[#0F1E36] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4] transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 px-4 text-sm font-semibold text-white app-btn-gradient rounded-xl transition-all disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Signing in...' : 'Sign in'}
              </button>
            </form>
          </div>
        </div>

        <div className="mt-5 flex justify-center">
          <PWAInstallButton />
        </div>
      </div>
    </div>
  );
}
