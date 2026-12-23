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
import type { BookMapMatrix2D, BookMapRow, BookMapSnapshot, MatchRow, SplitsDirectionSummary } from '@/lib/supabase';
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

  const spdBets = parsePctNumber(sum.spd_bets_home_pct ?? v?.spd_bets_home);
  const spdMoney = parsePctNumber(sum.spd_money_home_pct ?? v?.spd_money_home);
  const totBets = parsePctNumber(sum.tot_bets_over_pct ?? v?.tot_bets_over);
  const totMoney = parsePctNumber(sum.tot_money_over_pct ?? v?.tot_money_over);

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
        {!isLoggedIn && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gold px-5 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-goldSoft"
          >
            <Lock className="h-4 w-4" />
            {tr(lang, 'authLoginBtn')}
          </button>
        )}
      </div>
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

      {/* Row 1: Biến động kèo (tách lên trên để khung chụp điện thoại gom trọn Nhà cái muốn + P/L + Heatmap) */}
      <SummaryTile
        label={tr(lang, 'lineMovement')}
        value={
          isSoccer
            ? sum.pin_ah_line != null
              ? `Handicap ${formatSigned(sum.pin_ah_line)} · Total ${sum.pin_tot_line ?? '—'}`
              : isAdmin && refSoccerOdds
              ? `1X2: ${formatDecimal(refSoccerOdds.h)} - ${formatDecimal(refSoccerOdds.d)} - ${formatDecimal(refSoccerOdds.a)}`
              : '—'
            : t.spd_now != null
            ? lang === 'vi'
              ? `Kèo chấp ${t.spd_open != null ? `${t.spd_open}→` : ''}${t.spd_now} · Tài / Xỉu ${t.tot_open != null ? `${t.tot_open}→` : ''}${t.tot_now ?? '—'}`
              : `Spread ${t.spd_open != null ? `${t.spd_open}→` : ''}${t.spd_now} · Total ${t.tot_open != null ? `${t.tot_open}→` : ''}${t.tot_now ?? '—'}`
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

      {/* Row 2: Nhà cái muốn + Expected P/L nằm sát cụm Best/Worst & Heatmap */}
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

      {/* Row 3: Best Case & Worst Case side-by-side right above Heatmap */}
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
          <div className="mb-3 flex items-center gap-2 text-sm font-bold text-silver">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            {isSoccer ? tr(lang, 'soccerFlowTitle') : tr(lang, 'bettingSplitsTitle')}
          </div>

          {!isSoccer ? (
            <div className="space-y-4">
              <SplitsBar
                title={`${tr(lang, 'splitsSpreadPrefix')} (${homeFull} ${formatSigned(t.spd_now)})`}
                leftLabel={homeFull}
                rightLabel={awayFull}
                betsPct={spdBets}
                moneyPct={spdMoney}
                lang={lang}
              />
              <SplitsBar
                title={
                  t.tot_now !== undefined && t.tot_now !== null && t.tot_now !== ''
                    ? `${tr(lang, 'splitsTotalPrefix')} (${tr(lang, 'splitsLineWord')} ${t.tot_now})`
                    : tr(lang, 'splitsTotalPrefix')
                }
                leftLabel={
                  t.tot_now !== undefined && t.tot_now !== null && t.tot_now !== ''
                    ? `${tr(lang, 'splitsAboveWord')} ${t.tot_now}`
                    : tr(lang, 'splitsAboveWord')
                }
                rightLabel={
                  t.tot_now !== undefined && t.tot_now !== null && t.tot_now !== ''
                    ? `${tr(lang, 'splitsBelowWord')} ${t.tot_now}`
                    : tr(lang, 'splitsBelowWord')
                }
                betsPct={totBets}
                moneyPct={totMoney}
                lang={lang}
              />
              {sum.splits_direction && (
                <SplitsDirectionBox
                  direction={sum.splits_direction}
                  homeFull={homeFull}
                  awayFull={awayFull}
                  spdNow={t.spd_now}
                  totNow={t.tot_now}
                  isAdmin={isAdmin}
                  lang={lang}
                />
              )}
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

function SplitsBar({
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
  const gap =
    betsPct !== null && moneyPct !== null ? Math.round(moneyPct - betsPct) : null;
  const isSharp = gap !== null && Math.abs(gap) >= 10;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs sm:text-sm">
        <span className="font-semibold text-slate-200">{title}</span>
        {isSharp && gap !== null && (
          <span className="rounded bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-200">
            Sharp {gap > 0 ? leftLabel : rightLabel} (+{Math.abs(gap)}%)
          </span>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex justify-between gap-2 text-xs text-slate-400">
          <span className="truncate">
            {tr(lang, 'splitsPeopleLabel')}: {leftLabel}{' '}
            {betsPct !== null ? `(${Math.round(betsPct)}%)` : '—'}
          </span>
          <span className="shrink-0">
            {rightLabel} {betsPct !== null ? `(${100 - Math.round(betsPct)}%)` : '—'}
          </span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div style={{ width: `${betsPct ?? 50}%` }} className="h-full bg-sky-500/80" />
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex justify-between gap-2 text-xs text-slate-300">
          <span className="truncate">
            {tr(lang, 'splitsMoneyLabel')}: {leftLabel}{' '}
            {moneyPct !== null ? `(${Math.round(moneyPct)}%)` : '—'}
          </span>
          <span className="shrink-0">
            {rightLabel} {moneyPct !== null ? `(${100 - Math.round(moneyPct)}%)` : '—'}
          </span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div style={{ width: `${moneyPct ?? 50}%` }} className="h-full bg-gold" />
        </div>
      </div>
    </div>
  );
}

function SplitsDirectionBox({
  direction,
  homeFull,
  awayFull,
  spdNow,
  totNow,
  isAdmin,
  lang,
}: {
  direction: SplitsDirectionSummary;
  homeFull: string;
  awayFull: string;
  spdNow: number | string | null | undefined;
  totNow: number | string | null | undefined;
  isAdmin: boolean;
  lang: Lang;
}) {
  const spdNum = spdNow !== null && spdNow !== undefined && spdNow !== '' ? Number(spdNow) : NaN;
  const hasSpdNum = !Number.isNaN(spdNum);

  const spreadLabel = (() => {
    if (direction.spread_strength === 'CONFLICT') {
      return `Spread: ${tr(lang, 'flowDirConflict')}`;
    }
    if (!direction.spread_side) return null;
    if (direction.spread_side === 'HOME') {
      return hasSpdNum ? `${homeFull} ${formatSigned(spdNum)}` : homeFull;
    }
    return hasSpdNum ? `${awayFull} ${formatSigned(-spdNum)}` : awayFull;
  })();

  const totalConflictCode = String(
    (direction as unknown as Record<string, unknown>).total_conflict_code || ''
  ).toUpperCase();

  const totalLabel = (() => {
    if (direction.total_strength === 'CONFLICT') {
      if (totalConflictCode === 'BUY_DIP_OVER') {
        return lang === 'vi'
          ? 'Xung đột: Có tiền bắt đáy Tài'
          : lang === 'zh'
          ? '分歧：低位抄底大分'
          : 'Conflict: Over buy-back';
      }
      if (totalConflictCode === 'FADE_TOP_UNDER') {
        return lang === 'vi'
          ? 'Xung đột: Có tiền chặn đỉnh Xỉu'
          : lang === 'zh'
          ? '分歧：高位压制小分'
          : 'Conflict: Under fade-top';
      }
      return lang === 'vi'
        ? `Tổng điểm: ${tr(lang, 'flowDirConflict')}`
        : `Total: ${tr(lang, 'flowDirConflict')}`;
    }
    if (!direction.total_side) return null;
    const totStr = totNow !== null && totNow !== undefined && totNow !== '' ? ` ${totNow}` : '';
    if (direction.total_side === 'OVER') {
      return `${tr(lang, 'splitsAboveWord')}${totStr}`;
    }
    return `${tr(lang, 'splitsBelowWord')}${totStr}`;
  })();

  const hasSignal = Boolean(spreadLabel || totalLabel);

  const badgeCls = (st: SplitsDirectionSummary['spread_strength']) =>
    st === 'STRONG'
      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
      : st === 'CONFLICT'
      ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
      : 'border-gold/45 bg-gold/15 text-goldSoft';

  const strengthText = (st: SplitsDirectionSummary['spread_strength']) =>
    st === 'STRONG'
      ? tr(lang, 'flowDirStrong')
      : st === 'CONFLICT'
      ? tr(lang, 'flowDirConflict')
      : tr(lang, 'flowDirLean');

  return (
    <div
      className={`rounded-xl border px-3.5 py-3 ${
        hasSignal
          ? 'border-sky-500/45 bg-sky-500/10'
          : 'border-slate-700/80 bg-panelSoft/50'
      }`}
    >
      <div className="text-[11px] font-bold uppercase tracking-wide text-sky-300">
        {tr(lang, 'flowDirTitle')}
      </div>

      {hasSignal ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {spreadLabel && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-obsidian/90 px-2.5 py-1.5 text-xs font-bold text-white sm:text-sm">
              <span>{spreadLabel}</span>
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${badgeCls(
                  direction.spread_strength
                )}`}
              >
                {strengthText(direction.spread_strength)}
              </span>
            </span>
          )}
          {totalLabel && (
            direction.total_strength === 'CONFLICT' && totalConflictCode ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-1.5 text-xs font-bold text-amber-200 sm:text-sm">
                <span className="rounded border border-amber-500/45 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-100">
                  {lang === 'vi' ? 'Tài / Xỉu' : lang === 'zh' ? '总分' : 'Total'}
                </span>
                <span>{totalLabel}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-obsidian/90 px-2.5 py-1.5 text-xs font-bold text-white sm:text-sm">
                <span>{totalLabel}</span>
                {direction.total_strength !== 'CONFLICT' && (
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${badgeCls(
                      direction.total_strength
                    )}`}
                  >
                    {strengthText(direction.total_strength)}
                  </span>
                )}
              </span>
            )
          )}
        </div>
      ) : (
        <div className="mt-1.5 text-xs font-medium text-slate-400 sm:text-sm">
          {tr(lang, 'flowDirNeutral')}
        </div>
      )}

      {isAdmin && direction.admin_rules && direction.admin_rules.length > 0 && (
        <div className="mt-2 border-t border-slate-800/80 pt-1.5 text-[11px] text-amber-300/90">
          <strong>Admin Rules:</strong> {direction.admin_rules.join(' · ')}
        </div>
      )}
    </div>
  );
}
