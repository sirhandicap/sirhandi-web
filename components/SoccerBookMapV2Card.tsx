'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import type { MatchRow } from '@/lib/supabase';
import { fmtAhLine, type ExactScoreScenario } from '@/lib/soccerVectorEngine';
import { normalizeSoccerLeague } from '@/lib/soccerLeagues';
import {
  computeSoccerVipSynthesis,
  type VipAxisRecommendation,
} from '@/lib/soccerVipConclusion';
import {
  cleanVipReasonForDisplay,
  downloadSoccerBookMapV2Card,
  type SoccerBookMapV2Payload,
} from '@/lib/exportSoccerCardV2';

export type { SoccerBookMapV2Payload };

function fmtUsd(v: number | null | undefined, signed = false): string {
  const n = Number(v) || 0;
  const abs = Math.abs(n);
  const sign = signed ? (n > 0 ? '+' : n < 0 ? '-' : '') : n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (abs >= 10_000) return `${sign}$${Math.round(abs / 1000)}K`;
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return `${sign}$${Math.round(abs)}`;
}

function fmtKoVn(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function cellBg(housePl: number, maxAbs: number): string {
  const ratio = maxAbs > 0 ? Math.min(1, Math.abs(housePl) / maxAbs) : 0;
  if (housePl > 0) {
    if (ratio >= 0.65) return 'bg-emerald-900/75 border-emerald-400/70 text-emerald-100';
    if (ratio >= 0.25) return 'bg-emerald-950/80 border-emerald-500/45 text-emerald-200';
    return 'bg-emerald-950/45 border-emerald-700/40 text-emerald-300';
  }
  if (housePl < 0) {
    if (ratio >= 0.65) return 'bg-rose-900/75 border-rose-400/70 text-rose-100';
    if (ratio >= 0.25) return 'bg-rose-950/80 border-rose-500/45 text-rose-200';
    return 'bg-rose-950/45 border-rose-700/40 text-rose-300';
  }
  return 'bg-slate-900/60 border-slate-700/60 text-slate-300';
}

function bannerStyle(val: number, muted = false): string {
  if (muted) return 'border-slate-700 bg-slate-900/70 text-slate-300';
  if (val > 0) return 'border-emerald-500/50 bg-emerald-950/55 text-emerald-200';
  if (val < 0) return 'border-rose-500/50 bg-rose-950/55 text-rose-200';
  return 'border-slate-700 bg-slate-900/70 text-slate-300';
}

function DualForceBar({
  title,
  leftLabel,
  rightLabel,
  leftPct,
}: {
  title?: string;
  leftLabel: string;
  rightLabel: string;
  leftPct: number;
}) {
  const lp = Math.max(0, Math.min(100, Math.round(leftPct)));
  const rp = 100 - lp;
  return (
    <div className="space-y-1.5">
      {title && <div className="text-xs font-bold text-slate-200">{title}</div>}
      <div className="flex items-center justify-between text-[11px] font-semibold">
        <span className="text-sky-300">
          {leftLabel} {lp}%
        </span>
        <span className="text-amber-300">
          {rp}% {rightLabel}
        </span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800 flex">
        <div className="h-full bg-sky-400 transition-all" style={{ width: `${lp}%` }} />
        <div className="h-full bg-amber-400 transition-all" style={{ width: `${rp}%` }} />
      </div>
    </div>
  );
}

function ExactScoreBox({
  title,
  tone,
  items,
  homeTeam,
  awayTeam,
}: {
  title: string;
  tone: 'emerald' | 'rose';
  items: ExactScoreScenario[];
  homeTeam: string;
  awayTeam: string;
}) {
  const border =
    tone === 'emerald'
      ? 'border-emerald-500/40 bg-emerald-950/20'
      : 'border-rose-500/40 bg-rose-950/20';
  const headCls = tone === 'emerald' ? 'text-emerald-300' : 'text-rose-300';
  const valCls = tone === 'emerald' ? 'text-emerald-300' : 'text-rose-300';
  return (
    <div className={`rounded-xl border p-3.5 space-y-2 ${border}`}>
      <div className={`text-[11px] font-extrabold uppercase tracking-wider ${headCls}`}>
        {title}
      </div>
      {items.length === 0 ? (
        <div className="text-xs text-slate-400">Chưa có kịch bản tỷ số nổi bật.</div>
      ) : (
        <div className="space-y-1.5">
          {items.map((it) => (
            <div
              key={`${it.homeGoals}-${it.awayGoals}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs font-extrabold text-white">
                  {it.label}
                </span>
                <span className="truncate text-slate-200 font-medium">
                  {homeTeam} {it.homeGoals} – {it.awayGoals} {awayTeam}
                </span>
              </div>
              <span className={`shrink-0 font-mono text-xs font-extrabold ${valCls}`}>
                {fmtUsd(it.housePl, true)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LeanTile({
  axisTitle,
  rec,
}: {
  axisTitle: string;
  rec: VipAxisRecommendation;
}) {
  const isLean = rec.level !== 'SKIP';
  const reasonText = cleanVipReasonForDisplay(rec);

  return (
    <div
      className={`rounded-xl border p-4 space-y-2 transition ${
        isLean
          ? 'border-emerald-400/70 bg-emerald-950/35 shadow-lg shadow-emerald-950/30'
          : 'border-slate-800 bg-slate-900/65'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
          {axisTitle}
        </span>
        {isLean && (
          <span className="rounded-full border border-amber-400/60 bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
            Đáng chú ý
          </span>
        )}
      </div>

      {isLean ? (
        <div className="text-lg sm:text-xl font-black tracking-tight text-emerald-200">
          <span className="text-amber-300 font-extrabold">Nghiêng về: </span>
          {rec.pickLabel}
        </div>
      ) : (
        <div className="text-base font-bold text-slate-400">Chưa rõ hướng</div>
      )}

      <p className="text-xs leading-relaxed text-slate-300">{reasonText}</p>
    </div>
  );
}

export function SoccerBookMapV2Card({
  match,
  payload,
  isAdmin,
}: {
  match: MatchRow;
  payload: SoccerBookMapV2Payload;
  isAdmin?: boolean;
}) {
  const [exporting, setExporting] = useState(false);

  const { grid4, ahHome, ouLine } = payload;
  const hb = grid4.headerBoxes;
  const tb = grid4.topBanner;
  const bb = grid4.bottomBanner;
  const fb = payload.flowBars;
  const leagueLabel = normalizeSoccerLeague(payload.league || match.league);
  const sEval = match.vip_data?.soccer_eval || null;
  const bestScores = payload.topBestScores || [];
  const worstScores = payload.topWorstScores || [];
  const hasSide = payload.hasSideCoverage !== false;
  const hasTotal = payload.hasTotalCoverage !== false;

  const synthesis = computeSoccerVipSynthesis({
    homeTeam: payload.homeTeam,
    awayTeam: payload.awayTeam,
    ahHome,
    ouLine,
    totalStakeUsd: payload.totalDisplayStakeUsd,
    grid4,
    flowBars: fb,
    soccerEval: sEval,
  });

  const displayHouseTotText = synthesis.ouIsMeaningful ? hb.houseTotText : 'Cân bằng';

  const handleDownloadPng = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await downloadSoccerBookMapV2Card(match, payload);
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="rounded-2xl border border-gold/35 bg-[#0b1120] p-4 sm:p-5 shadow-2xl space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/90 pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-amber-400">
            <span>SIR HANDICAP · KỊCH BẢN LỜI/LỖ CHỊ CÁI &amp; DÒNG TIỀN</span>
            {isAdmin && (
              <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-200">
                BÓNG ĐÁ V2 (4×4)
              </span>
            )}
          </div>
          <h2 className="mt-1 text-xl sm:text-2xl font-extrabold text-white tracking-tight">
            {payload.homeTeam} vs {payload.awayTeam}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-semibold text-slate-200">{leagueLabel}</span>
            <span>·</span>
            <span>{fmtKoVn(payload.kickoffIso || match.kickoff_at)} giờ VN</span>
            <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-200">
              {payload.homeTeam} {fmtAhLine(ahHome)} · Tổng {ouLine}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => void handleDownloadPng()}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 rounded-xl border border-gold/55 bg-gold/15 px-3.5 py-2.5 text-xs font-bold text-goldSoft transition hover:bg-gold/25 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {exporting ? 'Đang xuất ảnh...' : 'Tải ảnh PNG'}
            </button>
          )}
          <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-1.5 text-right">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
              BÓNG ĐÁ · TRƯỚC TRẬN
            </div>
            <div className="font-mono text-base font-black text-amber-200">
              {fmtUsd(payload.totalDisplayStakeUsd)}
            </div>
          </div>
        </div>
      </div>

      {/* 2 Header Boxes: PHE CHỊ CÁI vs PHE NGƯỜI CHƠI */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-amber-500/40 bg-slate-900/80 p-3.5 space-y-2.5">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
            PHE CHỊ CÁI
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs text-slate-400 w-10 shrink-0">Chấp</span>
              <span className="font-bold text-white truncate">{hb.houseAhText}</span>
            </div>
            {hb.houseAhBadge === 'LOI_THE' && (
              <span className="shrink-0 rounded-md border border-emerald-500/50 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                Lợi thế
              </span>
            )}
            {hb.houseAhBadge === 'CHIU_RUI_RO' && (
              <span className="shrink-0 rounded-md border border-rose-500/50 bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold text-rose-300">
                Chịu rủi ro
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-xs text-slate-400 w-10 shrink-0">Tổng</span>
            <span
              className={`font-bold truncate ${
                displayHouseTotText === 'Cân bằng' ? 'text-slate-400' : 'text-slate-100'
              }`}
            >
              {displayHouseTotText}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-sky-500/35 bg-slate-900/80 p-3.5 space-y-2.5">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-sky-300">
            PHE NGƯỜI CHƠI
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs text-slate-400 w-10 shrink-0">Chấp</span>
              <span
                className={`font-bold truncate ${
                  hb.playerAhText === 'Chưa rõ hướng' ? 'text-slate-400' : 'text-white'
                }`}
              >
                {hb.playerAhText}
              </span>
            </div>
            {hb.playerAhBadge === 'TIEN_DAY_KEO' && (
              <span className="shrink-0 rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                Tiền đẩy kèo
              </span>
            )}
            {hb.playerAhBadge === 'KEO_NGUOC_TIEN' && (
              <span className="shrink-0 rounded-md border border-sky-400/50 bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                Kèo ngược tiền
              </span>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs text-slate-400 w-10 shrink-0">Tổng</span>
              <span
                className={`font-bold truncate ${
                  hb.playerTotText === 'Chưa rõ hướng' ? 'text-slate-400' : 'text-white'
                }`}
              >
                {hb.playerTotText}
              </span>
            </div>
            {hb.playerTotBadge === 'TIEN_DAY_KEO' && (
              <span className="shrink-0 rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                Tiền đẩy kèo
              </span>
            )}
            {hb.playerTotBadge === 'KEO_NGUOC_TIEN' && (
              <span className="shrink-0 rounded-md border border-sky-400/50 bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                Kèo ngược tiền
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 1. Ma trận 4x4 */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-100">
            1. Kịch bản lời / lỗ của Chị cái
          </h3>
          <div className="flex items-center gap-3 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Xanh (+) Chị cái lời
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Đỏ (-) Chị cái lỗ
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/65 p-3 sm:p-4 space-y-3 overflow-x-auto">
          {/* Top Split Banner (O/U) */}
          <div className="grid grid-cols-12 gap-2 min-w-[540px]">
            <div className="col-span-3" />
            <div className="col-span-9 grid grid-cols-2 gap-2">
              {tb.hasData ? (
                <>
                  <div
                    className={`rounded-lg border px-3 py-2 text-center ${bannerStyle(
                      tb.underHousePl,
                      !synthesis.ouIsMeaningful
                    )}`}
                  >
                    <div className="text-[11px] opacity-85">{tb.underLabel}</div>
                    <div className="mt-0.5 font-mono text-sm font-black">
                      {!synthesis.ouIsMeaningful
                        ? `Cân bằng (${fmtUsd(tb.underHousePl, true)})`
                        : `${tb.underHousePl >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}${fmtUsd(
                            tb.underHousePl,
                            true
                          )}`}
                    </div>
                  </div>
                  <div
                    className={`rounded-lg border px-3 py-2 text-center ${bannerStyle(
                      tb.overHousePl,
                      !synthesis.ouIsMeaningful
                    )}`}
                  >
                    <div className="text-[11px] opacity-85">{tb.overLabel}</div>
                    <div className="mt-0.5 font-mono text-sm font-black">
                      {!synthesis.ouIsMeaningful
                        ? `Cân bằng (${fmtUsd(tb.overHousePl, true)})`
                        : `${tb.overHousePl >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}${fmtUsd(
                            tb.overHousePl,
                            true
                          )}`}
                    </div>
                  </div>
                </>
              ) : (
                <div className="col-span-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-center text-xs text-slate-400">
                  Chưa đủ dữ liệu trục Tổng bàn trước trận
                </div>
              )}
            </div>
          </div>

          {/* 4x4 Columns */}
          <div className="grid grid-cols-12 gap-2 items-center min-w-[540px]">
            <div className="col-span-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 pl-1">
              KẾT QUẢ (CHỦ → KHÁCH)
            </div>
            <div className="col-span-9 grid grid-cols-4 gap-2">
              {grid4.cols.map((col) => (
                <div key={col.id} className="text-center text-xs font-extrabold py-1 text-slate-200">
                  {col.label}
                </div>
              ))}
            </div>
          </div>

          {/* 4x4 Rows */}
          <div className="space-y-2 min-w-[540px]">
            {grid4.rows.map((row, rIdx) => (
              <div key={row.id} className="grid grid-cols-12 gap-2 items-stretch">
                <div className="col-span-3 flex flex-col justify-center pr-2 pl-1">
                  <div className="text-xs sm:text-sm font-bold leading-tight text-slate-100">
                    {row.line1}
                  </div>
                  {row.line2 && <div className="text-[10px] text-slate-400 mt-0.5">{row.line2}</div>}
                </div>
                <div className="col-span-9 grid grid-cols-4 gap-2">
                  {(grid4.cells[rIdx] || []).map((cell) => {
                    if (!cell.valid) {
                      return (
                        <div
                          key={`${cell.rowId}-${cell.colId}`}
                          className="h-[64px] rounded-lg border border-slate-800/70 bg-slate-900/35 flex items-center justify-center text-slate-700 font-mono text-xs select-none"
                        >
                          —
                        </div>
                      );
                    }
                    const ring =
                      cell.isDream || cell.isNightmare ? 'ring-1 ring-amber-300/80' : '';
                    return (
                      <div
                        key={`${cell.rowId}-${cell.colId}`}
                        className={`relative h-[64px] rounded-lg border flex flex-col items-center justify-center px-1.5 transition ${cellBg(
                          cell.housePl,
                          grid4.maxAbsHousePl
                        )} ${ring}`}
                      >
                        {cell.isDream && (
                          <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-400 px-2 py-0.5 text-[9px] font-black uppercase text-slate-950 shadow">
                            CHỊ CÁI THÍCH
                          </span>
                        )}
                        {cell.isNightmare && (
                          <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-500 px-2 py-0.5 text-[9px] font-black uppercase text-slate-950 shadow">
                            CHỊ CÁI SỢ
                          </span>
                        )}
                        <span className="font-mono text-sm sm:text-base font-black tracking-tight">
                          {fmtUsd(cell.housePl, true)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Bottom Split Banner (AH) */}
          <div className="grid grid-cols-2 gap-2 pt-1 min-w-[540px]">
            {bb.hasData ? (
              <>
                <div className={`rounded-lg border px-3 py-2 text-center ${bannerStyle(bb.homeHousePl)}`}>
                  <div className="text-[11px] opacity-85">{bb.homeLabel}:</div>
                  <div className="mt-0.5 font-mono text-sm font-black">
                    {bb.homeHousePl >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}
                    {fmtUsd(bb.homeHousePl, true)}
                  </div>
                </div>
                <div className={`rounded-lg border px-3 py-2 text-center ${bannerStyle(bb.awayHousePl)}`}>
                  <div className="text-[11px] opacity-85">{bb.awayLabel}:</div>
                  <div className="mt-0.5 font-mono text-sm font-black">
                    {bb.awayHousePl >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}
                    {fmtUsd(bb.awayHousePl, true)}
                  </div>
                </div>
              </>
            ) : (
              <div className="col-span-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-center text-xs text-slate-400">
                Chưa đủ dữ liệu trục Kèo chấp trước trận
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 1B. 3 Tỷ số phù hợp kịch bản */}
      {(bestScores.length > 0 || worstScores.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <ExactScoreBox
            title="3 Tỷ số Chị cái thích nhất (phù hợp kịch bản)"
            tone="emerald"
            items={bestScores}
            homeTeam={payload.homeTeam}
            awayTeam={payload.awayTeam}
          />
          <ExactScoreBox
            title="3 Tỷ số Chị cái sợ nhất (phù hợp kịch bản)"
            tone="rose"
            items={worstScores}
            homeTeam={payload.homeTeam}
            awayTeam={payload.awayTeam}
          />
        </div>
      )}

      {/* 2. Tổng quan thị trường lệnh */}
      {fb && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-100">
              2. Tổng quan thị trường lệnh
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-400" /> Bên trái (Chủ / Tài)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-400" /> Bên phải (Khách / Xỉu)
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
              THỊ TRƯỜNG CHUNG
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <DualForceBar
                title={`Kèo chấp (${payload.homeTeam} ${fmtAhLine(ahHome)})`}
                leftLabel={payload.homeTeam}
                rightLabel={payload.awayTeam}
                leftPct={hasSide ? fb.sideHomePct : 50}
              />
              <DualForceBar
                title={`Tổng bàn thắng (${ouLine})`}
                leftLabel="Tài"
                rightLabel="Xỉu"
                leftPct={hasTotal ? fb.totalOverPct : 50}
              />
            </div>
          </div>

          <div className="border-t border-slate-800/90 pt-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-extrabold uppercase tracking-wider text-slate-300">
                NHỊP TIỀN LỚN (TRƯỚC TRẬN)
              </span>
              <span className="font-mono text-slate-300">
                Thanh khoản: <strong className="text-amber-300">{fmtUsd(payload.totalDisplayStakeUsd)}</strong>
              </span>
            </div>
            <DualForceBar
              leftLabel={payload.homeTeam}
              rightLabel={payload.awayTeam}
              leftPct={hasSide ? fb.bigMoneyHomePct : 50}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-400">
              <span>{fb.consensusLabelVi || 'Tổng hợp dòng lệnh trước trận'}</span>
              <span>Ước tính từ dữ liệu thị trường · Sir Handicap</span>
            </div>
          </div>
        </div>
      )}

      {/* 3. ĐỊNH HƯỚNG THAM KHẢO (VIP) — Bỏ phân cấp Tự tin, nổi bật "Nghiêng về: ..." */}
      <div className="rounded-xl border border-gold/45 bg-slate-950/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-goldSoft">
            3. Định hướng tham khảo (VIP)
          </h3>
          <span className="text-[11px] text-slate-400">
            Tổng hợp chuyên môn &amp; bản đồ vị thế trước trận
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <LeanTile axisTitle={`Kèo chấp (${payload.homeTeam} ${fmtAhLine(ahHome)})`} rec={synthesis.ah} />
          <LeanTile axisTitle={`Tổng bàn thắng (${ouLine})`} rec={synthesis.ou} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
          <span>
            Lưu ý: Nên kiểm tra lại đội hình ra sân chính thức (T-60) trước khi chốt phương án.
          </span>
          {isAdmin && sEval && (
            <span className="font-mono text-[10px] text-slate-500">
              Admin Tầng 1 · O2.5: {sEval.o25_verdict} · Hợp lý: {sEval.fair_ah || '—'}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
