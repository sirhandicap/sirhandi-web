'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Calculator,
  Cpu,
  Crown,
  Eye,
  EyeOff,
  History,
  KeyRound,
  RefreshCw,
  Search,
  Shield,
  Users,
} from 'lucide-react';
import type { Sport } from '@/lib/supabase';
import type { SessionUser } from '@/lib/auth';
import { formatKickoffVN, formatUpdatedVN } from '@/lib/format';
import { formatTeamFull } from '@/lib/teams';
import { BrandLogo } from './BrandLogo';

interface AdminMatchItem {
  match_key: string;
  sport: Sport;
  league: string | null;
  home_team: string;
  away_team: string;
  kickoff_at: string | null;
  status: string;
  signal_tier: string;
  is_public: boolean;
  vip_data?: {
    model_spread?: number | string | null;
    model_total?: number | string | null;
    nfl_t90?: {
      model_total?: number | null;
      total_lean?: string | null;
      total_note?: string | null;
      spread_note?: string | null;
      weather?: string | null;
      qb_matchup?: string | null;
      updated_at?: string | null;
    } | null;
  } | null;
}

interface AdminUserItem {
  id: string;
  email: string | null;
  role: 'ADMIN' | 'USER';
  vip_expires_at: string | null;
  created_at: string;
}

interface Props {
  initialUser: SessionUser | null;
}

type AdminTab = 'VISIBILITY' | 'USERS' | 'NFL_T90';
type SportScope = 'ALL' | Sport;

export function AdminHub({ initialUser }: Props) {
  const [authorized, setAuthorized] = useState(Boolean(initialUser?.isAdmin));
  const [secret, setSecret] = useState('');
  const [tab, setTab] = useState<AdminTab>('VISIBILITY');

  const [matches, setMatches] = useState<AdminMatchItem[]>([]);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [sport, setSport] = useState<SportScope>('ALL');
  const [onlyPublic, setOnlyPublic] = useState(false);
  const [query, setQuery] = useState('');
  const [userQuery, setUserQuery] = useState('');
  const [customDays, setCustomDays] = useState<Record<string, string>>({});
  const [nflJsonText, setNflJsonText] = useState('');
  const [nflSaving, setNflSaving] = useState(false);

  const authHeaders = (sec?: string): Record<string, string> => {
    const s = (sec ?? secret).trim();
    return s ? { 'x-sync-secret': s } : {};
  };

  const loadAll = async (sec?: string) => {
    setLoading(true);
    setNotice(null);
    try {
      const headers = authHeaders(sec);
      const [mRes, uRes] = await Promise.all([
        fetch('/api/admin/matches', { headers }),
        fetch('/api/admin/users', { headers }),
      ]);
      const mJson = (await mRes.json()) as {
        ok: boolean;
        matches?: AdminMatchItem[];
        error?: string;
      };
      const uJson = (await uRes.json()) as {
        ok: boolean;
        users?: AdminUserItem[];
        error?: string;
      };

      if (!mRes.ok || !mJson.ok) {
        setAuthorized(false);
        setNotice({ type: 'err', text: mJson.error || 'Chưa xác thực quyền Admin.' });
        return;
      }

      if (sec && sec.trim()) {
        window.sessionStorage.setItem('sh_admin_secret', sec.trim());
      }
      setAuthorized(true);
      setMatches(mJson.matches || []);
      if (uRes.ok && uJson.ok) setUsers(uJson.users || []);
    } catch (err) {
      setNotice({ type: 'err', text: `Lỗi tải dữ liệu: ${String(err)}` });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialUser?.isAdmin) {
      void loadAll();
      return;
    }
    const saved = window.sessionStorage.getItem('sh_admin_secret') || '';
    if (saved) {
      setSecret(saved);
      void loadAll(saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePublic = async (m: AdminMatchItem) => {
    const nextVal = !m.is_public;
    setBusyKey(m.match_key);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/matches', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        body: JSON.stringify({ match_key: m.match_key, is_public: nextVal }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: 'err', text: json.error || 'Không cập nhật được trạng thái trận.' });
        return;
      }
      setMatches((prev) =>
        prev.map((x) => (x.match_key === m.match_key ? { ...x, is_public: nextVal } : x))
      );
      setNotice({
        type: 'ok',
        text: nextVal
          ? `Đã MỞ CÔNG KHAI (Free) trận ${m.home_team} vs ${m.away_team}.`
          : `Đã chuyển về CHỈ VIP trận ${m.home_team} vs ${m.away_team}.`,
      });
    } catch (err) {
      setNotice({ type: 'err', text: `Lỗi kết nối: ${String(err)}` });
    } finally {
      setBusyKey(null);
    }
  };

  const updateUser = async (
    userId: string,
    action: 'grant_vip' | 'revoke_vip' | 'set_role',
    extra?: { days?: number; role?: 'USER' | 'ADMIN' }
  ) => {
    setBusyKey(userId);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        body: JSON.stringify({ user_id: userId, action, ...extra }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: 'err', text: json.error || 'Không cập nhật được tài khoản.' });
        return;
      }
      setNotice({ type: 'ok', text: 'Đã cập nhật quyền người dùng thành công.' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: `Lỗi kết nối: ${String(err)}` });
    } finally {
      setBusyKey(null);
    }
  };

  const nflMatches = useMemo(() => matches.filter((m) => m.sport === 'NFL'), [matches]);

  const saveNflT90Json = async () => {
    const raw = nflJsonText.trim();
    if (!raw) {
      setNotice({ type: 'err', text: 'Hãy dán đoạn JSON từ Gemini phân tích NFL vào ô bên dưới.' });
      return;
    }
    const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const cleaned = fenceMatch ? fenceMatch[1].trim() : raw;
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      setNotice({ type: 'err', text: `JSON chưa đúng định dạng: ${String(e)}` });
      return;
    }
    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { games?: unknown[] }).games)
      ? (parsed as { games: unknown[] }).games
      : parsed && typeof parsed === 'object'
      ? [parsed]
      : [];

    if (items.length === 0) {
      setNotice({ type: 'err', text: 'Không tìm thấy dữ liệu trận NFL nào trong JSON.' });
      return;
    }

    setNflSaving(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          action: 'update_nfl_t90',
          items,
          ...(secret.trim() ? { secret: secret.trim() } : {}),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        updated?: string[];
        not_found?: string[];
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setNotice({ type: 'err', text: json.error || 'Lưu dữ liệu NFL T-90 thất bại.' });
        return;
      }
      const okList = json.updated || [];
      const missList = json.not_found || [];
      setNotice({
        type: okList.length > 0 ? 'ok' : 'err',
        text:
          okList.length > 0
            ? `Đã cập nhật T-90 lên web cho ${okList.length} trận: ${okList.join(', ')}` +
              (missList.length ? ` (không tìm thấy: ${missList.join(', ')})` : '')
            : `Không khớp trận nào trên DB: ${missList.join(', ')}`,
      });
      if (okList.length > 0) {
        await loadAll();
      }
    } catch (err) {
      setNotice({ type: 'err', text: `Lỗi kết nối: ${String(err)}` });
    } finally {
      setNflSaving(false);
    }
  };

  const publicCount = useMemo(
    () => matches.filter((m) => m.is_public).length,
    [matches]
  );

  const filteredMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return matches.filter((m) => {
      if (sport !== 'ALL' && m.sport !== sport) return false;
      if (onlyPublic && !m.is_public) return false;
      if (q) {
        const homeFull = formatTeamFull(m.sport, m.home_team);
        const awayFull = formatTeamFull(m.sport, m.away_team);
        const hay = `${m.home_team} ${m.away_team} ${homeFull} ${awayFull} ${m.league || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [matches, sport, onlyPublic, query]);

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => (u.email || u.id).toLowerCase().includes(q));
  }, [users, userQuery]);

  const formatRemainingVip = (iso: string | null) => {
    if (!iso) return '';
    const diffMs = Date.parse(iso) - Date.now();
    if (Number.isNaN(diffMs) || diffMs <= 0) return 'Đã hết hạn';
    const hrs = Math.floor(diffMs / 3600000);
    const days = Math.floor(hrs / 24);
    const remH = hrs % 24;
    return days > 0 ? `còn ${days} ngày ${remH} giờ` : `còn ${Math.max(1, remH)} giờ`;
  };

  return (
    <div className="mx-auto max-w-6xl px-3.5 pb-16 pt-5 sm:px-6">
      {/* Header */}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/35 bg-panel/95 px-4 py-3.5">
        <div className="flex items-center gap-3">
          <BrandLogo size={44} />
          <div>
            <h1 className="text-lg font-extrabold text-goldSoft sm:text-xl">
              Trung tâm Quản trị · Sir Handicap
            </h1>
            <p className="text-xs text-slate-400 sm:text-sm">
              {initialUser?.isAdmin
                ? `Đang đăng nhập Admin: ${initialUser.email}`
                : 'Chọn trận mở công khai (Public/Free) & quản lý phân quyền VIP'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/admin/history"
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/25 sm:text-sm"
          >
            <History className="h-4 w-4" />
            Nhật ký kèo
          </a>
          <a
            href="/admin/sim"
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/50 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/25 sm:text-sm"
          >
            <Cpu className="h-4 w-4" />
            Chạy Sim NBA
          </a>
          <a
            href="/admin/soccer-audit"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 sm:text-sm"
          >
            <Activity className="h-4 w-4" />
            Pha 1 Bóng đá
          </a>
          <a
            href="/admin/soccer-replay"
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/45 bg-indigo-500/15 px-3 py-2 text-xs font-bold text-indigo-200 hover:bg-indigo-500/25 sm:text-sm"
          >
            <History className="h-4 w-4" />
            Replay Bóng đá
          </a>
          <a
            href="/admin/soccer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-gold/45 bg-gold/15 px-3 py-2 text-xs font-bold text-goldSoft hover:bg-gold/25 sm:text-sm"
          >
            <Calculator className="h-4 w-4" />
            Duyệt Bóng đá (O2.5 / AH)
          </a>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-panelSoft px-3 py-2 text-xs font-semibold text-silver hover:border-gold/50 hover:text-goldSoft sm:text-sm"
          >
            <ArrowLeft className="h-4 w-4" />
            Về trang chủ
          </a>
        </div>
      </header>

      {!authorized ? (
        <div className="mx-auto max-w-md rounded-2xl border border-gold/30 bg-panel/95 p-6">
          <div className="mb-3 flex items-center gap-2 text-base font-bold text-goldSoft">
            <KeyRound className="h-5 w-5" />
            Xác thực quyền Admin
          </div>
          <p className="mb-4 text-sm text-slate-400">
            Hãy đăng nhập bằng tài khoản <code className="text-goldSoft">ADMIN_EMAIL</code> ở trang chủ, hoặc nhập mã <code className="text-silver">SYNC_SECRET</code> bên dưới.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadAll(secret);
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
              {loading ? 'Đang kiểm tra...' : 'Mở bảng quản trị'}
            </button>
          </form>
          {notice && <p className="mt-3 text-sm text-rose-300">{notice.text}</p>}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap rounded-xl border border-slate-800 bg-panel p-1 text-sm">
              <button
                type="button"
                onClick={() => setTab('VISIBILITY')}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 font-bold transition ${
                  tab === 'VISIBILITY'
                    ? 'bg-gold/20 text-goldSoft'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Eye className="h-4 w-4" />
                Mở Public / Khóa VIP ({publicCount}/{matches.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('USERS')}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 font-bold transition ${
                  tab === 'USERS'
                    ? 'bg-gold/20 text-goldSoft'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Users className="h-4 w-4" />
                Người dùng &amp; VIP ({users.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('NFL_T90')}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 font-bold transition ${
                  tab === 'NFL_T90'
                    ? 'bg-gold/20 text-goldSoft'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                🏈 Nhập Tổng NFL T-90 ({nflMatches.length})
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-panelSoft px-3.5 py-2 text-xs font-semibold text-silver hover:border-gold/50 sm:text-sm"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Làm mới
            </button>
          </div>

          {notice && (
            <div
              className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                notice.type === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              }`}
            >
              {notice.text}
            </div>
          )}

          {/* TAB 1: MATCH PUBLIC / VIP VISIBILITY */}
          {tab === 'VISIBILITY' && (
            <div className="space-y-3 rounded-2xl border border-slate-800 bg-panel/90 p-4">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  {([
                    ['ALL', `Tất cả (${matches.length})`],
                    ['SOCCER', `⚽ Bóng đá`],
                    ['NBA', `🏀 NBA`],
                    ['NFL', `🏈 NFL`],
                  ] as [SportScope, string][]).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setSport(k)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                        sport === k
                          ? 'border-gold/60 bg-gold/15 text-goldSoft'
                          : 'border-slate-700 bg-obsidian text-silver'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setOnlyPublic((v) => !v)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                      onlyPublic
                        ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-obsidian text-silver'
                    }`}
                  >
                    Đang mở Public ({publicCount})
                  </button>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Tìm trận để mở Public..."
                    className="w-full rounded-xl border border-slate-700 bg-obsidian py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-gold/50 focus:outline-none"
                  />
                </div>
              </div>

              <div className="divide-y divide-slate-800/80">
                {filteredMatches.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-400">
                    Không có trận nào khớp bộ lọc.
                  </div>
                ) : (
                  filteredMatches.map((m) => {
                    const homeFull = formatTeamFull(m.sport, m.home_team);
                    const awayFull = formatTeamFull(m.sport, m.away_team);
                    const title =
                      m.sport === 'SOCCER'
                        ? `${homeFull} vs ${awayFull}`
                        : `${awayFull} @ ${homeFull}`;
                    const isBusy = busyKey === m.match_key;

                    return (
                      <div
                        key={m.match_key}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span className="rounded bg-slate-800 px-2 py-0.5 font-semibold text-silver">
                              {m.sport}
                            </span>
                            {m.league && m.league !== m.sport && <span>{m.league}</span>}
                            <span>{formatKickoffVN(m.kickoff_at)} +07</span>
                          </div>
                          <div className="mt-1 text-sm font-bold text-white sm:text-base">
                            {title}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void togglePublic(m)}
                          className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:text-sm ${
                            m.is_public
                              ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                              : 'border-slate-700 bg-obsidian text-slate-300 hover:border-gold/50 hover:text-goldSoft'
                          }`}
                        >
                          {m.is_public ? (
                            <>
                              <Eye className="h-4 w-4" />
                              Đang mở Public (Free)
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-4 w-4" />
                              Đang khóa (Chỉ VIP)
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 2: USER ROLE & VIP ACCESS */}
          {tab === 'USERS' && (
            <div className="space-y-3 rounded-2xl border border-slate-800 bg-panel/90 p-4">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="rounded-xl border border-gold/30 bg-gold/10 px-3.5 py-2 text-xs text-goldSoft">
                  <strong>Quy trình cấp Trial 3 ngày:</strong> Khách vào trang chủ bấm <strong>Đăng nhập → Đăng ký</strong> tạo tài khoản → Tên email hiện ngay bên dưới → Bạn bấm nút <strong>+3 ngày (Trial)</strong>. Hết 72 giờ hệ thống tự động khóa lại quyền VIP.
                </div>
                <div className="relative w-full shrink-0 sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder="Tìm email người dùng..."
                    className="w-full rounded-xl border border-slate-700 bg-obsidian py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-gold/50 focus:outline-none"
                  />
                </div>
              </div>

              {filteredUsers.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-400">
                  Chưa có tài khoản nào khớp bộ lọc.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {filteredUsers.map((u) => {
                    const expMs = u.vip_expires_at ? Date.parse(u.vip_expires_at) : NaN;
                    const activeVip =
                      u.role === 'ADMIN' || (!Number.isNaN(expMs) && expMs > Date.now());
                    const isExpired = u.role !== 'ADMIN' && Boolean(u.vip_expires_at) && !activeVip;
                    const isBusy = busyKey === u.id;
                    const customVal = customDays[u.id] ?? '';

                    return (
                      <div
                        key={u.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-white sm:text-base">
                              {u.email || u.id}
                            </span>
                            {u.role === 'ADMIN' ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-gold/50 bg-gold/15 px-2.5 py-0.5 text-xs font-bold text-goldSoft">
                                <Shield className="h-3 w-3" /> ADMIN
                              </span>
                            ) : activeVip ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-300">
                                <Crown className="h-3 w-3" /> VIP · {formatRemainingVip(u.vip_expires_at)} (đến {formatUpdatedVN(u.vip_expires_at)})
                              </span>
                            ) : isExpired ? (
                              <span className="rounded-full border border-rose-500/40 bg-rose-500/10 px-2.5 py-0.5 text-xs font-semibold text-rose-300">
                                Hết hạn VIP ({formatUpdatedVN(u.vip_expires_at)})
                              </span>
                            ) : (
                              <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-slate-300">
                                Free
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            Đăng ký: {formatUpdatedVN(u.created_at)}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void updateUser(u.id, 'grant_vip', { days: 3 })}
                            className="rounded-lg border border-gold/60 bg-gold/20 px-2.5 py-1.5 text-xs font-bold text-goldSoft hover:bg-gold/30"
                          >
                            +3 ngày (Trial)
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void updateUser(u.id, 'grant_vip', { days: 1 })}
                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
                          >
                            +1 ngày
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void updateUser(u.id, 'grant_vip', { days: 7 })}
                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
                          >
                            +7 ngày
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void updateUser(u.id, 'grant_vip', { days: 30 })}
                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
                          >
                            +30 ngày
                          </button>
                          <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-700 bg-obsidian">
                            <input
                              type="number"
                              min={1}
                              max={365}
                              placeholder="Ngày"
                              value={customVal}
                              onChange={(e) =>
                                setCustomDays((prev) => ({ ...prev, [u.id]: e.target.value }))
                              }
                              className="w-14 bg-transparent px-2 py-1 text-xs text-white placeholder:text-slate-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={isBusy || !customVal || Number(customVal) < 1}
                              onClick={() => {
                                const d = Math.max(1, Math.min(365, Math.floor(Number(customVal))));
                                void updateUser(u.id, 'grant_vip', { days: d });
                                setCustomDays((prev) => ({ ...prev, [u.id]: '' }));
                              }}
                              className="border-l border-slate-700 bg-panelSoft px-2 py-1.5 text-xs font-semibold text-silver hover:text-goldSoft disabled:opacity-40"
                            >
                              Cấp
                            </button>
                          </div>
                          {u.vip_expires_at && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void updateUser(u.id, 'revoke_vip')}
                              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
                            >
                              Gỡ VIP
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void updateUser(u.id, 'set_role', {
                                role: u.role === 'ADMIN' ? 'USER' : 'ADMIN',
                              })
                            }
                            className="rounded-lg border border-slate-700 bg-obsidian px-2.5 py-1.5 text-xs font-semibold text-silver hover:border-gold/50 hover:text-goldSoft"
                          >
                            {u.role === 'ADMIN' ? 'Hạ User' : 'Nâng Admin'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: NHẬP JSON PHÂN TÍCH NFL T-90 (TỔNG ĐIỂM & NHẬN ĐỊNH) */}
          {tab === 'NFL_T90' && (
            <div className="space-y-4 rounded-2xl border border-slate-800 bg-panel/90 p-4">
              <div className="rounded-xl border border-gold/30 bg-gold/10 px-3.5 py-2.5 text-xs text-goldSoft leading-relaxed">
                <strong>Cách dùng (3 giây ở mốc T-90):</strong> Copy khối JSON ở cuối bài phân tích NFL từ Gemini (1 trận hoặc nhiều trận cùng lúc) → dán vào ô bên dưới → bấm <strong>Lưu &amp; Cập nhật lên Web</strong>. Dữ liệu sẽ hiện ngay ở khung <em>Mô phỏng trận đấu 10.000 lần · Chênh lệch thực lực</em> và được giữ nguyên khi đồng bộ Hub.
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300">
                  Dán đoạn JSON từ Gemini phân tích NFL:
                </label>
                <textarea
                  rows={9}
                  value={nflJsonText}
                  onChange={(e) => setNflJsonText(e.target.value)}
                  placeholder={'{\n  "match_key": "NFL_W16_HOU_PHI",\n  "away": "HOU",\n  "home": "PHI",\n  "model_total": 33.5,\n  "total_lean": "UNDER",\n  "total_note": "Mưa 100%, Eagles dùng QB dự bị Tanner McKee và Texans vắng 2 OG tuyến giữa khiến nhịp ghi điểm chậm lại.",\n  "spread_note": "Cách biệt sát mốc chủ chốt 7 điểm trong thế trận ít điểm.",\n  "qb_matchup": "C.J. Stroud vs Tanner McKee",\n  "weather": "Mưa 100%, gió 12 mph"\n}'}
                  className="w-full rounded-xl border border-slate-700 bg-obsidian p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-gold/60 focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={nflSaving || !nflJsonText.trim()}
                    onClick={() => void saveNflT90Json()}
                    className="rounded-xl bg-gold px-5 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-goldSoft disabled:opacity-50"
                  >
                    {nflSaving ? 'Đang lưu lên web...' : 'Lưu & Cập nhật lên Web'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNflJsonText('')}
                    className="rounded-xl border border-slate-700 bg-obsidian px-3.5 py-2.5 text-xs font-semibold text-slate-300 hover:border-slate-500"
                  >
                    Xóa ô nhập
                  </button>
                </div>
              </div>

              {/* Danh sách nhanh các trận NFL hiện có trên DB + mã match_key */}
              <div className="border-t border-slate-800 pt-3 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Trận NFL đang có trên hệ thống ({nflMatches.length})
                </div>
                {nflMatches.length === 0 ? (
                  <p className="text-xs text-slate-500">Chưa có trận NFL nào trong 24h gần đây.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {nflMatches.map((m) => {
                      const t90 = m.vip_data?.nfl_t90;
                      const hasTot = t90?.model_total != null || Boolean(t90?.total_lean) || Boolean(t90?.total_note);
                      return (
                        <div
                          key={m.match_key}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-obsidian/70 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-white truncate">
                              {formatTeamFull('NFL', m.away_team)} @ {formatTeamFull('NFL', m.home_team)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400">
                              {m.match_key} · {formatKickoffVN(m.kickoff_at)}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              hasTot
                                ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                : 'border border-slate-700 bg-slate-800 text-slate-400'
                            }`}
                          >
                            {hasTot
                              ? `T-90: ${t90?.model_total ?? t90?.total_lean ?? 'Đã nhập'}`
                              : 'Chờ T-90'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
