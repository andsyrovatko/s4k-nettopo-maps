import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, mapApiErrorToFieldErrors, scrollModalToError } from '../../utils/formValidation';
import { X, Lock, Eye, EyeOff } from 'lucide-react';

interface PasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PasswordModal: React.FC<PasswordModalProps> = ({ isOpen, onClose }) => {
  const { language, token, user } = useAuth();
  const t = getTranslation(language);

  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const [successMsg, setSuccessMsg] = useState('');

  const modalBodyRef = useRef<HTMLDivElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const currentPasswordInputRef = useRef<HTMLInputElement>(null);
  const newPasswordInputRef = useRef<HTMLInputElement>(null);
  const confirmPasswordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCurrentPassword('');
    setPassword('');
    setConfirmPassword('');
    setShowCurrentPassword(false);
    setShowPassword(false);
    setShowConfirmPassword(false);
    setError('');
    setFieldErrors({});
    setSuccessMsg('');
  }, [isOpen]);

  if (!isOpen) return null;

  if (user?.passwordChangeForbidden && user.role !== 'SUPER_ADMIN') {
    return (
      <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/30 dark:bg-slate-950/70 backdrop-blur-xs p-2 sm:p-4 select-text">
        <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl p-5 sm:p-6 text-center space-y-4 text-slate-800 dark:text-slate-100">
          <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-500 dark:text-rose-400 mx-auto flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{t.changePassword}</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">{t.passwordChangeForbiddenMessage}</p>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg text-sm font-medium cursor-pointer"
          >
            {t.understood || 'Зрозуміло'}
          </button>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessMsg('');

    if (!currentPassword) {
      setFieldErrors({ currentPassword: true });
      setError(t.apiErrors?.ERR_CURRENT_PASSWORD_REQUIRED || 'Current password is required for verification');
      scrollModalToError(modalBodyRef, errorBannerRef, currentPasswordInputRef);
      return;
    }

    if (!password || password.trim().length < 4) {
      setFieldErrors({ password: true });
      setError(t.passwordMinLength || 'Пароль повинен бути не менше 4 символів');
      scrollModalToError(modalBodyRef, errorBannerRef, newPasswordInputRef);
      return;
    }

    if (password !== confirmPassword) {
      setFieldErrors({ password: true, confirmPassword: true });
      setError(t.passwordsDoNotMatch || 'Паролі не збігаються');
      scrollModalToError(modalBodyRef, errorBannerRef, confirmPasswordInputRef);
      return;
    }

    setSaving(true);
    setError('');
    setFieldErrors({});

    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          currentPassword,
          newPassword: password,
          password
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const mapped = mapApiErrorToFieldErrors(data);
        setFieldErrors(mapped);
        setError(translateApiError(data, t));
        const targetRef = mapped.currentPassword
          ? currentPasswordInputRef
          : mapped.password
          ? newPasswordInputRef
          : undefined;
        scrollModalToError(modalBodyRef, errorBannerRef, targetRef);
        return;
      }

      setSuccessMsg(t.passwordChangedSuccess || 'Password changed successfully!');
      setTimeout(() => {
        onClose();
        setCurrentPassword('');
        setPassword('');
        setConfirmPassword('');
        setFieldErrors({});
        setSuccessMsg('');
      }, 700);
    } catch (err: any) {
      setError(translateApiError(err, t));
      scrollModalToError(modalBodyRef, errorBannerRef);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/30 dark:bg-slate-950/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto select-text">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 max-h-[92dvh] flex flex-col my-auto shrink-0">
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2 font-semibold text-indigo-600 dark:text-indigo-400 min-w-0">
            <Lock className="w-5 h-5 shrink-0" />
            <span className="truncate">{t.changePassword}</span>
          </div>
          <button type="button" onClick={onClose} className="shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div ref={modalBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-6 space-y-4 custom-scrollbar">
            {error && (
              <div ref={errorBannerRef} className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs rounded-lg">
                {error}
              </div>
            )}
            {successMsg && (
              <div className="p-3 bg-indigo-500/10 border border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-xs rounded-lg">
                {successMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.currentPassword || 'Current Password'} <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  ref={currentPasswordInputRef}
                  type={showCurrentPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, currentPassword: false }));
                  }}
                  placeholder={t.currentPasswordPlaceholder || 'Enter current password'}
                  className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 pr-10 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.currentPassword ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword((prev) => !prev)}
                  title={t.togglePasswordVisibility || 'Show / hide password'}
                  aria-label={t.togglePasswordVisibility || 'Show / hide password'}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.newPassword} <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  ref={newPasswordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, password: false }));
                  }}
                  placeholder={t.newPasswordPlaceholder || 'At least 4 characters'}
                  className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 pr-10 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.password ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  title={t.togglePasswordVisibility || 'Show / hide password'}
                  aria-label={t.togglePasswordVisibility || 'Show / hide password'}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.confirmPassword || 'Підтвердіть пароль'} <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  ref={confirmPasswordInputRef}
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, confirmPassword: false }));
                  }}
                  placeholder={t.confirmPasswordPlaceholder || 'Repeat new password'}
                  className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 pr-10 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.confirmPassword ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  title={t.togglePasswordVisibility || 'Show / hide password'}
                  aria-label={t.togglePasswordVisibility || 'Show / hide password'}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="shrink-0 flex items-center justify-end gap-3 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-50 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving || !!successMsg}
              className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg shadow-lg shadow-indigo-500/25 transition-all cursor-pointer"
            >
              {saving ? t.saving : t.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
