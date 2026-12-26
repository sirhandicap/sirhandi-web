'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Info,
  Layers,
  Lock,
  Radio,
  TrendingUp,
} from 'lucide-react';
import type { BookMapMatrix2D, BookMapRow, BookMapSnapshot, MatchRow } from '@/lib/supabase';
import {
  formatDecimal,
  formatSigned,
  formatSignedUsd,
  formatUpdatedVN,
  formatUsd,
  parsePctNumber,
} from '@/lib/format';
import { expandBettingText, formatTeamFull, formatTeamShort } from '@/lib/teams';
import {
  formatKickoffLabel,
  formatMoneyFlowPace,
  formatRelativeAge,
  tr,
  translateDynamicText,
  translateSoccerO25Verdict,
  type Lang,
} from '@/lib/i18n';
import { MatrixHeatmap } from './MatrixHeatmap';
import { NbaModelCard } from './NbaModelCard';
import { SoccerBookMapV2Card, type SoccerBookMapV2Payload } from './SoccerBookMapV2Card';
import { downloadMatchBookMapCard } from '@/lib/exportCard';

interface Props {
  match: MatchRow;
  bookMap: BookMapRow;
  paywallEnabled: boolean;
  isLoggedIn: boolean;
  isAdmin: boolean;
  serverNowIso: string;
  onOpenAuth: () => void;
  lang: Lang;
}

function snapshotToMatrix(snap: BookMapSnapshot): BookMapMatrix2D {
  return {
    grid_4x4: snap.grid_4x4 ?? null,
    dynamic: snap.dynamic ?? null,
    static_grid: snap.static_grid ?? null,
    line: snap.line ?? null,
    pl: snap.pl ?? null,
    ou: snap.ou ?? null,
    dc_grid: snap.dc_grid ?? null,
    soccer_v2: snap.soccer_v2 ?? null,
  };
}

export function BookMapDetail({
  match,
  bookMap,
  paywallEnabled,
  isLoggedIn,
  isAdmin,
  serverNowIso,
  onOpenAuth,
  lang,
}: Props) {
  const preSnap = bookMap.matrix_2d?.pregame_snapshot || null;

  const [matrixMode, setMatrixMode] = useState<'grid4x4' | 'dynamic'>('grid4x4');
  const [exporting, setExporting] = useState(false);

  const isSoccer = bookMap.sport === 'SOCCER';
  const t = match.teaser_data || {};
  const v = match.vip_data;
  const nowMs = Date.parse(serverNowIso) || Date.now();
  const koMs = match.kickoff_at ? Date.parse(match.kickoff_at) : NaN;
  const hasStarted = !Number.isNaN(koMs) && nowMs >= koMs;

  const activeSnap: BookMapSnapshot | null = preSnap;
  const activeMatrix: BookMapMatrix2D = activeSnap
    ? snapshotToMatrix(activeSnap)
    : bookMap.matrix_2d;

  const activeStake = activeSnap ? activeSnap.total_stake_usd : bookMap.total_stake_usd;
  const activeVenues = activeSnap ? activeSnap.venues : bookMap.venues;
  const sum = activeSnap
    ? {
        ...bookMap.summary,
        ...activeSnap.summary,
        splits_direction: bookMap.summary?.splits_direction ?? activeSnap.summary?.splits_direction ?? null,
      }
    : bookMap.summary || {};

  const grid4 = activeMatrix?.grid_4x4 || null;
  const dyn = activeMatrix?.dynamic || activeMatrix;

  const homeFull = formatTeamFull(bookMap.sport, match.home_team);
  const awayFull = formatTeamFull(bookMap.sport, match.away_team);
  const matchupTitle = isSoccer ? `${homeFull} vs ${awayFull}` : `${awayFull} @ ${homeFull}`;

  const favCode = grid4?.fav_team || dyn?.fav_team || match.home_team;
  const dogCode =
    grid4?.dog_team ||
    dyn?.dog_team ||
    (favCode === match.home_team ? match.away_team : match.home_team);
  const favShort = formatTeamShort(bookMap.sport, favCode);
  const dogShort = formatTeamShort(bookMap.sport, dogCode);
  const homeShort = formatTeamShort(bookMap.sport, match.home_team);
  const awayShort = formatTeamShort(bookMap.sport, match.away_team);

  const cleanOutcomeLabel = (raw?: string | null) => {
    const base = expandBettingText(raw, bookMap.sport, match.home_team, match.away_team);
    const replaced = isSoccer
      ? base
      : base
          .replace(/Cửa trên/g, favShort)
          .replace(/Cửa dưới/g, dogShort)
          .replace(/^Chủ(?=\s|$)/g, homeShort)
          .replace(/^Khách(?=\s|$)/g, awayShort);
    return translateDynamicText(lang, replaced);
  };

  const bestLabel = cleanOutcomeLabel(sum.best_label || dyn?.best?.label);
  const bestPl = sum.best_pl ?? grid4?.best_cell?.ev_pl ?? dyn?.best?.ev_pl ?? null;

  const worstLabel = cleanOutcomeLabel(sum.worst_label || dyn?.worst?.label);
  const worstPl = sum.worst_pl ?? grid4?.worst_cell?.ev_pl ?? dyn?.worst?.ev_pl ?? null;

  const expectedPl =
    sum.expected_pl !== undefined && sum.expected_pl !== null ? Number(sum.expected_pl) : null;

  const vegasNeedsRaw = translateDynamicText(
    lang,
    expandBettingText(
      sum.vegas_needs || sum.diag_note || '—',
      bookMap.sport,
      match.home_team,
      match.away_team
    )
  );
  const vegasNeedsDisplay =
    lang === 'vi'
      ? vegasNeedsRaw
          .replace(/\bSpread\s*:/gi, 'Kèo chấp:')
          .replace(/\bTotal\s*:/gi, 'Tài / Xỉu:')
      : vegasNeedsRaw;

  const sumRec = sum as unknown as Record<string, unknown>;
  const hasV21ExField = sumRec.ex_spd_money_home_pct !== undefined && sumRec.ex_spd_money_home_pct !== null;
  // Nguồn A (Thuần Playbook — dùng cho "Thị trường chung")
  const spdBets = parsePctNumber(sum.spd_bets_home_pct ?? v?.spd_bets_home);
  const spdMoney = parsePctNumber(
    hasV21ExField ? (sum.spd_money_home_pct ?? v?.spd_money_home) : (v?.spd_money_home ?? sum.spd_money_home_pct)
  );
  const totBets = parsePctNumber(sum.tot_bets_over_pct ?? v?.tot_bets_over);
  const totMoney = parsePctNumber(
    hasV21ExField ? (sum.tot_money_over_pct ?? v?.tot_money_over) : (v?.tot_money_over ?? sum.tot_money_over_pct)
  );
  const mlBets = parsePctNumber(sumRec.ml_bets_home_pct as number | string | null | undefined);
  const mlMoney = parsePctNumber(sumRec.ml_money_home_pct as number | string | null | undefined);
  // Nguồn B (Thuần Sàn đối ứng — chỉ Chấp/ML, bỏ hoàn toàn thanh Tổng điểm)
  const exSpdMoney = parsePctNumber(
    (hasV21ExField ? sumRec.ex_spd_money_home_pct : sum.spd_money_home_pct) as number | string | null | undefined
  );

  // Neo thống nhất 1 mốc kèo duy nhất toàn thẻ (ưu tiên grid_4x4)
  const anchorHomeSpd: number | null = (() => {
    if (grid4 && grid4.fav_spread != null && grid4.fav_team) {
      const fIsHome = String(grid4.fav_team).trim().toUpperCase() === String(match.home_team || '').trim().toUpperCase();
      return fIsHome ? Number(grid4.fav_spread) : -Number(grid4.fav_spread);
    }
    const raw = sumRec.pb_spd_now ?? t.spd_now;
    const n = raw !== undefined && raw !== null && raw !== '' ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  })();

  const anchorTotLine: number | null = (() => {
    if (grid4 && grid4.total_line != null) return Number(grid4.total_line);
    const raw = sumRec.pb_tot_now ?? t.tot_now;
    const n = raw !== undefined && raw !== null && raw !== '' ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  })();

  const openSpdNum = (() => {
    const raw = sumRec.pb_spd_open ?? t.spd_open;
    const n = raw !== undefined && raw !== null && raw !== '' ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  })();

  const openTotNum = (() => {
    const raw = sumRec.pb_tot_open ?? t.tot_open;
    const n = raw !== undefined && raw !== null && raw !== '' ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  })();

  const fmtPlainMarginWeb = (teamShort: string, line: number): string => {
    if (Math.abs((Math.abs(line) % 1) - 0.5) < 0.01) {
      if (line < 0) {
        const n = Math.ceil(Math.abs(line));
        return lang === 'vi' ? `${teamShort} thắng ${n}+` : `${teamShort} wins ${n}+`;
      }
      const n = Math.floor(Math.abs(line));
      if (n === 0) return lang === 'vi' ? `${teamShort} thắng` : `${teamShort} wins`;
      return lang === 'vi' ? `${teamShort} không thua quá ${n}` : `${teamShort} +${line}`;
    }
    return `${teamShort} ${formatSigned(line)}`;
  };

  const fmtPlainBoundWeb = (side: 'LOW' | 'HIGH', line: number): string => {
    if (Math.abs((Math.abs(line) % 1) - 0.5) < 0.01) {
      return side === 'LOW' ? `≤${Math.floor(line)}` : `≥${Math.ceil(line)}`;
    }
    return side === 'LOW' ? `≤${line}` : `≥${line}`;
  };

  // Xác định 2 dòng PHE CHỊ CÁI (Chấp / Tổng) từ grid_4x4.marginals
  const houseSpText = (() => {
    if (grid4?.marginals?.fav_cover && grid4?.marginals?.dog_cover && grid4.fav_spread != null) {
      const fPl = grid4.marginals.fav_cover.ev_pl;
      const dPl = grid4.marginals.dog_cover.ev_pl;
      if (fPl !== null && dPl !== null) {
        return fPl >= dPl
          ? fmtPlainMarginWeb(favShort, Number(grid4.fav_spread))
          : fmtPlainMarginWeb(dogShort, -Number(grid4.fav_spread));
      }
    }
    return vegasNeedsDisplay;
  })();

  const houseTotText = (() => {
    if (grid4?.marginals?.under && grid4?.marginals?.over && anchorTotLine !== null) {
      const uPl = grid4.marginals.under.ev_pl;
      const oPl = grid4.marginals.over.ev_pl;
      if (uPl !== null && oPl !== null) {
        const b = fmtPlainBoundWeb(uPl >= oPl ? 'LOW' : 'HIGH', anchorTotLine);
        return lang === 'vi' ? `Tổng ${b}` : `Total ${b}`;
      }
    }
    return '—';
  })();

  // Đọc kết quả v2.1 từ Server (không chạy rule ở Client)
  const dirRec = (sum.splits_direction || null) as unknown as Record<string, unknown> | null;
  const v21 = (dirRec?.v21 || null) as Record<string, unknown> | null;
  const houseSpBadge = String(v21?.sp_house_badge || 'NONE'); // 'LOI_THE' | 'CHIU_RUI_RO' | 'NONE'
  const spPickSide = (v21?.sp_pick_side as 'HOME' | 'AWAY' | null) ?? sum.splits_direction?.spread_side ?? null;
  const spPickLabel = (v21?.sp_label as string | null) ?? null;
  const totSignalCode = String(v21?.tot_signal_code || 'NONE');
  const totPickSide = (v21?.tot_pick_side as string | null) ?? sum.splits_direction?.total_side ?? null;
  const totPickLabel = (v21?.tot_label as string | null) ?? null;

  // Bước nhảy thanh khoản T-120 -> T-20 -> Hiện tại
  const stakeFlowText = (() => {
    const chain: string[] = [];
    const pushVal = (x: unknown) => {
      const n = typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0;
      if (!n) return;
      const s = formatUsd(n);
      if (chain.length === 0 || chain[chain.length - 1] !== s) chain.push(s);
    };
    pushVal(sumRec.stake_t120_usd);
    pushVal(sumRec.stake_t20_usd);
    pushVal(activeStake);
    if (chain.length === 0) return '';
    return chain.length > 1
      ? `${lang === 'vi' ? 'Thanh khoản' : 'Liquidity'}: ${chain.join(' → ')}`
      : `${lang === 'vi' ? 'Tổng tiền ghi nhận' : 'Total recorded'}: ${chain[0]}`;
  })();

  const refSoccerOdds =
    t.odds_1x ||
    t.odds_pin ||
    (sum.pin_h && sum.pin_x && sum.pin_a
      ? { h: sum.pin_h, d: sum.pin_x, a: sum.pin_a }
      : null);
  const refO25Pct = v?.o25_implied_1x ?? v?.o25_implied_pin ?? null;

  // Mốc ghi nhận dòng tiền trước trận (khóa cứng khi bóng lăn)
  const recordedIso = preSnap ? preSnap.captured_at : bookMap.updated_at;
  const recordedAge = formatRelativeAge(recordedIso, nowMs, lang);
  const flowPaceText = formatMoneyFlowPace(match.kickoff_at, recordedIso, bookMap.sport, lang);

  const moneyChangedIso = bookMap.summary?.money_changed_at || null;
  const moneyChangedAge = formatRelativeAge(moneyChangedIso, nowMs, lang);
  const showChangedSeparately = (() => {
    if (!moneyChangedIso || !recordedIso) return false;
    const a = Date.parse(recordedIso);
    const b = Date.parse(moneyChangedIso);
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    return Math.abs(a - b) >= 15 * 60000;
  })();

  const freshDotCls =
    recordedAge?.level === 'fresh'
      ? 'bg-emerald-400'
      : recordedAge?.level === 'warm'
      ? 'bg-amber-400'
      : 'bg-rose-400';

  const freshTextCls =
    recordedAge?.level === 'fresh'
      ? 'text-emerald-300'
      : recordedAge?.level === 'warm'
      ? 'text-amber-300'
      : 'text-rose-300';

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadMatchBookMapCard(
        match,
        {
          ...bookMap,
          total_stake_usd: activeStake,
          matrix_2d: activeMatrix,
          summary: sum,
          updated_at: recordedIso || bookMap.updated_at,
        },
        isSoccer ? 'soccer' : matrixMode,
        lang,
        'PREGAME'
      );
    } finally {
      setExporting(false);
    }
  };

  const frozenTimeText = hasStarted && recordedIso
    ? `${tr(lang, 'snapFrozenAt')} ${formatUpdatedVN(recordedIso)} +07`
    : tr(lang, 'snapPreLive');

  if (bookMap.is_locked) {
    const tgLabel =
      lang === 'en'
        ? 'Contact Admin on Telegram'
        : lang === 'zh'
        ? '通过 Telegram 联系管理员'
        : 'Liên hệ Quản trị viên qua Telegram';
    const tgHint =
      lang === 'en'
        ? 'Need VIP access or account activation? Message Admin directly on Telegram.'
        : lang === 'zh'
        ? '如需开通 VIP 权限或激活账号，请通过 Telegram 直接联系管理员。'
        : 'Chưa có tài khoản VIP hoặc cần kích hoạt? Nhắn trực tiếp cho quản trị viên qua Telegram.';

    return (
      <div className="rounded-2xl border border-gold/35 bg-panel/95 p-6 text-center shadow-xl">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-gold/40 bg-gold/10">
          <Lock className="h-6 w-6 text-goldSoft" />
        </div>
        <div className="text-xs font-semibold text-slate-400">
          {match.league || bookMap.sport} · {formatKickoffLabel(match.kickoff_at, lang)} ·{' '}
          {formatUsd(bookMap.total_stake_usd)}
        </div>
        <h3 className="mt-1.5 text-xl font-bold text-white">{matchupTitle}</h3>
        <p className="mt-3 text-base font-bold text-goldSoft">{tr(lang, 'lockedBmTitle')}</p>
        <p className="mx-auto mt-1.5 max-w-lg text-sm leading-relaxed text-slate-400">
          {tr(lang, 'lockedBmDesc')}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {!isLoggedIn && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-2 rounded-xl bg-gold px-5 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-goldSoft"
            >
              <Lock className="h-4 w-4" />
              {tr(lang, 'authLoginBtn')}
            </button>
          )}
          <a
            href="https://t.me/sir_nba?direct"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/15 px-5 py-2.5 text-sm font-bold text-sky-200 transition hover:bg-sky-500/25 hover:text-white"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
              <path d="M21.944 2.112a1.25 1.25 0 0 0-1.318-.18L2.27 9.618a1.25 1.25 0 0 0 .06 2.33l4.64 1.547 1.79 5.51a1.25 1.25 0 0 0 2.044.52l2.63-2.5 4.49 3.31a1.25 1.25 0 0 0 1.97-.74l3.01-16.17a1.25 1.25 0 0 0-.96-1.313ZM8.95 13.09l9.28-6.41-7.43 7.77-.31 3.04-1.54-4.4Z" />
            </svg>
            {tgLabel}
          </a>
        </div>
        <p className="mx-auto mt-3 max-w-md text-xs text-slate-400">{tgHint}</p>
      </div>
    );
  }

  const soccerV2 = isSoccer
    ? ((activeSnap?.soccer_v2 || activeMatrix?.soccer_v2 || bookMap.matrix_2d?.soccer_v2 || null) as SoccerBookMapV2Payload | null)
    : null;

  if (isSoccer && soccerV2 && soccerV2.grid4) {
    return (
      <SoccerBookMapV2Card
        match={match}
        payload={soccerV2}
        isAdmin={isAdmin}
      />
    );
  }

  return (
    <div className="space-y-4 rounded-2xl border border-gold/30 bg-panel/95 p-3.5 sm:p-6 shadow-xl shadow-black/40">
      {/* Top Teaser Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 sm:text-sm">
            <span className="rounded-md bg-gold/15 px-2.5 py-0.5 font-semibold text-goldSoft">
              {bookMap.sport === 'SOCCER' ? tr(lang, 'filterSoccer') : bookMap.sport}
            </span>
            {match.league && match.league !== bookMap.sport && (
              <span className="text-silver font-medium">{match.league}</span>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {formatKickoffLabel(match.kickoff_at, lang)}
            </span>
          </div>
          <h3 className="mt-2 select-text text-lg font-bold text-white sm:text-2xl">
            {matchupTitle}
          </h3>

          {/* Money Flow Freshness Strip */}
          {recordedIso && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                <span className={`h-2 w-2 rounded-full ${freshDotCls}`} />
                <Radio className="h-3.5 w-3.5 text-slate-400" />
                <span>{tr(lang, 'moneyRecordedAt')}:</span>
                <strong className="text-slate-100">{formatUpdatedVN(recordedIso)} +07</strong>
                {recordedAge && (
                  <span className={`font-semibold ${freshTextCls}`}>({recordedAge.text})</span>
                )}
              </span>

              {flowPaceText && (
                <span className="inline-flex items-center rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                  {flowPaceText}
                </span>
              )}

              {showChangedSeparately && moneyChangedIso && (
                <span className="text-slate-400">
                  · {tr(lang, 'moneyChangedAt')}:{' '}
                  <strong className="text-slate-200">{formatUpdatedVN(moneyChangedIso)} +07</strong>
                  {moneyChangedAge ? ` (${moneyChangedAge.text})` : ''}
                </span>
              )}
            </div>
          )}
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className="inline-flex items-center gap-2 rounded-xl border border-gold/50 bg-gold/15 px-3.5 py-2 text-xs font-semibold text-goldSoft transition hover:bg-gold/25 disabled:opacity-50 sm:px-4 sm:text-sm"
          >
            <Download className="h-4 w-4" />
            {exporting ? tr(lang, 'exportingCard') : tr(lang, 'downloadCard')}
          </button>
        )}
      </div>

      {/* Pregame-only Status Bar (In-game / Delta Live disabled) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-obsidian/80 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-goldSoft">
          <Camera className="h-3.5 w-3.5" />
          {tr(lang, 'snapPregame')} · {tr(lang, 'totalCounted')}: {formatUsd(activeStake)}
        </span>
        <span className="text-[11px] text-slate-400">{frozenTimeText}</span>
      </div>

      {/* Row 1: Biến động kèo đồng bộ 1 mốc */}
      <SummaryTile
        label={tr(lang, 'lineMovement')}
        value={
          isSoccer
            ? sum.pin_ah_line != null
              ? `Handicap ${formatSigned(sum.pin_ah_line)} · Total ${sum.pin_tot_line ?? '—'}`
              : isAdmin && refSoccerOdds
              ? `1X2: ${formatDecimal(refSoccerOdds.h)} - ${formatDecimal(refSoccerOdds.d)} - ${formatDecimal(refSoccerOdds.a)}`
              : '—'
            : anchorHomeSpd !== null
            ? (() => {
                const dSpVal = openSpdNum !== null ? Math.round((anchorHomeSpd - openSpdNum) * 10) / 10 : 0;
                const spPart =
                  openSpdNum !== null && Math.abs(dSpVal) >= 0.01
                    ? `${homeShort} ${formatSigned(openSpdNum)} → ${formatSigned(anchorHomeSpd)}${
                        Math.abs(dSpVal) >= 3 ? ` (${lang === 'vi' ? 'Lật' : 'Flip'} ${Math.abs(dSpVal)}đ)` : ''
                      }`
                    : `${homeShort} ${formatSigned(anchorHomeSpd)}`;
                const totPart =
                  anchorTotLine !== null
                    ? openTotNum !== null && Math.abs(anchorTotLine - openTotNum) >= 0.01
                      ? `${lang === 'vi' ? 'Tổng' : 'Total'} ${openTotNum} → ${anchorTotLine}`
                      : `${lang === 'vi' ? 'Tổng' : 'Total'} ${anchorTotLine}`
                    : '';
                return [spPart, totPart].filter(Boolean).join(' · ');
              })()
            : '—'
        }
        sub={
          isAdmin
            ? (() => {
                const s = translateDynamicText(
                  lang,
                  expandBettingText(
                    t.splits_flag || t.agreement || '—',
                    bookMap.sport,
                    match.home_team,
                    match.away_team
                  )
                );
                return lang === 'vi'
                  ? s.replace(/\bSpread\s*:/gi, 'Kèo chấp:').replace(/\bTotal\s*:/gi, 'Tài / Xỉu:')
                  : s;
              })()
            : ''
        }
      />

      {/* Row 2 (NBA/NFL v2.1): 2 Thế lực đối kháng — PHE CHỊ CÁI vs PHE NGƯỜI CHƠI (tách 2 dòng Chấp / Tổng, bỏ 2 ô thích/sợ lặp) */}
      {!isSoccer ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Hộp trái: PHE CHỊ CÁI (bỏ phần mở ngoặc; Chịu rủi ro dùng tông ĐỎ; hàng Tổng luôn trống nhãn) */}
          <div className="rounded-2xl border border-gold/45 bg-[#17150F] p-4">
            <div className="border-b border-slate-800 pb-2 text-xs font-extrabold uppercase tracking-wider text-goldSoft">
              {lang === 'vi' ? 'PHE CHỊ CÁI' : 'HOUSE POSITION'}
            </div>
            <div className="mt-2.5 space-y-2">
              <div
                className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 ${
                  houseSpBadge === 'LOI_THE'
                    ? 'border border-emerald-500/45 bg-emerald-500/10'
                    : houseSpBadge === 'CHIU_RUI_RO'
                    ? 'border border-rose-500/55 bg-rose-500/15'
                    : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="w-11 shrink-0 text-xs font-bold text-slate-400">
                    {lang === 'vi' ? 'Chấp' : 'Spd'}
                  </span>
                  <span
                    className={`truncate text-sm font-bold sm:text-base ${
                      houseSpBadge !== 'NONE' ? 'text-amber-100' : 'text-slate-300 font-medium'
                    }`}
                  >
                    {paywallEnabled && !v ? '🔒 VIP' : houseSpText}
                  </span>
                </div>
                {houseSpBadge === 'LOI_THE' && (
                  <span className="shrink-0 rounded-md border border-emerald-500/55 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-200">
                    {lang === 'vi' ? 'Lợi thế' : 'Edge'}
                  </span>
                )}
                {houseSpBadge === 'CHIU_RUI_RO' && (
                  <span className="shrink-0 rounded-md border border-rose-500/60 bg-rose-500/25 px-2 py-0.5 text-[11px] font-bold text-rose-200">
                    {lang === 'vi' ? 'Chịu rủi ro' : 'At Risk'}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="w-11 shrink-0 text-xs font-bold text-slate-400">
                    {lang === 'vi' ? 'Tổng' : 'Tot'}
                  </span>
                  <span className="truncate text-sm font-medium text-slate-400 sm:text-base">
                    {paywallEnabled && !v ? '🔒 VIP' : houseTotText}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Hộp phải: PHE NGƯỜI CHƠI (bỏ phần mở ngoặc; Tránh Xỉu/Tài dùng tông ĐỎ cảnh báo) */}
          <div className="rounded-2xl border border-sky-500/45 bg-[#0E1929] p-4">
            <div className="border-b border-slate-800 pb-2 text-xs font-extrabold uppercase tracking-wider text-sky-300">
              {lang === 'vi' ? 'PHE NGƯỜI CHƠI' : 'PLAYER FLOW'}
            </div>
            <div className="mt-2.5 space-y-2">
              {/* Dòng Chấp */}
              {(() => {
                const hasSp = Boolean(spPickSide);
                const spTeam = spPickSide === 'HOME' ? homeShort : awayShort;
                const spLineVal =
                  anchorHomeSpd !== null ? (spPickSide === 'HOME' ? anchorHomeSpd : -anchorHomeSpd) : null;
                const spText = hasSp
                  ? spLineVal !== null
                    ? fmtPlainMarginWeb(spTeam, spLineVal)
                    : spTeam
                  : lang === 'vi'
                  ? 'Chưa rõ hướng'
                  : 'Neutral';
                return (
                  <div
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 ${
                      hasSp ? 'border border-sky-500/45 bg-sky-500/10' : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-11 shrink-0 text-xs font-bold text-slate-400">
                        {lang === 'vi' ? 'Chấp' : 'Spd'}
                      </span>
                      <span
                        className={`truncate text-sm sm:text-base ${
                          hasSp ? 'font-bold text-sky-100' : 'font-medium text-slate-500'
                        }`}
                      >
                        {spText}
                      </span>
                    </div>
                    {hasSp && spPickLabel && (
                      <span className="shrink-0 rounded-md border border-sky-500/50 bg-sky-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-200">
                        {spPickLabel}
                      </span>
                    )}
                  </div>
                );
              })()}

              {/* Dòng Tổng */}
              {(() => {
                const lineStr = anchorTotLine !== null ? ` ${anchorTotLine}` : '';
                const isAvoidUnder = totSignalCode === 'DO_DAY_TAI' || totPickSide === 'AVOID_UNDER';
                const isAvoidOver = totSignalCode === 'CHAN_DINH_XIU' || totPickSide === 'AVOID_OVER';
                const isWarn = isAvoidUnder || isAvoidOver;
                const isPush = totPickSide === 'OVER' || totPickSide === 'UNDER';

                const totText = isAvoidUnder
                  ? `${lang === 'vi' ? 'Tránh Xỉu' : 'Avoid Under'}${lineStr}`
                  : isAvoidOver
                  ? `${lang === 'vi' ? 'Tránh Tài' : 'Avoid Over'}${lineStr}`
                  : totPickSide === 'OVER'
                  ? `${lang === 'vi' ? 'Tài' : 'Over'}${lineStr}`
                  : totPickSide === 'UNDER'
                  ? `${lang === 'vi' ? 'Xỉu' : 'Under'}${lineStr}`
                  : lang === 'vi'
                  ? 'Cân bằng'
                  : 'Balanced';

                return (
                  <div
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 ${
                      isWarn
                        ? 'border border-rose-500/55 bg-rose-500/15'
                        : isPush
                        ? 'border border-emerald-500/45 bg-emerald-500/10'
                        : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-11 shrink-0 text-xs font-bold text-slate-400">
                        {lang === 'vi' ? 'Tổng' : 'Tot'}
                      </span>
                      <span
                        className={`truncate text-sm sm:text-base ${
                          isWarn
                            ? 'font-bold text-rose-100'
                            : isPush
                            ? 'font-bold text-emerald-100'
                            : 'font-medium text-slate-500'
                        }`}
                      >
                        {totText}
                      </span>
                    </div>
                    {isWarn && totPickLabel && (
                      <span className="shrink-0 rounded-md border border-rose-500/60 bg-rose-500/25 px-2 py-0.5 text-[11px] font-bold text-rose-200">
                        {totPickLabel}
                      </span>
                    )}
                    {isPush && totPickLabel && (
                      <span className="shrink-0 rounded-md border border-emerald-500/55 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-200">
                        {totPickLabel}
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
            <div className="sm:col-span-2">
              <SummaryTile
                label={tr(lang, 'vegasNeeds')}
                value={paywallEnabled && !v ? '🔒 VIP' : vegasNeedsDisplay}
                accent="gold"
                sub={`${tr(lang, 'totalCounted')}: ${formatUsd(activeStake)}`}
              />
            </div>
            <SummaryTile
              label={tr(lang, 'expectedPl')}
              value={expectedPl !== null ? formatSignedUsd(expectedPl) : '—'}
              accent={expectedPl !== null && expectedPl < 0 ? 'rose' : 'emerald'}
              sub={`${tr(lang, 'totalCounted')}: ${formatUsd(activeStake)}`}
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <SummaryTile
              label={tr(lang, 'bestCase')}
              value={bestPl !== null ? formatSignedUsd(bestPl) : '—'}
              accent="emerald"
              sub={bestLabel || '—'}
            />
            <SummaryTile
              label={tr(lang, 'worstCase')}
              value={worstPl !== null ? formatSignedUsd(worstPl) : '—'}
              accent="rose"
              sub={worstLabel || '—'}
            />
          </div>
        </>
      )}

      {/* Soccer Diagnosis Banner */}
      {isSoccer && sum.diag_status && (
        <div
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            sum.diag_status === 'AGREE'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : sum.diag_status === 'CONFLICT' || sum.diag_status === 'DEEP'
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
              : 'border-slate-700 bg-panelSoft/60 text-silver'
          }`}
        >
          {sum.diag_status === 'AGREE' ? (
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
          ) : (
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
          )}
          <div>
            <strong>
              {sum.diag_status === 'AGREE'
                ? tr(lang, 'diagAgree')
                : sum.diag_status === 'CONFLICT'
                ? tr(lang, 'diagConflict')
                : sum.diag_status === 'DEEP'
                ? tr(lang, 'diagDeep')
                : tr(lang, 'diagSingle')}
              :
            </strong>{' '}
            {translateDynamicText(lang, sum.diag_note)}
          </div>
        </div>
      )}

      {/* 2D Scenario Heatmap + Simulation Disclaimer */}
      <div className="rounded-xl border border-slate-800 bg-obsidian/60 p-2.5 sm:p-4">
        <MatrixHeatmap
          match={match}
          bookMap={bookMap}
          activeMatrix={activeMatrix}
          deltaMatrix={null}
          isDeltaMode={false}
          viewMode={matrixMode}
          onViewModeChange={setMatrixMode}
          lang={lang}
        />

        <div className="mt-3 flex items-start gap-2 border-t border-slate-800/80 pt-2.5 text-[11px] leading-relaxed text-slate-400 sm:text-xs">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span>{tr(lang, 'simDisclaimer')}</span>
        </div>
      </div>

      {/* Multi-Venue Breakdown (Admin Only!) + Betting Splits */}
      <div className={`grid grid-cols-1 gap-4 ${isAdmin ? 'lg:grid-cols-2' : ''}`}>
        {isAdmin && (
          <div className="rounded-xl border border-slate-800 bg-obsidian/60 p-4">
            <div className="mb-3 flex items-center justify-between gap-2 text-sm font-bold text-silver">
              <span className="inline-flex items-center gap-2">
                <Layers className="h-4 w-4 text-goldSoft" />
                {tr(lang, 'liquidityBreakdown')}
              </span>
              <span className="rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[10px] font-bold text-goldSoft">
                Admin
              </span>
            </div>
            {activeVenues && activeVenues.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-800 text-xs text-slate-400">
                      <th className="py-2 pr-2">{tr(lang, 'liquiditySource')}</th>
                      <th className="py-2 px-2 text-right">{tr(lang, 'liquidityVolume')}</th>
                      {isSoccer && <th className="py-2 pl-2 text-right">1 / X / 2</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {activeVenues.map((vn) => (
                      <tr key={vn.name}>
                        <td className="py-2.5 pr-2 font-medium text-slate-100">
                          {vn.name}
                        </td>
                        <td className="py-2.5 px-2 text-right font-semibold text-goldSoft">
                          {formatUsd(vn.stake_usd)}
                        </td>
                        {isSoccer && (
                          <td className="py-2.5 pl-2 text-right text-xs text-silver">
                            {vn.pl
                              ? `${formatSignedUsd(vn.pl.H)} / ${formatSignedUsd(vn.pl.X)} / ${formatSignedUsd(vn.pl.A)}`
                              : '—'}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-slate-400">{tr(lang, 'bmEmpty')}</p>
            )}
          </div>
        )}

        <div className="rounded-xl border border-slate-800 bg-obsidian/60 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-silver">
            <span className="inline-flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-sky-400" />
              {isSoccer
                ? tr(lang, 'soccerFlowTitle')
                : lang === 'vi'
                ? 'TỔNG QUAN THỊ TRƯỜNG LỆNH'
                : 'MARKET ORDER OVERVIEW'}
            </span>
            {!isSoccer && (
              <span className="inline-flex items-center gap-3 text-[11px] font-medium text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" />
                  {lang === 'vi' ? 'Trái (Chủ / Tài)' : 'Left (Home / Over)'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
                  {lang === 'vi' ? 'Phải (Khách / Xỉu)' : 'Right (Away / Under)'}
                </span>
              </span>
            )}
          </div>

          {!isSoccer ? (
            <div className="space-y-3.5">
              {/* Khung 1: THỊ TRƯỜNG CHUNG (100% Nguồn A, 2 lực đối kháng cân bằng, không gắn nhãn giá ăn) */}
              <div className="rounded-xl border border-slate-800/90 bg-panel/70 p-3.5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  <span>{lang === 'vi' ? 'Thị trường chung' : 'Broad Market'}</span>
                  <span className="font-normal normal-case text-slate-500">
                    {anchorHomeSpd !== null ? `${homeShort} ${formatSigned(anchorHomeSpd)}` : ''}
                    {anchorHomeSpd !== null && anchorTotLine !== null ? ' · ' : ''}
                    {anchorTotLine !== null ? `${lang === 'vi' ? 'Tổng' : 'Total'} ${anchorTotLine}` : ''}
                  </span>
                </div>
                <div
                  className={`grid grid-cols-1 gap-4 ${
                    mlBets !== null || mlMoney !== null ? 'md:grid-cols-3' : 'md:grid-cols-2'
                  }`}
                >
                  <DualForceSplitsBlock
                    title={`${lang === 'vi' ? 'Kèo chấp' : 'Spread'}${
                      anchorHomeSpd !== null ? ` (${homeShort} ${formatSigned(anchorHomeSpd)})` : ''
                    }`}
                    leftLabel={homeShort}
                    rightLabel={awayShort}
                    betsPct={spdBets}
                    moneyPct={spdMoney}
                    lang={lang}
                  />
                  <DualForceSplitsBlock
                    title={
                      anchorTotLine !== null
                        ? `${lang === 'vi' ? 'Tổng điểm' : 'Total'} (${anchorTotLine})`
                        : lang === 'vi'
                        ? 'Tổng điểm'
                        : 'Total'
                    }
                    leftLabel={lang === 'vi' ? 'Tài' : 'Over'}
                    rightLabel={lang === 'vi' ? 'Xỉu' : 'Under'}
                    betsPct={totBets}
                    moneyPct={totMoney}
                    lang={lang}
                  />
                  {(mlBets !== null || mlMoney !== null) && (
                    <DualForceSplitsBlock
                      title={lang === 'vi' ? 'Thắng / Thua (ML)' : 'Moneyline (ML)'}
                      leftLabel={homeShort}
                      rightLabel={awayShort}
                      betsPct={mlBets}
                      moneyPct={mlMoney}
                      lang={lang}
                    />
                  )}
                </div>
              </div>

              {/* Khung 2: NHỊP TIỀN LỚN (CHẤP / ML — Bỏ hẳn thanh Tổng điểm, ẩn hoàn toàn tên nguồn) */}
              {exSpdMoney !== null && (
                <div className="rounded-xl border border-slate-800/90 bg-panel/70 p-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide text-goldSoft">
                    <span>{lang === 'vi' ? 'Nhịp tiền lớn (Chấp / ML)' : 'Large Money Flow (Spread / ML)'}</span>
                    {stakeFlowText && (
                      <span className="font-semibold normal-case text-slate-300">{stakeFlowText}</span>
                    )}
                  </div>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-bold">
                    <span className="text-sky-300">
                      {homeShort} {Math.round(exSpdMoney)}%
                    </span>
                    <span className="text-[11px] font-normal text-slate-400">
                      {lang === 'vi' ? 'Kèo chấp / Thắng-Thua (ML)' : 'Spread / ML'}
                    </span>
                    <span className="text-amber-300">
                      {100 - Math.round(exSpdMoney)}% {awayShort}
                    </span>
                  </div>
                  <DualForceBar leftPct={exSpdMoney} />
                </div>
              )}

              {/* Dấu vết lệnh lớn (chỉ hiện khi có lệnh đột biến >= $5K, nằm dưới cùng) */}
              {(() => {
                const rawT = t as Record<string, unknown>;
                const wTeam = typeof rawT.whale_team === 'string' ? rawT.whale_team.trim() : '';
                const wUsd = typeof rawT.whale_usd === 'number' && Number.isFinite(rawT.whale_usd) ? rawT.whale_usd : 0;
                const wOdds = typeof rawT.whale_odds === 'number' && Number.isFinite(rawT.whale_odds) ? rawT.whale_odds : null;
                if (!wTeam || wUsd < 5000) return null;
                return (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 sm:text-sm">
                    <span className="mr-1.5 rounded border border-amber-500/50 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                      {lang === 'vi' ? 'Lệnh lớn' : 'Large Order'}
                    </span>
                    <strong>
                      {formatTeamFull(bookMap.sport, wTeam)} {lang === 'vi' ? 'thắng' : 'ML'} · {formatUsd(wUsd)}
                      {wOdds && wOdds > 1 ? ` @${wOdds.toFixed(2)}` : ''}
                    </strong>
                  </div>
                );
              })()}

              {/* Admin-only rule diagnostics */}
              {isAdmin && sum.splits_direction?.admin_rules && sum.splits_direction.admin_rules.length > 0 && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-300/90">
                  <strong>Admin Rules (v2.1):</strong> {sum.splits_direction.admin_rules.join(' · ')}
                </div>
              )}
              {isAdmin && t.poly_vol60 ? (
                <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200 sm:text-sm">
                  <strong>{tr(lang, 'soccerPolyFlow')}:</strong> {t.poly_side || '—'} ·{' '}
                  {formatUsd(t.poly_vol60)} ({t.poly_wallets ?? 0} {tr(lang, 'wallets')})
                  {t.poly_move ? ` · ${t.poly_move}` : ''}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2.5 text-sm text-slate-300">
              {isAdmin && refSoccerOdds && (
                <div>
                  • <strong>{tr(lang, 'refOdds1x2')}:</strong>{' '}
                  {formatDecimal(refSoccerOdds.h)} – {formatDecimal(refSoccerOdds.d)} –{' '}
                  {formatDecimal(refSoccerOdds.a)}
                </div>
              )}
              {paywallEnabled && !v ? (
                <div className="flex items-center gap-2 rounded-lg border border-gold/30 bg-gold/5 p-3 text-goldSoft">
                  <Lock className="h-4 w-4" />
                  {tr(lang, 'vipLockedTitle')}
                </div>
              ) : isAdmin ? (
                <>
                  <div>
                    • <strong>{tr(lang, 'soccerO25Prob')}:</strong>{' '}
                    {refO25Pct != null ? `${refO25Pct}%` : '—'}
                  </div>
                  {v?.soccer_eval ? (
                    <>
                      <div>
                        • <strong>Over 2.5:</strong>{' '}
                        <strong className="text-emerald-300">
                          {translateSoccerO25Verdict(lang, v.soccer_eval.o25_verdict)}
                        </strong>
                      </div>
                      <div>
                        • <strong>Asian Handicap:</strong>{' '}
                        {v.soccer_eval.fair_ah ? `${v.soccer_eval.fair_ah} · ` : ''}
                        {translateDynamicText(lang, v.soccer_eval.ah_verdict)}
                      </div>
                    </>
                  ) : (
                    <div>
                      • <strong>Over 2.5 &amp; Handicap:</strong> {tr(lang, 'soccerPending')}
                    </div>
                  )}
                  {t.poly_vol60 ? (
                    <div>
                      • <strong>{tr(lang, 'soccerPolyFlow')}:</strong> {formatUsd(t.poly_vol60)} (
                      {t.poly_wallets ?? 0} {tr(lang, 'wallets')})
                    </div>
                  ) : null}
                </>
              ) : (
                (() => {
                  const vRec = (v || {}) as Record<string, unknown>;
                  const sEval = v?.soccer_eval;
                  const showO25 =
                    typeof vRec.o25_suggestion === 'boolean'
                      ? vRec.o25_suggestion
                      : Boolean(
                          !(
                            sEval &&
                            typeof sEval.o25_verdict === 'string' &&
                            /FAIL|BỎ|KHÔNG ĐẠT|NO/i.test(sEval.o25_verdict) &&
                            !/PASS/i.test(sEval.o25_verdict)
                          ) &&
                            ((sEval && /PASS/i.test(String(sEval.o25_verdict || ''))) ||
                              (v?.quant_ou && /PASS/i.test(String(v.quant_ou))) ||
                              /Iddaa1|Tài|BTTS|Tight|Draw thấp nhất|O1\.5|O2\.5|Over\s*2\.5/i.test(
                                `${v?.labels_1x || ''} ${v?.labels_pin || ''} ${v?.detail || ''}`
                              ))
                        );
                  return showO25 ? (
                    <div>
                      • <strong>{lang === 'vi' ? 'Gợi ý' : 'Suggestion'}:</strong>{' '}
                      <strong className="text-emerald-300">Over 2.5 FT</strong>
                    </div>
                  ) : (
                    <div className="text-slate-400">
                      {lang === 'vi' ? 'Chưa có gợi ý nổi bật.' : 'No standout pick yet.'}
                    </div>
                  );
                })()
              )}
            </div>
          )}
        </div>
      </div>
{/* Mô hình dự báo 10.000 kịch bản (chỉ hiển thị cho NBA đã có dữ liệu trong model_cards) */}
      {bookMap.sport === 'NBA' && (
        <NbaModelCard
          matchKey={match.match_key}
          homeTeam={match.home_team}
          awayTeam={match.away_team}
          isAdmin={isAdmin}
        />
      )}

      {/* Mô hình định lượng NFL (tự động liên kết dữ liệu Quant từ vip_data / Quant Master Hub) */}
      {/* Mô phỏng trận đấu 10.000 lần · Chênh lệch thực lực (NFL — liên kết Quant + T-90 Inactives) */}
      {bookMap.sport === 'NFL' && (() => {
        const t90 = v?.nfl_t90 || null;
        const rawMdlSpd = v?.model_spread;
        const mdlSpd =
          rawMdlSpd !== null && rawMdlSpd !== undefined && rawMdlSpd !== '' && Number.isFinite(Number(rawMdlSpd))
            ? Number(rawMdlSpd)
            : null;
        const rawMdlTot = t90?.model_total ?? v?.model_total;
        const mdlTot =
          rawMdlTot !== null && rawMdlTot !== undefined && rawMdlTot !== '' && Number.isFinite(Number(rawMdlTot))
            ? Number(rawMdlTot)
            : null;

        if (mdlSpd === null && mdlTot === null && !t90?.total_lean && !t90?.total_note) return null;

        // Quy ước Hub: model_spread < 0 => Chủ nhà nhỉnh hơn; model_spread > 0 => Khách nhỉnh hơn
        const marginTxt =
          mdlSpd === null
            ? null
            : Math.abs(mdlSpd) < 0.05
            ? lang === 'en'
              ? 'Even strength (0.0 pts)'
              : lang === 'zh'
              ? '两队实力接近（0.0 分）'
              : 'Hai đội cân bằng điểm số'
            : mdlSpd < 0
            ? lang === 'en'
              ? `${homeFull} stronger by ${Math.abs(mdlSpd).toFixed(1)} pts`
              : lang === 'zh'
              ? `${homeFull} 预计领先 ${Math.abs(mdlSpd).toFixed(1)} 分`
              : `${homeFull} nhỉnh hơn ${Math.abs(mdlSpd).toFixed(1)} điểm`
            : lang === 'en'
            ? `${awayFull} stronger by ${Math.abs(mdlSpd).toFixed(1)} pts`
            : lang === 'zh'
            ? `${awayFull} 预计领先 ${Math.abs(mdlSpd).toFixed(1)} 分`
            : `${awayFull} nhỉnh hơn ${Math.abs(mdlSpd).toFixed(1)} điểm`;

        const edgeHome = mdlSpd !== null && anchorHomeSpd !== null ? Number((anchorHomeSpd - mdlSpd).toFixed(1)) : null;
        const quantSpSide: 'HOME' | 'AWAY' | null =
          edgeHome !== null && Math.abs(edgeHome) >= 0.5 ? (edgeHome > 0 ? 'HOME' : 'AWAY') : null;
        const quantSpTeam = quantSpSide === 'HOME' ? homeFull : quantSpSide === 'AWAY' ? awayFull : null;
        const quantSpLine =
          quantSpSide === 'HOME' && anchorHomeSpd !== null
            ? formatSigned(anchorHomeSpd)
            : quantSpSide === 'AWAY' && anchorHomeSpd !== null
            ? formatSigned(-anchorHomeSpd)
            : '';
        const absSpEdge = edgeHome !== null ? Math.abs(edgeHome) : 0;

        // Kèo chấp hiển thị đúng phía đang có lợi thế (vd Eagles +6.5)
        const displaySpreadMarket =
          quantSpSide && quantSpTeam
            ? `${quantSpTeam} ${quantSpLine}`
            : anchorHomeSpd !== null
            ? `${homeFull} ${formatSigned(anchorHomeSpd)}`
            : null;

        const houseSpSide: 'HOME' | 'AWAY' | null = (() => {
          if (grid4?.marginals?.fav_cover && grid4?.marginals?.dog_cover && grid4.fav_team) {
            const fPl = grid4.marginals.fav_cover.ev_pl;
            const dPl = grid4.marginals.dog_cover.ev_pl;
            if (fPl !== null && dPl !== null) {
              const fIsHome =
                String(grid4.fav_team).trim().toUpperCase() === String(match.home_team || '').trim().toUpperCase();
              return fPl >= dPl ? (fIsHome ? 'HOME' : 'AWAY') : fIsHome ? 'AWAY' : 'HOME';
            }
          }
          return null;
        })();

        const alignsWithHouse =
          quantSpSide !== null && houseSpSide !== null && absSpEdge >= 1.5
            ? quantSpSide === houseSpSide
              ? 'ALIGN'
              : 'CONFLICT'
            : null;

        const totEdge = mdlTot !== null && anchorTotLine !== null ? Number((mdlTot - anchorTotLine).toFixed(1)) : null;
        const quantTotSide: 'OVER' | 'UNDER' | null =
          totEdge !== null && Math.abs(totEdge) >= 0.5
            ? totEdge > 0
              ? 'OVER'
              : 'UNDER'
            : t90?.total_lean === 'OVER' || t90?.total_lean === 'UNDER'
            ? t90.total_lean
            : null;

        return (
          <div className="rounded-2xl border border-amber-500/35 bg-slate-900/95 p-4 sm:p-5 space-y-3.5 text-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  {lang === 'en'
                    ? '10,000-Game Simulation · Strength Gap'
                    : lang === 'zh'
                    ? '10,000 次比赛模拟 · 实力差距评估'
                    : 'Mô phỏng trận đấu 10.000 lần · Chênh lệch thực lực'}
                </div>
                <h4 className="mt-0.5 text-base sm:text-lg font-bold text-white">
                  {awayFull} @ {homeFull}
                </h4>
              </div>
              {alignsWithHouse === 'ALIGN' && (
                <span className="inline-flex items-center rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-300">
                  {lang === 'en'
                    ? 'Aligned with House Position'
                    : lang === 'zh'
                    ? '与庄家立场同向'
                    : 'Đồng thuận Phe Chị cái'}
                </span>
              )}
              {alignsWithHouse === 'CONFLICT' && (
                <span className="inline-flex items-center rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-200">
                  {lang === 'en'
                    ? 'Diverges from House Position'
                    : lang === 'zh'
                    ? '与庄家立场分歧'
                    : 'Ngược hướng Phe Chị cái'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Ô 1: Kèo chấp — trình bày 3 dòng trực diện */}
              <div className="rounded-xl border border-slate-800 bg-obsidian/75 p-3.5 space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {lang === 'en' ? 'Spread Projection' : lang === 'zh' ? '让分模拟' : 'Kèo chấp'}
                </div>
                <div className="text-sm sm:text-base font-extrabold text-white">
                  {marginTxt || (lang === 'vi' ? 'Chờ cập nhật' : 'Pending')}
                </div>
                {displaySpreadMarket && (
                  <div className="text-xs sm:text-sm text-slate-300">
                    {lang === 'en' ? 'Spread' : lang === 'zh' ? '盘口' : 'Kèo chấp'}:{' '}
                    <strong className="text-white">{displaySpreadMarket}</strong>
                  </div>
                )}
                {quantSpTeam && edgeHome !== null && (
                  <div
                    className={`pt-0.5 text-sm font-extrabold ${
                      absSpEdge >= 1.5 ? 'text-emerald-300' : 'text-slate-300'
                    }`}
                  >
                    →{' '}
                    {lang === 'en'
                      ? `${quantSpTeam} ${quantSpLine} has edge (+${absSpEdge.toFixed(1)} pts)`
                      : lang === 'zh'
                      ? `${quantSpTeam} ${quantSpLine} 具备优势 (+${absSpEdge.toFixed(1)} 分)`
                      : `${quantSpTeam} ${quantSpLine} có lợi thế (+${absSpEdge.toFixed(1)}đ)`}
                  </div>
                )}
                {t90?.spread_note && (
                  <p className="pt-1 text-xs leading-relaxed text-slate-400">{t90.spread_note}</p>
                )}
              </div>

              {/* Ô 2: Tài / Xỉu (T-90 Inactives & Thời tiết) */}
              <div className="rounded-xl border border-slate-800 bg-obsidian/75 p-3.5 space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {lang === 'en' ? 'Total Points (T-90 Update)' : lang === 'zh' ? '总分评估（赛前 90 分钟）' : 'Tổng điểm (Tài / Xỉu · Cập nhật T-90)'}
                </div>
                {mdlTot !== null || quantTotSide || t90?.total_note ? (
                  <>
                    {mdlTot !== null && (
                      <div className="text-sm sm:text-base font-extrabold text-white">
                        {lang === 'en' ? 'Projected total:' : lang === 'zh' ? '预计总分：' : 'Tổng dự kiến:'}{' '}
                        {mdlTot.toFixed(1)} {lang === 'en' ? 'pts' : lang === 'zh' ? '分' : 'điểm'}
                      </div>
                    )}
                    {anchorTotLine !== null && (
                      <div className="text-xs sm:text-sm text-slate-300">
                        {lang === 'en' ? 'Market O/U' : lang === 'zh' ? '当前大小分' : 'Mốc Tài / Xỉu'}:{' '}
                        <strong className="text-white">{anchorTotLine}</strong>
                      </div>
                    )}
                    {quantTotSide && (
                      <div className="pt-0.5 text-sm font-extrabold text-sky-300">
                        →{' '}
                        {lang === 'en'
                          ? `${quantTotSide === 'OVER' ? 'Over' : 'Under'}${anchorTotLine !== null ? ` ${anchorTotLine}` : ''} has edge${totEdge !== null ? ` (+${Math.abs(totEdge).toFixed(1)} pts)` : ''}`
                          : lang === 'zh'
                          ? `${quantTotSide === 'OVER' ? '大分' : '小分'}${anchorTotLine !== null ? ` ${anchorTotLine}` : ''} 具备优势${totEdge !== null ? ` (+${Math.abs(totEdge).toFixed(1)} 分)` : ''}`
                          : `${quantTotSide === 'OVER' ? 'Tài' : 'Xỉu'}${anchorTotLine !== null ? ` ${anchorTotLine}` : ''} có lợi thế${totEdge !== null ? ` (+${Math.abs(totEdge).toFixed(1)}đ)` : ''}`}
                      </div>
                    )}
                    {t90?.total_note && (
                      <p className="pt-1 text-xs leading-relaxed text-slate-300">{t90.total_note}</p>
                    )}
                    {(t90?.qb_matchup || t90?.weather) && (
                      <div className="pt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400">
                        {t90.qb_matchup && <span>QB: {t90.qb_matchup}</span>}
                        {t90.weather && <span>Thời tiết: {t90.weather}</span>}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-xs leading-relaxed text-slate-400">
                    {lang === 'en'
                      ? 'Pending T-90 Inactives & weather update before kickoff.'
                      : lang === 'zh'
                      ? '等待赛前 90 分钟伤停名单与天气更新。'
                      : 'Chờ cập nhật mốc T-90 (danh sách Inactives & thời tiết sát giờ).'}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

function SummaryTile({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: 'gold' | 'emerald' | 'rose';
}) {
  const valCls =
    accent === 'gold'
      ? 'text-goldSoft'
      : accent === 'emerald'
      ? 'text-emerald-300'
      : accent === 'rose'
      ? 'text-rose-300'
      : 'text-white';
  return (
    <div className="rounded-xl border border-slate-800 bg-obsidian/70 p-3">
      <div className="text-[11px] font-semibold text-slate-400 sm:text-xs">{label}</div>
      <div className={`mt-1 text-base font-bold sm:text-lg ${valCls}`}>{value}</div>
      {sub ? (
        <div className="mt-0.5 truncate text-[11px] text-slate-400 sm:text-xs" title={sub}>
          {sub}
        </div>
      ) : null}
    </div>
  );
}

function DualForceBar({ leftPct, muted = false }: { leftPct: number | null; muted?: boolean }) {
  const pct = leftPct !== null ? Math.max(4, Math.min(96, Math.round(leftPct))) : 50;
  return (
    <div className="relative flex h-2.5 w-full items-center gap-1 overflow-visible">
      <div
        style={{ width: `${pct}%` }}
        className={`h-full rounded-l-full ${muted ? 'bg-sky-400/85' : 'bg-sky-400'}`}
      />
      <div
        style={{ width: `${100 - pct}%` }}
        className={`h-full rounded-r-full ${muted ? 'bg-orange-400/85' : 'bg-amber-500'}`}
      />
      <span className="pointer-events-none absolute left-1/2 top-[-2px] bottom-[-2px] w-[1px] bg-slate-500/80" />
    </div>
  );
}

function DualForceSplitsBlock({
  title,
  leftLabel,
  rightLabel,
  betsPct,
  moneyPct,
  lang,
}: {
  title: string;
  leftLabel: string;
  rightLabel: string;
  betsPct: number | null;
  moneyPct: number | null;
  lang: Lang;
}) {
  return (
    <div className="space-y-2">
      <div className="truncate text-xs font-bold text-slate-100 sm:text-sm">{title}</div>

      <div className="space-y-1">
        <div className="flex justify-between gap-2 text-[11px]">
          <span className="truncate text-sky-200">
            {lang === 'vi' ? 'Vé' : 'Bets'} · {leftLabel}{' '}
            {betsPct !== null ? `${Math.round(betsPct)}%` : '—'}
          </span>
          <span className="shrink-0 text-amber-200">
            {betsPct !== null ? `${100 - Math.round(betsPct)}%` : '—'} {rightLabel}
          </span>
        </div>
        <DualForceBar leftPct={betsPct} muted />
      </div>

      <div className="space-y-1">
        <div className="flex justify-between gap-2 text-[11px] font-semibold">
          <span className="truncate text-sky-300">
            {lang === 'vi' ? 'Tiền' : 'Money'} · {leftLabel}{' '}
            {moneyPct !== null ? `${Math.round(moneyPct)}%` : '—'}
          </span>
          <span className="shrink-0 text-amber-300">
            {moneyPct !== null ? `${100 - Math.round(moneyPct)}%` : '—'} {rightLabel}
          </span>
        </div>
        <DualForceBar leftPct={moneyPct} />
      </div>
    </div>
  );
}
