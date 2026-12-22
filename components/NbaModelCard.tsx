'use client';

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { downloadNbaModelCard } from '@/lib/exportModelCard';

export interface PublicModelCardData {
  sport: string;
  slate_date: string;
  kickoff_at?: string | null;
  home_code: string;
  away_code: string;
  home_full: string;
  away_full: string;
  proj_home: number;
  proj_away: number;
  model_total: number;
  margin_home: number;
  market_spread_home?: number | null;
  market_total?: number | null;
  spread_lean_side?: 'HOME' | 'AWAY' | null;
  spread_lean_team?: string | null;
  spread_edge_pts?: number | null;
  spread_cover_prob?: number | null;
  total_lean_side?: 'OVER' | 'UNDER' | null;
  total_edge_pts?: number | null;
  total_prob?: number | null;
  b2b_teams?: string[];
  key_players?: { home?: string[]; away?: string[] };
  absences?: { home?: string[]; away?: string[] };
  tactical_notes?: {
    matchup_line?: string;
    pace_line?: string;
    counter_risk?: string;
  };
  selling_point?: string;
  disclaimer?: string;
}

interface NbaModelCardProps {
  /** Pass cardData directly if already fetched, OR pass matchKey / home+away to auto-fetch */
  cardData?: PublicModelCardData | null;
  matchKey?: string;
  homeTeam?: string;
  awayTeam?: string;
  /** Chỉ Admin mới thấy nút tải ảnh PNG; mặc định false (tắt hẳn cho VIP / khách) */
  isAdmin?: boolean;
}

function formatVnKickoff(iso?: string | null, fallbackDate?: string): string {
  if (iso) {
    try {
      const dt = new Date(iso);
      if (!Number.isNaN(dt.getTime())) {
        const wd = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', timeZone: 'Asia/Ho_Chi_Minh' }).format(dt);
        const dayMonth = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }).format(dt);
        const hm = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' }).format(dt);
        const capWd = wd.charAt(0).toUpperCase() + wd.slice(1);
        return `${capWd} ${dayMonth} · ${hm} giờ VN`;
      }
    } catch {
      // fallback below
    }
  }
  return fallbackDate ? `NBA · ${fallbackDate}` : 'NBA';
}

function formatMarginSentence(home: string, away: string, marginHome: number): string {
  const m = Number(marginHome.toFixed(1));
  if (Math.abs(m) < 0.05) return 'Hai đội cân bằng điểm số';
  return m > 0 ? `${home} nhỉnh hơn ${m.toFixed(1)} điểm` : `${away} nhỉnh hơn ${Math.abs(m).toFixed(1)} điểm`;
}

function formatMarketSpread(home: string, away: string, spd?: number | null): string {
  if (spd === null || spd === undefined) return 'Đang cập nhật kèo thị trường';
  const s = Number(spd.toFixed(1));
  if (Math.abs(s) < 0.05) return 'Thị trường: Đồng banh (0)';
  return s < 0 ? `Kèo thị trường: ${home} -${Math.abs(s)}` : `Kèo thị trường: ${away} -${Math.abs(s)}`;
}

export function NbaModelCard({ cardData: propData, matchKey, homeTeam, awayTeam, isAdmin = false }: NbaModelCardProps) {
  const [data, setData] = useState<PublicModelCardData | null>(propData || null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (propData) {
      setData(propData);
      return;
    }
    if (!matchKey && !(homeTeam && awayTeam)) return;
    let active = true;
    const qs = new URLSearchParams();
    if (matchKey) qs.set('match_key', matchKey);
    else {
      qs.set('home', homeTeam || '');
      qs.set('away', awayTeam || '');
    }
    fetch(`/api/model-cards?${qs.toString()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!active) return;
        const first = Array.isArray(res?.cards) ? res.cards[0] : null;
        if (first?.card_data) setData(first.card_data as PublicModelCardData);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [propData, matchKey, homeTeam, awayTeam]);

  if (!data) return null;

  const marginSent = formatMarginSentence(data.home_full, data.away_full, data.margin_home);
  const b2b = data.b2b_teams || [];
  const tact = data.tactical_notes || {};
  const hasTact = Boolean(tact.matchup_line || tact.pace_line || tact.counter_risk);

  return (
    <div
      onContextMenu={isAdmin ? undefined : (e) => e.preventDefault()}
      onCopy={isAdmin ? undefined : (e) => e.preventDefault()}
      className={`rounded-2xl bg-slate-900/95 border border-amber-500/35 p-4 space-y-4 text-slate-100 ${
        isAdmin ? '' : 'select-none print:hidden'
      }`}
    >
      {/* Header */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
              Mô hình dự báo
            </span>
            <span className="text-xs text-slate-400">
              · {formatVnKickoff(data.kickoff_at, data.slate_date)}
            </span>
          </div>
          {isAdmin && (
            <button
              type="button"
              disabled={downloading}
              onClick={async () => {
                setDownloading(true);
                try {
                  await downloadNbaModelCard(data);
                } finally {
                  setDownloading(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading ? 'Đang tạo ảnh...' : 'Tải ảnh Mô hình (PNG)'}
            </button>
          )}
        </div>
        <h3 className="text-lg sm:text-xl font-bold text-white">
          {data.home_full} vs {data.away_full}
        </h3>
        <p className="text-xs sm:text-sm font-medium text-amber-200/90">
          {data.selling_point || 'Mô phỏng diễn biến trận đấu 10.000 lần để tìm ra kịch bản khả dĩ nhất.'}
        </p>
        {b2b.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {b2b.map((tm) => (
              <span
                key={tm}
                className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-orange-950/80 text-orange-300 border border-orange-700/60"
              >
                {tm}: Thi đấu 2 ngày liên tiếp
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Hero Score Projection (Chủ nhà LEFT vs Khách RIGHT, NO win %) */}
      <div className="rounded-xl bg-slate-950/90 border border-slate-800 p-3.5 space-y-3">
        <div className="grid grid-cols-3 items-center gap-2 text-center">
          <div>
            <div className="text-[11px] uppercase text-slate-400 font-semibold leading-tight">
              {data.home_full} (Chủ nhà)
            </div>
            <div className="text-3xl sm:text-4xl font-extrabold text-white mt-1">
              {data.proj_home.toFixed(1)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-400 font-bold">Tổng dự kiến</div>
            <div className="text-2xl sm:text-3xl font-extrabold text-amber-300 mt-1">
              {data.model_total.toFixed(1)}
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase text-slate-400 font-semibold leading-tight">
              {data.away_full} (Khách)
            </div>
            <div className="text-3xl sm:text-4xl font-extrabold text-slate-200 mt-1">
              {data.proj_away.toFixed(1)}
            </div>
          </div>
        </div>
        <div className="rounded-lg bg-emerald-950/50 border border-emerald-600/40 py-2 px-3 text-center text-xs sm:text-sm font-bold text-emerald-300">
          Chênh lệch dự kiến: {marginSent}
        </div>
      </div>

      {/* Model vs Market (ONLY Kèo chấp & Tài / Xỉu) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Kèo chấp */}
        <div className="rounded-xl bg-emerald-950/25 border border-emerald-600/40 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold uppercase text-slate-400">Kèo chấp</span>
            {data.spread_lean_team && data.spread_cover_prob !== null && data.spread_cover_prob !== undefined && (
              <span className="font-bold text-emerald-300">
                {data.spread_lean_team} cover chấp {data.spread_cover_prob.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="text-xs text-slate-300">
            {formatMarketSpread(data.home_full, data.away_full, data.market_spread_home)}
          </div>
          <div className="text-base font-bold text-emerald-400">
            {data.spread_lean_team && data.spread_edge_pts !== null && data.spread_edge_pts !== undefined
              ? `${data.spread_lean_team} có lợi thế (+${data.spread_edge_pts.toFixed(1)} điểm)`
              : marginSent}
          </div>
        </div>

        {/* Tài / Xỉu */}
        <div className="rounded-xl bg-blue-950/25 border border-blue-500/40 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold uppercase text-slate-400">Tài / Xỉu</span>
            {data.total_lean_side && data.total_prob !== null && data.total_prob !== undefined && (
              <span className="font-bold text-sky-300">
                {data.total_lean_side === 'OVER' ? 'Over' : 'Under'} {data.total_prob.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="text-xs text-slate-300">
            {data.market_total !== null && data.market_total !== undefined
              ? `Kèo thị trường: ${data.market_total} điểm`
              : 'Đang cập nhật kèo Tài / Xỉu'}
          </div>
          <div className="text-base font-bold text-sky-400">
            {data.total_lean_side && data.total_edge_pts !== null && data.total_edge_pts !== undefined
              ? `${data.total_lean_side === 'OVER' ? 'Over' : 'Under'} có lợi thế (+${data.total_edge_pts.toFixed(1)} điểm)`
              : `Tổng dự kiến ${data.model_total.toFixed(1)} điểm`}
          </div>
        </div>
      </div>

      {/* Tactical & Matchup Analysis */}
      {hasTact && (
        <div className="rounded-xl bg-slate-950/90 border border-amber-500/30 p-3.5 space-y-2.5 text-xs sm:text-sm leading-relaxed">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
            Góc nhìn đối kháng & chiến thuật
          </div>
          {tact.matchup_line && (
            <p className="text-slate-200">
              <strong className="text-emerald-400">Đối kháng & Thể hình: </strong>
              {tact.matchup_line}
            </p>
          )}
          {tact.pace_line && (
            <p className="text-slate-200 border-t border-slate-800/80 pt-2">
              <strong className="text-sky-300">Chiến thuật & Nhịp độ: </strong>
              {tact.pace_line}
            </p>
          )}
          {tact.counter_risk && (
            <p className="text-slate-200 border-t border-slate-800/80 pt-2">
              <strong className="text-orange-400">Rủi ro ngược: </strong>
              {tact.counter_risk}
            </p>
          )}
        </div>
      )}

      {/* Key Players & Absences (NAMES ONLY) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        {[
          { label: `${data.home_full} (Chủ nhà)`, kp: data.key_players?.home || [], ab: data.absences?.home || [] },
          { label: `${data.away_full} (Khách)`, kp: data.key_players?.away || [], ab: data.absences?.away || [] },
        ].map((side) => (
          <div key={side.label} className="rounded-xl bg-slate-950/85 border border-slate-800 p-3 space-y-1.5">
            <div className="font-bold text-slate-100 border-b border-slate-800 pb-1.5">{side.label}</div>
            <div>
              <span className="font-semibold text-emerald-400">Trụ cột dự kiến: </span>
              <span className="text-slate-200">{side.kp.length ? side.kp.join(', ') : 'Đang cập nhật'}</span>
            </div>
            <div>
              <span className="font-semibold text-rose-400">Vắng mặt đã tính: </span>
              <span className="text-slate-300">{side.ab.length ? side.ab.join(', ') : 'Không có vắng mặt đáng kể'}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Neutral Disclaimer */}
      <p className="text-[11px] sm:text-xs text-slate-400 bg-slate-950/60 border border-slate-800/80 rounded-lg px-3 py-2">
        {data.disclaimer || 'Lưu ý: Nếu đội hình ra sân / vắng mặt thay đổi, điểm số của mô hình có thể bị ảnh hưởng. Hãy kiểm tra lại trước trận đấu.'}
      </p>
    </div>
  );
}
