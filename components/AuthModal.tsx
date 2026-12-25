'use client';

import { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { tr, type Lang } from '@/lib/i18n';

interface Props {
  open: boolean;
  onClose: () => void;
  lang: Lang;
}

export function AuthModal({ open, onClose, lang }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Thao tác thất bại.');
        return;
      }
      // Tải lại trang để máy chủ đọc cookie mới và mở khóa dữ liệu đúng phân quyền
      window.location.reload();
    } catch (err) {
      setError(`Lỗi kết nối: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md rounded-2xl border border-gold/40 bg-panel p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label={tr(lang, 'authClose')}
          className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:bg-panelSoft hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 flex items-center gap-2 text-lg font-bold text-goldSoft">
          <Lock className="h-5 w-5" />
          {mode === 'login' ? tr(lang, 'authModalLoginTitle') : tr(lang, 'authModalRegTitle')}
        </div>

        {/* Mode Switch */}
        <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-obsidian p-1 text-sm">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-lg py-2 font-semibold transition ${
              mode === 'login'
                ? 'bg-gold/20 text-goldSoft'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {tr(lang, 'authTabLogin')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`rounded-lg py-2 font-semibold transition ${
              mode === 'register'
                ? 'bg-gold/20 text-goldSoft'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {tr(lang, 'authTabRegister')}
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-silver">
              {tr(lang, 'authEmailLabel')}
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full rounded-xl border border-slate-700 bg-obsidian px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-gold/60 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-silver">
              {tr(lang, 'authPasswordLabel')}
            </label>
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={tr(lang, 'authPasswordHint')}
              className="w-full rounded-xl border border-slate-700 bg-obsidian px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-gold/60 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-gold py-3 text-sm font-bold text-slate-950 transition hover:bg-goldSoft disabled:opacity-50"
          >
            {loading
              ? tr(lang, 'authProcessing')
              : mode === 'login'
              ? tr(lang, 'authSubmitLogin')
              : tr(lang, 'authSubmitRegister')}
          </button>
        </form>

        <div className="mt-5 border-t border-slate-800 pt-4 text-center space-y-2">
          <p className="text-xs text-slate-400">
            {lang === 'en'
              ? 'Need VIP activation or support? Message Admin directly:'
              : lang === 'zh'
              ? '需要开通 VIP 权限或咨询？请直接联系管理员：'
              : 'Cần kích hoạt tài khoản VIP hoặc hỗ trợ? Nhắn trực tiếp quản trị viên:'}
          </p>
          <a
            href="https://t.me/sir_nba?direct"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/15 px-4 py-2 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25 hover:text-white"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
              <path d="M21.944 2.112a1.25 1.25 0 0 0-1.318-.18L2.27 9.618a1.25 1.25 0 0 0 .06 2.33l4.64 1.547 1.79 5.51a1.25 1.25 0 0 0 2.044.52l2.63-2.5 4.49 3.31a1.25 1.25 0 0 0 1.97-.74l3.01-16.17a1.25 1.25 0 0 0-.96-1.313ZM8.95 13.09l9.28-6.41-7.43 7.77-.31 3.04-1.54-4.4Z" />
            </svg>
            {lang === 'en' ? 'Contact Admin on Telegram (@sir_nba)' : lang === 'zh' ? 'Telegram 联系管理员 (@sir_nba)' : 'Liên hệ Admin qua Telegram (@sir_nba)'}
          </a>
        </div>
      </div>
    </div>
  );
}
