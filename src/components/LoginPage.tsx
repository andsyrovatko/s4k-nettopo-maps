import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { getTranslation } from '../i18n';
import { VERSION } from '../version';
import { WhatsNewModal } from './modals/WhatsNewModal';
import { Lock, User, ShieldCheck, Eye, EyeOff, ShieldAlert } from 'lucide-react';

export const LoginPage: React.FC = () => {
  const { login, language, branding, demoMode, githubUrl } = useAuth();
  const t = getTranslation(language);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isWhatsNewModalOpen, setIsWhatsNewModalOpen] = useState(false);

  const performLogin = async (loginUsername: string, loginPassword: string) => {
    setLoading(true);
    setError('');

    try {
      const res = await login(loginUsername, loginPassword);
      if (!res.success) {
        const baseError = res.error || t.invalidCredentials;
        if (res.remainingAttempts !== undefined) {
          const maxAtt = res.maxAttempts ?? (res.attemptsUsed !== undefined ? res.attemptsUsed + res.remainingAttempts : undefined);
          if (maxAtt !== undefined && t.attemptsRemainingText) {
            const remText = t.attemptsRemainingText
              .replace('{remaining}', String(res.remainingAttempts))
              .replace('{max}', String(maxAtt));
            setError(`${baseError}. ${remText}`);
          } else {
            setError(`${baseError} (${res.remainingAttempts})`);
          }
        } else if (res.blocked && res.remainingMinutes !== undefined && t.lockoutRemainingText) {
          const minText = t.lockoutRemainingText.replace('{minutes}', String(res.remainingMinutes));
          setError(`${baseError}. ${minText}`);
        } else {
          setError(baseError);
        }
      }
    } catch {
      setError(t.serverConnectionError);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;

    // Check for client-side SQL injection characters/patterns
    if (/(--|\/\*|\*\/|;|'|"|`|\bOR\b|\bAND\b|\bUNION\b|\bSELECT\b|\bDROP\b|\bINSERT\b)/i.test(username) ||
        /(--|\/\*|\*\/|;|'|"|`|\bUNION\b|\bSELECT\b|\bDROP\b|\bINSERT\b)/i.test(password)) {
      setError(t.sqlInjectionDetected);
      return;
    }

    await performLogin(username.trim(), password);
  };

  const handleDemoAccountLogin = async (demoUser: string, demoPass: string) => {
    setUsername(demoUser);
    setPassword(demoPass);
    await performLogin(demoUser, demoPass);
  };

  return (
    <div className="min-h-screen w-full bg-[#0f172a] text-slate-100 flex flex-col relative overflow-hidden">
      {demoMode && (
        <div
          role="status"
          className="w-full shrink-0 bg-amber-500/15 border-b border-amber-500/30 text-amber-200 px-3 py-1.5 text-[11px] font-medium flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center relative z-20"
        >
          <div className="flex items-center justify-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>{t.demoModeBanner || 'Live Demo Mode — Sandbox environment. Changes are saved locally for this session only.'}</span>
          </div>
          {githubUrl && (
            <a
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="sm:absolute sm:right-3 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-100 hover:underline whitespace-nowrap"
            >
              <span>View on GitHub ↗</span>
            </a>
          )}
        </div>
      )}
      <div className="flex-1 flex flex-col items-center justify-center p-4 relative">
      {/* Subtle background glow */}
      <div className="absolute w-[500px] h-[500px] bg-indigo-500/10 rounded-full blur-3xl pointer-events-none -top-20 -left-20" />
      <div className="absolute w-[400px] h-[400px] bg-cyan-500/10 rounded-full blur-3xl pointer-events-none -bottom-20 -right-20" />

      <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-2xl shadow-2xl p-8 relative z-10 backdrop-blur-md">
        <div className="text-center space-y-2 mb-8">
          <div className="w-14 h-14 rounded-2xl bg-indigo-600 flex items-center justify-center font-extrabold text-2xl text-white mx-auto shadow-xl shadow-indigo-500/25">
            {branding.appShortName}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">{branding.appName}</h1>
          <p className="text-xs text-slate-400 font-medium">
            {branding.appSubtitle}
          </p>
          <div className="pt-0.5 text-center">
            <button
              type="button"
              onClick={() => setIsWhatsNewModalOpen(true)}
              title={language === 'UA' ? 'Що нового' : language === 'RU' ? 'Что нового' : "What's New"}
              className="text-xs text-slate-400 hover:text-indigo-300 font-mono px-2 py-0.5 rounded hover:bg-indigo-500/10 border border-transparent hover:border-indigo-500/30 transition-colors cursor-pointer"
            >
              {VERSION}
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 bg-rose-500/20 border border-rose-500/50 text-rose-200 text-xs rounded-xl text-center font-semibold flex items-center justify-center gap-2 animate-in fade-in duration-150">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">{t.username}</label>
            <div className="relative">
              <User className="w-4 h-4 absolute left-3 top-3 text-slate-500" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/[\u0400-\u04FF]/g, ''))}
                placeholder="username"
                className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl pl-9 pr-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors font-mono"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">{t.password}</label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3 top-3 text-slate-500" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value.replace(/[\u0400-\u04FF]/g, ''))}
                placeholder="••••••••"
                className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl pl-9 pr-10 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors font-mono"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                title={t.togglePasswordVisibility}
                aria-label={t.togglePasswordVisibility}
                className="absolute right-3 top-3 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-sm font-semibold shadow-lg shadow-indigo-500/25 transition-all pt-3 pb-3 cursor-pointer flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                <span>{t.signingIn || 'Вхід...'}</span>
              </>
            ) : (
              <span>{t.signIn}</span>
            )}
          </button>
        </form>

        {demoMode && (
          <div className="mt-5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleDemoAccountLogin('superadmin', 'superadmin')}
                className="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-xs font-semibold shadow-lg shadow-emerald-500/20 transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span className="truncate">{t.loginAsSuperAdmin || 'Login as SuperAdmin'}</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleDemoAccountLogin('operator', 'operator')}
                className="w-full py-2.5 px-3 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white rounded-xl text-xs font-semibold shadow-lg shadow-cyan-500/20 transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <User className="w-4 h-4 shrink-0" />
                <span className="truncate">{t.loginAsOperator || 'Login as Operator (Viewer)'}</span>
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-1.5 text-xs">
              <div className="text-amber-300 font-semibold">{t.demoCredentialsHint || 'Demo credentials:'}</div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-amber-200/90">
                <span className="text-[11px] text-slate-300">SuperAdmin:</span>
                <div className="flex items-center gap-1">
                  <code className="px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-amber-100 font-mono">superadmin</code>
                  <span className="text-slate-500">/</span>
                  <code className="px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-amber-100 font-mono">superadmin</code>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-amber-200/90">
                <span className="text-[11px] text-slate-300">Operator (Viewer):</span>
                <div className="flex items-center gap-1">
                  <code className="px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-amber-100 font-mono">operator</code>
                  <span className="text-slate-500">/</span>
                  <code className="px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-amber-100 font-mono">operator</code>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      </div>

      <WhatsNewModal
        isOpen={isWhatsNewModalOpen}
        onClose={() => setIsWhatsNewModalOpen(false)}
        language={language}
      />
    </div>
  );
};
