'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import type { MatchRow } from '@/lib/supabase';
import { normalizeSoccerLeague } from '@/lib/soccerLeagues';
import { computeSoccerVipSynthesis } from '@/lib/soccerVipConclusion';
import {
  buildOuSubLines,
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

function bannerStyle(val: number, muted = false): string {
  if (muted) return 'border-slate-700 bg-slate-900/70 text-slate-300';
  if (val > 0) return 'border-emerald-500/50 bg-emerald-950/55 text-emerald-200';
  if (val < 0) return 'border-rose-500/50 bg-rose-950/55 text-rose-200';
  return 'border-slate-700 bg-slate-900/70 text-slate-300';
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
  const tb = grid4.topBanner;
  const fb = payload.flowBars;
  const leagueLabel = normalizeSoccerLeague(payload.league || match.league);
  const sEval = match.vip_data?.soccer_eval || null;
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

  const subLines = buildOuSubLines({
    ouRec: synthesis.ou,
    ouIsMeaningful: synthesis.ouIsMeaningful,
    houseFavTotalSide: tb.houseFavTotalSide,
    o25Verdict: sEval?.o25_verdict ?? null,
  });

  const isLean = synthesis.ou.level !== 'SKIP';
  const leanReason = cleanVipReasonForDisplay(synthesis.ou);
  const ovPct = hasTotal && fb ? Math.max(0, Math.min(100, Math.round(fb.totalOverPct))) : 50;
  const unPct = 100 - ovPct;

  const rawScores = [...(payload.topBestScores || []), ...(payload.topWorstScores || [])];
  const filteredScores = rawScores
    .filter((s) => {
      const g = s.homeGoals + s.awayGoals;
      if (isLean) {
        if (synthesis.ou.pickLabel.includes('Xỉu')) return g <= 2;
        if (synthesis.ou.pickLabel.includes('Tài')) return g >= 3;
      }
      return true;
    })
    .slice(0, 3);
  const displayScores = (filteredScores.length > 0 ? filteredScores : (payload.topBestScores || [])).slice(0, 3);

  const buckets = [
    { title: '0–1 bàn', sub: '0–0, 1–0, 0–1', val: tb.underHousePl || 0 },
    { title: 'Đúng 2 bàn', sub: '2–0, 1–1, 0–2', val: tb.underHousePl || 0 },
    { title: 'Đúng 3 bàn', sub: '2–1, 3–0, 1–2', val: tb.overHousePl || 0 },
    { title: '4+ bàn', sub: '2–2, 3–1, 3–2...', val: tb.overHousePl || 0 },
  ];

  const evalLabel = sEval
    ? sEval.o25_verdict === 'PASS'
      ? 'Đạt chuẩn Tài 2.5'
      : sEval.o25_verdict === 'PASS LỎNG'
      ? 'Cân nhắc nhẹ Tài 2.5'
      : 'Không đạt chuẩn Tài 2.5'
    : 'Đang cập nhật';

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
    <section className="mx-auto max-w-4xl rounded-2xl border border-gold/40 bg-[#0b1120] p-4 sm:p-5 shadow-2xl space-y-4">
      {/* Header gọn */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/90 pb-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
            SIR HANDICAP · BẢN ĐỒ TỔNG BÀN THẮNG (O/U) &amp; DÒNG TIỀN
          </div>
          <h2 className="mt-1 text-xl sm:text-2xl font-extrabold text-white tracking-tight">
            {payload.homeTeam} vs {payload.awayTeam}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-semibold text-slate-200">{leagueLabel}</span>
            <span>·</span>
            <span>{fmtKoVn(payload.kickoffIso || match.kickoff_at)} giờ VN</span>
            <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-200">
              Mốc chính: Tài/Xỉu {ouLine}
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
              BÓNG ĐÁ O/U · TRƯỚC TRẬN
            </div>
            <div className="font-mono text-base font-black text-amber-200">
              {fmtUsd(payload.totalDisplayStakeUsd)}
            </div>
          </div>
        </div>
      </div>

      {/* Hộp Định hướng nổi bật ngay đầu thẻ */}
      <div
        className={`rounded-xl border p-4 space-y-1.5 ${
          isLean
            ? 'border-emerald-400/70 bg-emerald-950/35 shadow-lg shadow-emerald-950/30'
            : 'border-slate-800 bg-slate-900/70'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
            Định hướng tham khảo · Tổng bàn thắng (90 phút)
          </span>
          {isLean && (
            <span className="rounded-full border border-amber-400/60 bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
              Đáng chú ý
            </span>
          )}
        </div>
        {isLean ? (
          <div className="text-xl sm:text-2xl font-black tracking-tight text-white">
            <span className="text-amber-300">Nghiêng về: </span>
            {synthesis.ou.pickLabel}
          </div>
        ) : (
          <div className="text-lg font-bold text-slate-400">Chưa rõ hướng (Tổng bàn thắng)</div>
        )}
        <p className="text-xs leading-relaxed text-slate-300">{leanReason}</p>
      </div>

      {/* 1. Kịch bản Tổng bàn & Mốc phụ 1.5 / 2.5 / 3.5 */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-100">
            1. Kịch bản lời / lỗ Chị cái theo Tổng bàn &amp; Mốc phụ (1.5 · 2.5 · 3.5)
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

        <div className="rounded-xl border border-slate-800 bg-slate-950/65 p-3.5 space-y-3">
          {/* Mốc chính 2.5 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div
              className={`rounded-lg border px-3 py-2.5 text-center ${bannerStyle(
                tb.underHousePl,
                !synthesis.ouIsMeaningful
              )}`}
            >
              <div className="text-[11px] opacity-85">{tb.underLabel}</div>
              <div className="mt-0.5 font-mono text-sm sm:text-base font-black">
                {!synthesis.ouIsMeaningful
                  ? `Cân bằng (${fmtUsd(tb.underHousePl, true)})`
                  : `${tb.underHousePl >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}${fmtUsd(
                      tb.underHousePl,
                      true
                    )}`}
              </div>
            </div>
            <div
              className={`rounded-lg border px-3 py-2.5 text-center ${bannerStyle(
                tb.overHousePl,
                !synthesis.ouIsMeaningful
              )}`}
            >
              <div className="text-[11px] opacity-85">{tb.overLabel}</div>
              <div className="mt-0.5 font-mono text-sm sm:text-base font-black">
                {!synthesis.ouIsMeaningful
                  ? `Cân bằng (${fmtUsd(tb.overHousePl, true)})`
                  : `${tb.overHousePl >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}${fmtUsd(
                      tb.overHousePl,
                      true
                    )}`}
              </div>
            </div>
          </div>

          {/* 4 cột số bàn */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {buckets.map((bk) => {
              const muted = !synthesis.ouIsMeaningful;
              const pos = bk.val > 0;
              return (
                <div
                  key={bk.title}
                  className={`rounded-lg border px-3 py-2.5 text-center ${
                    muted
                      ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                      : pos
                      ? 'border-emerald-500/45 bg-emerald-950/60 text-emerald-200'
                      : 'border-rose-500/45 bg-rose-950/60 text-rose-200'
                  }`}
                >
                  <div className="text-xs font-extrabold text-white">{bk.title}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{bk.sub}</div>
                  <div className="mt-1.5 font-mono text-sm font-black">
                    {muted ? 'Cân bằng' : fmtUsd(bk.val, true)}
                  </div>
                </div>
              );
            })}
          </div>

          {/* 2 Mốc phụ 1.5 và 3.5 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
            {subLines.map((sl) => (
              <div
                key={sl.line}
                className={`rounded-lg border px-3.5 py-2.5 space-y-1 ${
                  sl.tone === 'emerald'
                    ? 'border-emerald-500/45 bg-emerald-950/25'
                    : sl.tone === 'amber'
                    ? 'border-amber-500/45 bg-amber-950/25'
                    : 'border-slate-800 bg-slate-900/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-extrabold uppercase tracking-wider text-slate-400">
                    {sl.title}
                  </span>
                  <span
                    className={`font-extrabold ${
                      sl.tone === 'emerald'
                        ? 'text-emerald-300'
                        : sl.tone === 'amber'
                        ? 'text-amber-300'
                        : 'text-slate-300'
                    }`}
                  >
                    {sl.statusLabel}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">{sl.note}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 2. Dòng tiền O/U & 3 Tỷ số phù hợp (2 cột ngang cực gọn) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
        <div className="space-y-3">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
            2. Dòng tiền trục Tổng bàn (Mốc {ouLine})
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-sky-300">Tài {ouLine} · {ovPct}%</span>
              <span className="text-amber-300">{unPct}% · Xỉu {ouLine}</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800 flex">
              <div className="h-full bg-sky-400" style={{ width: `${ovPct}%` }} />
              <div className="h-full bg-amber-400" style={{ width: `${unPct}%` }} />
            </div>
          </div>

          <div className="space-y-1.5 pt-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Đánh giá chuyên môn:</span>
              <strong className={sEval?.o25_verdict === 'PASS' ? 'text-emerald-300' : 'text-amber-200'}>
                {evalLabel}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Vị thế Chị cái (O/U):</span>
              <strong className="text-slate-100">
                {synthesis.ouIsMeaningful ? tb.houseFavTotalText : 'Cân bằng'}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Phe người chơi (O/U):</span>
              <strong className="text-slate-100">{grid4.headerBoxes.playerTotText}</strong>
            </div>
          </div>
        </div>

        <div className="space-y-2 md:border-l md:border-slate-800 md:pl-4">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
            3 Tỷ số phù hợp kịch bản Tổng bàn
          </div>
          {displayScores.length === 0 ? (
            <p className="text-xs text-slate-400">Chưa có kịch bản tỷ số nổi bật.</p>
          ) : (
            <div className="space-y-1.5">
              {displayScores.map((sc) => (
                <div
                  key={`${sc.homeGoals}-${sc.awayGoals}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs font-extrabold text-white">
                      {sc.label}
                    </span>
                    <span className="truncate text-slate-200 font-medium">
                      {payload.homeTeam} {sc.homeGoals} – {sc.awayGoals} {payload.awayTeam}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] font-bold text-slate-400">
                    {sc.homeGoals + sc.awayGoals} bàn
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer gọn */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
        <span>
          Lưu ý: Kiểm tra đội hình ra sân chính thức (T-60). Dữ liệu tham khảo xác suất (chưa đưa vào sổ /history).
        </span>
        {isAdmin && sEval && (
          <span className="font-mono text-[10px] text-slate-500">
            Admin · O2.5: {sEval.o25_verdict}
          </span>
        )}
      </div>
    </section>
  );
}
