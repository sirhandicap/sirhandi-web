'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ClipboardPaste,
  KeyRound,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import type { MatchRow } from '@/lib/supabase';
import type {
  SoccerEvalResult,
  SoccerFormulaInput,
} from '@/lib/soccerTypes';
import { formatKickoffVN, formatSigned } from '@/lib/format';
import { BrandLogo } from './BrandLogo';
import { buildSoccerLeagueOptions, normalizeSoccerLeague } from '@/lib/soccerLeagues';

interface FormState {
  h_gs: string;
  h_xg: string;
  h_xga: string;
  h_cs: string;
  h_fts: string;
  a_gs: string;
  a_xg: string;
  a_xga: string;
  a_cs: string;
  a_fts: string;
  ah_line: string;
  filter_note: string;
}

const EMPTY_FORM: FormState = {
  h_gs: '',
  h_xg: '',
  h_xga: '',
  h_cs: '',
  h_fts: '',
  a_gs: '',
  a_xg: '',
  a_xga: '',
  a_cs: '',
  a_fts: '',
  ah_line: '',
  filter_note: 'Home Last 5 vs Away Last 5',
};

function toFormState(inp?: Partial<SoccerFormulaInput> | null): FormState {
  if (!inp) return { ...EMPTY_FORM };
  const s = (v: number | null | undefined) =>
    v !== undefined && v !== null && !Number.isNaN(Number(v)) ? String(v) : '';
  return {
    h_gs: s(inp.h_gs),
    h_xg: s(inp.h_xg),
    h_xga: s(inp.h_xga),
    h_cs: s(inp.h_cs),
    h_fts: s(inp.h_fts),
    a_gs: s(inp.a_gs),
    a_xg: s(inp.a_xg),
    a_xga: s(inp.a_xga),
    a_cs: s(inp.a_cs),
    a_fts: s(inp.a_fts),
    ah_line: s(inp.ah_line ?? undefined),
    filter_note: inp.filter_note || 'Home Last 5 vs Away Last 5',
  };
}

export function AdminSoccerPanel({ initialIsAdmin = false }: { initialIsAdmin?: boolean }) {
  const [secret, setSecret] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [form, setForm] = useState<FormState>({ ...EMPTY_FORM });
  const [pasteBox, setPasteBox] = useState('');
  const [includePast, setIncludePast] = useState(false);
  const [liveEval, setLiveEval] = useState<SoccerEvalResult | null>(null);
  const [origin, setOrigin] = useState('https://sirhandi-web.vercel.app');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setOrigin(window.location.origin);
    if (initialIsAdmin) {
      void fetchMatches('');
    } else {
      const saved = window.sessionStorage.getItem('sh_admin_secret') || '';
      if (saved) {
        setSecret(saved);
        void fetchMatches(saved);
      }
    }
    // Hỗ trợ nhận dữ liệu bắn từ Bookmarklet qua URL ?prefill=...
    const params = new URLSearchParams(window.location.search);
    const prefillRaw = params.get('prefill');
    if (prefillRaw) {
      try {
        const parsed = JSON.parse(prefillRaw) as Partial<SoccerFormulaInput> & { raw?: string };
        if (parsed.raw) {
          setPasteBox(parsed.raw);
          void parseRawOnServer(parsed.raw);
        } else {
          setForm((prev) => ({ ...prev, ...toFormState(parsed) }));
          setStatusMsg({
            type: 'ok',
            text: 'Đã nhận sẵn 10 thông số. Hãy chọn đúng trận bên trái rồi bấm Lưu.',
          });
        }
      } catch {
        // ignore invalid prefill
      }
    }
  }, []);

  const fetchMatches = async (sec: string, showPast = includePast) => {
    setLoading(true);
    setStatusMsg(null);
    try {
      const headers: Record<string, string> = {};
      if (sec.trim()) headers['x-sync-secret'] = sec.trim();
      const url = showPast ? '/api/admin/soccer?include_past=1' : '/api/admin/soccer';
      const res = await fetch(url, { headers });
      const json = (await res.json()) as { ok: boolean; matches?: MatchRow[]; error?: string };
      if (!res.ok || !json.ok) {
        setUnlocked(false);
        setStatusMsg({ type: 'err', text: json.error || 'Không xác thực được mã quản trị.' });
        return;
      }
      if (sec.trim()) window.sessionStorage.setItem('sh_admin_secret', sec.trim());
      setUnlocked(true);
      const list = json.matches || [];
      setMatches(list);
      if (list.length > 0 && !selectedKey) {
        const first = list[0];
        setSelectedKey(first.match_key);
        const savedInputs = first.vip_data?.soccer_eval_internal?.inputs;
        if (savedInputs) setForm(toFormState(savedInputs));
      }
    } catch (err) {
      setStatusMsg({ type: 'err', text: `Lỗi kết nối: ${String(err)}` });
    } finally {
      setLoading(false);
    }
  };

  const leagueOptions = useMemo(
    () => buildSoccerLeagueOptions(matches.map((m) => m.league)),
    [matches]
  );

  const filteredMatches = useMemo(
    () =>
      leagueFilter === 'ALL'
        ? matches
        : matches.filter((m) => normalizeSoccerLeague(m.league) === leagueFilter),
    [matches, leagueFilter]
  );

  const selectedMatch = useMemo(
    () => matches.find((m) => m.match_key === selectedKey) || null,
    [matches, selectedKey]
  );

  const handleSelectMatch = (m: MatchRow) => {
    setSelectedKey(m.match_key);
    setStatusMsg(null);
    const savedInputs = m.vip_data?.soccer_eval_internal?.inputs;
    if (savedInputs) {
      setForm(toFormState(savedInputs));
    } else {
      setForm({ ...EMPTY_FORM });
    }
  };

  const parseRawOnServer = async (rawText: string) => {
    if (!rawText.trim()) return;
    try {
      const res = await fetch('/api/admin/soccer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(secret.trim() ? { 'x-sync-secret': secret.trim() } : {}),
        },
        body: JSON.stringify({ action: 'parse', raw_text: rawText }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        extracted?: Partial<SoccerFormulaInput>;
      };
      if (!res.ok || !json.ok || !json.extracted) return;
      const extracted = json.extracted;
      const foundCount = Object.keys(extracted).length;
      if (foundCount > 0) {
        setForm((prev) => {
          const next = { ...prev };
          (Object.keys(extracted) as Array<keyof SoccerFormulaInput>).forEach((k) => {
            const val = extracted[k];
            if (val !== undefined && val !== null && k in next) {
              (next as Record<string, string>)[k] = String(val);
            }
          });
          return next;
        });
        setStatusMsg({
          type: 'ok',
          text: `Đã tự trích xuất ${foundCount}/10 chỉ số trên máy chủ.`,
        });
      }
    } catch {
      // ignore transient parse errors
    }
  };

  const handleParsePaste = (rawText: string) => {
    setPasteBox(rawText);
    void parseRawOnServer(rawText);
  };

  const canCompute = useMemo(() => {
    const req: Array<keyof FormState> = [
      'h_gs', 'h_xg', 'h_xga', 'h_cs', 'h_fts',
      'a_gs', 'a_xg', 'a_xga', 'a_cs', 'a_fts',
    ];
    return req.every((k) => form[k].trim() !== '' && !Number.isNaN(Number(form[k])));
  }, [form]);

  useEffect(() => {
    if (!canCompute || !unlocked) {
      setLiveEval(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/admin/soccer', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(secret.trim() ? { 'x-sync-secret': secret.trim() } : {}),
          },
          body: JSON.stringify({
            action: 'preview',
            home_team: selectedMatch?.home_team || 'Đội nhà',
            away_team: selectedMatch?.away_team || 'Đội khách',
            inputs: {
              h_gs: Number(form.h_gs),
              h_xg: Number(form.h_xg),
              h_xga: Number(form.h_xga),
              h_cs: Number(form.h_cs),
              h_fts: Number(form.h_fts),
              a_gs: Number(form.a_gs),
              a_xg: Number(form.a_xg),
              a_xga: Number(form.a_xga),
              a_cs: Number(form.a_cs),
              a_fts: Number(form.a_fts),
              ah_line: form.ah_line.trim() !== '' ? Number(form.ah_line) : null,
              filter_note: form.filter_note,
            },
          }),
        });
        const json = (await res.json()) as {
          ok: boolean;
          public_eval?: SoccerEvalResult['public_eval'];
          internal_eval?: SoccerEvalResult['internal_eval'];
        };
        if (res.ok && json.ok && json.public_eval && json.internal_eval) {
          setLiveEval({
            public_eval: json.public_eval,
            internal_eval: json.internal_eval,
          });
        }
      } catch {
        // ignore preview network error
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [canCompute, unlocked, form, selectedMatch, secret]);

  const handleSave = async () => {
    if (!selectedMatch || !canCompute) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/soccer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(secret.trim() ? { 'x-sync-secret': secret.trim() } : {}),
        },
        body: JSON.stringify({
          match_key: selectedMatch.match_key,
          inputs: {
            h_gs: Number(form.h_gs),
            h_xg: Number(form.h_xg),
            h_xga: Number(form.h_xga),
            h_cs: Number(form.h_cs),
            h_fts: Number(form.h_fts),
            a_gs: Number(form.a_gs),
            a_xg: Number(form.a_xg),
            a_xga: Number(form.a_xga),
            a_cs: Number(form.a_cs),
            a_fts: Number(form.a_fts),
            ah_line: form.ah_line.trim() !== '' ? Number(form.ah_line) : null,
            filter_note: form.filter_note,
          },
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        signal_tier?: string;
        public_eval?: MatchRow['vip_data'] extends infer V ? V extends { soccer_eval?: infer E } ? E : never : never;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setStatusMsg({ type: 'err', text: json.error || 'Lưu thất bại.' });
        return;
      }
      setStatusMsg({
        type: 'ok',
        text: `Đã lưu & đăng lên trang chủ cho trận ${selectedMatch.home_team} vs ${selectedMatch.away_team}!`,
      });
      await fetchMatches(secret);
    } catch (err) {
      setStatusMsg({ type: 'err', text: `Lỗi lưu: ${String(err)}` });
    } finally {
      setSaving(false);
    }
  };

  // Bookmarklet 1-click cho Chrome/Edge trên máy tính
  const bookmarkletHref = `javascript:(function(){var t=(document.body.innerText||'').slice(0,25000);var w=window.open('${origin}/admin/soccer?prefill='+encodeURIComponent(JSON.stringify({raw:t})),'_blank');if(!w)alert('Hãy cho phép mở popup rồi bấm lại.');})();`;

  return (
    <div className="mx-auto max-w-6xl px-3.5 pb-16 pt-5 sm:px-6">
      {/* Header */}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-panel/95 px-4 py-3.5">
        <div className="flex items-center gap-3">
          <BrandLogo size={44} />
          <div>
            <h1 className="text-lg font-extrabold text-goldSoft sm:text-xl">
              Bảng duyệt trận Bóng đá (Admin)
            </h1>
            <p className="text-xs text-slate-400 sm:text-sm">
              Tính tự động công thức Over 2.5 &amp; Asian Handicap · Ẩn nhãn nội bộ khi đăng lên trang khách
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/admin"
            className="inline-flex items-center gap-1.5 rounded-xl border border-gold/45 bg-gold/15 px-3 py-2 text-sm font-semibold text-goldSoft hover:bg-gold/25"
          >
            Trung tâm Admin
          </a>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-panelSoft px-3.5 py-2 text-sm font-semibold text-silver hover:border-gold/50 hover:text-goldSoft"
          >
            <ArrowLeft className="h-4 w-4" />
            Về trang chủ
          </a>
        </div>
      </header>

      {/* Auth Gate */}
      {!unlocked ? (
        <div className="mx-auto max-w-md rounded-2xl border border-gold/30 bg-panel/95 p-6">
          <div className="mb-3 flex items-center gap-2 text-base font-bold text-goldSoft">
            <KeyRound className="h-5 w-5" />
            Nhập mã quản trị (SYNC_SECRET)
          </div>
          <p className="mb-4 text-sm text-slate-400">
            Dùng đúng mã <code className="rounded bg-obsidian px-1.5 py-0.5 text-silver">SYNC_SECRET</code> bạn đã cài trên Vercel và Apps Script.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void fetchMatches(secret);
            }}
            className="space-y-3"
          >
            <input
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="Nhập SYNC_SECRET..."
              className="w-full rounded-xl border border-slate-700 bg-obsidian px-3.5 py-2.5 text-sm text-white focus:border-gold/60 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !secret.trim()}
              className="w-full rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-goldSoft disabled:opacity-50"
            >
              {loading ? 'Đang kiểm tra...' : 'Mở bảng duyệt trận'}
            </button>
          </form>
          {statusMsg && (
            <p className="mt-3 text-sm text-rose-300">{statusMsg.text}</p>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Bookmarklet helper bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-panel/80 px-4 py-3 text-sm">
            <div className="flex items-center gap-2 text-slate-300">
              <Bookmark className="h-4 w-4 text-goldSoft shrink-0" />
              <span>
                <strong>Mẹo nhanh trên PC:</strong> Kéo nút bên phải thả lên thanh dấu trang Chrome. Khi mở trang bảng chỉ số L5, bấm 1 cú để tự bắn 10 số sang đây.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={bookmarkletHref}
                onClick={(e) => e.preventDefault()}
                draggable
                className="cursor-grab rounded-xl border border-gold/50 bg-gold/15 px-3 py-1.5 text-xs font-bold text-goldSoft hover:bg-gold/25"
                title="Kéo thả nút này lên thanh dấu trang trình duyệt"
              >
                ⚡ Lấy số L5 nhanh
              </a>
              <button
                type="button"
                onClick={() => void fetchMatches(secret)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-panelSoft px-3 py-1.5 text-xs font-semibold text-silver hover:border-gold/40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Làm mới
              </button>
            </div>
          </div>

          {statusMsg && (
            <div
              className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                statusMsg.type === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left: Soccer Match List */}
            <div className="space-y-2.5 lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-silver">
                  Trận sắp đá ({filteredMatches.length})
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={leagueFilter}
                    onChange={(e) => setLeagueFilter(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-obsidian px-2.5 py-1 text-xs font-semibold text-slate-200 focus:border-gold focus:outline-none"
                  >
                    <option value="ALL">Tất cả giải ({matches.length})</option>
                    {leagueOptions.map((lg) => (
                      <option key={lg.key} value={lg.key}>
                        {lg.label} ({lg.count})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !includePast;
                      setIncludePast(next);
                      void fetchMatches(secret, next);
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      includePast
                        ? 'border-gold/55 bg-gold/15 text-goldSoft'
                        : 'border-slate-700 bg-panelSoft text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {includePast ? 'Đang hiện cả trận đã đá (48h)' : 'Hiện trận đã đá'}
                  </button>
                </div>
              </div>
              <div className="max-h-[760px] space-y-2 overflow-y-auto pr-1">
                {filteredMatches.map((m) => {
                  const isSel = m.match_key === selectedKey;
                  const ev = m.vip_data?.soccer_eval;
                  return (
                    <button
                      key={m.match_key}
                      type="button"
                      onClick={() => handleSelectMatch(m)}
                      className={`w-full rounded-xl border p-3.5 text-left transition ${
                        isSel
                          ? 'border-gold/60 bg-gold/10'
                          : 'border-slate-800 bg-panel/85 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                        <span className="truncate">{m.league || 'Bóng đá'}</span>
                        <span className="shrink-0">{formatKickoffVN(m.kickoff_at)}</span>
                      </div>
                      <div className="mt-1 text-base font-bold text-white">
                        {m.home_team} vs {m.away_team}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                        {ev ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-200">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Đã chấm: {ev.o25_verdict} · {ev.ah_verdict}
                          </span>
                        ) : (
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-400">
                            Chưa chấm thông số
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: Calculator & Approval Form */}
            <div className="space-y-4 lg:col-span-7">
              {selectedMatch ? (
                <div className="space-y-4 rounded-2xl border border-slate-800 bg-panel/95 p-4 sm:p-5">
                  <div className="border-b border-slate-800 pb-3">
                    <div className="text-xs text-slate-400">
                      {selectedMatch.league} · {formatKickoffVN(selectedMatch.kickoff_at)} +07
                    </div>
                    <h2 className="mt-1 text-xl font-bold text-white">
                      {selectedMatch.home_team} vs {selectedMatch.away_team}
                    </h2>
                  </div>

                  {/* Quick Paste Box */}
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-goldSoft">
                      <ClipboardPaste className="h-4 w-4" />
                      Dán nhanh bảng chỉ số L5 (tự điền 10 ô bên dưới trên máy chủ)
                    </label>
                    <textarea
                      rows={3}
                      value={pasteBox}
                      onChange={(e) => handleParsePaste(e.target.value)}
                      placeholder="Bôi đen bảng chỉ số L5 (Avg. goals scored -> Failed to score), bấm Ctrl+C rồi dán vào đây..."
                      className="w-full rounded-xl border border-slate-700 bg-obsidian p-3 text-xs text-slate-200 placeholder:text-slate-500 focus:border-gold/60 focus:outline-none"
                    />
                  </div>

                  {/* 10 Numeric Inputs */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2 rounded-xl border border-slate-800 bg-obsidian/70 p-3.5">
                      <div className="text-sm font-bold text-goldSoft">
                        Đội nhà: {selectedMatch.home_team}
                      </div>
                      <NumField label="GS (Bàn thắng TB)" value={form.h_gs} onChange={(v) => setForm({ ...form, h_gs: v })} />
                      <NumField label="xG" value={form.h_xg} onChange={(v) => setForm({ ...form, h_xg: v })} />
                      <NumField label="xGA" value={form.h_xga} onChange={(v) => setForm({ ...form, h_xga: v })} />
                      <NumField label="CS% (0–100)" value={form.h_cs} onChange={(v) => setForm({ ...form, h_cs: v })} />
                      <NumField label="FTS% (0–100)" value={form.h_fts} onChange={(v) => setForm({ ...form, h_fts: v })} />
                    </div>

                    <div className="space-y-2 rounded-xl border border-slate-800 bg-obsidian/70 p-3.5">
                      <div className="text-sm font-bold text-silver">
                        Đội khách: {selectedMatch.away_team}
                      </div>
                      <NumField label="GS (Bàn thắng TB)" value={form.a_gs} onChange={(v) => setForm({ ...form, a_gs: v })} />
                      <NumField label="xG" value={form.a_xg} onChange={(v) => setForm({ ...form, a_xg: v })} />
                      <NumField label="xGA" value={form.a_xga} onChange={(v) => setForm({ ...form, a_xga: v })} />
                      <NumField label="CS% (0–100)" value={form.a_cs} onChange={(v) => setForm({ ...form, a_cs: v })} />
                      <NumField label="FTS% (0–100)" value={form.a_fts} onChange={(v) => setForm({ ...form, a_fts: v })} />
                    </div>
                  </div>

                  {/* AH Line input */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <NumField
                      label="Kèo chấp Đội nhà (vd: -0.5, +0.25, trống nếu bỏ qua)"
                      value={form.ah_line}
                      onChange={(v) => setForm({ ...form, ah_line: v })}
                    />
                    <div className="space-y-1">
                      <label className="block text-xs text-slate-400">Ghi chú bộ lọc</label>
                      <input
                        type="text"
                        value={form.filter_note}
                        onChange={(e) => setForm({ ...form, filter_note: e.target.value })}
                        className="w-full rounded-lg border border-slate-700 bg-obsidian px-3 py-2 text-sm text-white focus:border-gold/50 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Live Preview (Full Admin View + Internal Flags) */}
                  {liveEval && (
                    <div className="space-y-3 rounded-xl border border-gold/40 bg-obsidian/90 p-4 text-sm">
                      <div className="flex items-center gap-1.5 font-bold text-goldSoft">
                        <Sparkles className="h-4 w-4" />
                        Kết quả tính tức thì (Xem trước trước khi duyệt)
                      </div>

                      <div className="space-y-1 text-slate-200">
                        <div>
                          • <strong>1. Over 2.5:</strong>{' '}
                          <strong className="text-emerald-300">{liveEval.public_eval.o25_verdict}</strong>{' '}
                          ({liveEval.public_eval.o25_label})
                        </div>
                        {liveEval.public_eval.pillars && (
                          <div className="text-xs text-slate-300">
                            4 trụ: xG <strong>{liveEval.public_eval.tong_xg}</strong> ({liveEval.public_eval.pillars.xg}) ·
                            xGA <strong>{liveEval.public_eval.tong_xga}</strong> ({liveEval.public_eval.pillars.xga}) ·
                            CS <strong>{liveEval.public_eval.tong_cs}%</strong> ({liveEval.public_eval.pillars.cs}) ·
                            FTS <strong>{liveEval.public_eval.tong_fts}%</strong> ({liveEval.public_eval.pillars.fts})
                          </div>
                        )}
                        <div>
                          • <strong>2. Asian Handicap:</strong> Delta {formatSigned(liveEval.public_eval.ah_delta)} → Kèo hợp lý{' '}
                          <strong>{liveEval.public_eval.fair_ah}</strong>
                          {liveEval.public_eval.ah_edge !== null && liveEval.public_eval.ah_edge !== undefined
                            ? ` · Edge ${formatSigned(liveEval.public_eval.ah_edge)} → ${liveEval.public_eval.ah_verdict}`
                            : ''}
                        </div>
                      </div>

                      {/* Internal Admin-only flags (NEVER shown to customers) */}
                      <div className="rounded-lg border border-slate-700 bg-panelSoft/60 p-3 text-xs text-slate-300 space-y-1">
                        <div className="font-bold text-amber-300">
                          Tham khảo nội bộ (Chỉ Admin thấy — Đã ẩn hoàn toàn ở đầu khách hàng):
                        </div>
                        <div>
                          • Ngòi nổ: <strong>{liveEval.internal_eval.ngoi_no}</strong> ({liveEval.internal_eval.ngoi_no_src}) ·
                          Monster Carry: <strong>{liveEval.internal_eval.monster_carry ? 'YES' : 'NO'}</strong>
                          {liveEval.internal_eval.high_variance ? ' · Variance cao' : ''}
                        </div>
                        <div>
                          • Chuyển hóa: {selectedMatch.home_team} {formatSigned(liveEval.internal_eval.h_conversion)} ({liveEval.internal_eval.h_conv_flag}) ·{' '}
                          {selectedMatch.away_team} {formatSigned(liveEval.internal_eval.a_conversion)} ({liveEval.internal_eval.a_conv_flag})
                        </div>
                        {liveEval.internal_eval.ah_risk_flags.length > 0 && (
                          <div className="text-rose-300">
                            • Cờ rủi ro AH: {liveEval.internal_eval.ah_risk_flags.join(' | ')}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!canCompute || saving}
                    onClick={() => void handleSave()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gold px-4 py-3 text-sm font-bold text-slate-950 transition hover:bg-goldSoft disabled:opacity-40"
                  >
                    <Save className="h-4 w-4" />
                    {saving ? 'Đang lưu lên Supabase...' : 'Lưu & Đăng kết quả lên Website'}
                  </button>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-700 bg-panel/70 p-10 text-center text-sm text-slate-400">
                  Chọn 1 trận bóng đá bên trái để nhập thông số.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function NumField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <label className="block text-xs text-slate-400">{label}</label>
      <input
        type="number"
        step="any"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-slate-700 bg-panel px-3 py-1.5 text-sm text-white focus:border-gold/50 focus:outline-none"
      />
    </div>
  );
}
