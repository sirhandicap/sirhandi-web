'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Lock,
  Layers,
  TrendingUp,
} from 'lucide-react';
import type { BookMapRow, MatchRow } from '@/lib/supabase';
import {
  formatDecimal,
  formatKickoffVN,
  formatProbBadge,
  formatSigned,
  formatSignedUsd,
  formatUsd,
  parsePctNumber,
} from '@/lib/format';
import { expandBettingText, formatTeamFull, formatTeamShort } from '@/lib/teams';
import { MatrixHeatmap } from './MatrixHeatmap';
import { downloadMatchBookMapCard } from '@/lib/exportCard';

interface Props {
  match: MatchRow;
  bookMap: BookMapRow;
  paywallEnabled: boolean;
}

export function BookMapDetail({ match, bookMap, paywallEnabled }: Props) {
  const hasStatic = Boolean(bookMap.matrix_2d?.static_grid);
  const [matrixMode, setMatrixMode] = useState<'static' | 'dynamic'>(
    hasStatic ? 'static' : 'dynamic'
  );
  const [exporting, setExporting] = useState(false);

  const isSoccer = bookMap.sport === 'SOCCER';
  const sum = bookMap.summary || {};
  const t = match.teaser_data || {};
  const v = match.vip_data;
  const dyn = bookMap.matrix_2d?.dynamic || bookMap.matrix_2d;

  const homeFull = formatTeamFull(bookMap.sport, match.home_team);
  const awayFull = formatTeamFull(bookMap.sport, match.away_team);
  const matchupTitle = isSoccer
    ? `${homeFull} vs ${awayFull}`
    : `${awayFull} @ ${homeFull}`;

  const favCode = dyn?.fav_team || match.home_team;
  const dogCode = dyn?.dog_team || (favCode === match.home_team ? match.away_team : match.home_team);
  const favShort = formatTeamShort(bookMap.sport, favCode);
  const dogShort = formatTeamShort(bookMap.sport, dogCode);
  const homeShort = formatTeamShort(bookMap.sport, match.home_team);
  const awayShort = formatTeamShort(bookMap.sport, match.away_team);

  const cleanOutcomeLabel = (raw?: string | null) => {
    const base = expandBettingText(raw, bookMap.sport, match.home_team, match.away_team);
    if (isSoccer) return base;
    return base
      .replace(/Cửa trên/g, favShort)
      .replace(/Cửa dưới/g, dogShort)
      .replace(/^Chủ\b/g, homeShort)
      .replace(/^Khách\b/g, awayShort);
  };

  const bestLabelRaw = sum.best_label || dyn?.best?.label || bookMap.matrix_2d?.static_grid?.best?.label;
  const bestLabel = cleanOutcomeLabel(bestLabelRaw);
  const bestPl = sum.best_pl ?? dyn?.best?.ev_pl ?? bookMap.matrix_2d?.static_grid?.best?.ev_pl ?? null;
  const bestProb = sum.best_prob ?? dyn?.best?.prob ?? bookMap.matrix_2d?.static_grid?.best?.prob ?? null;

  const worstLabelRaw = sum.worst_label || dyn?.worst?.label || bookMap.matrix_2d?.static_grid?.worst?.label;
  const worstLabel = cleanOutcomeLabel(worstLabelRaw);
  const worstPl = sum.worst_pl ?? dyn?.worst?.ev_pl ?? bookMap.matrix_2d?.static_grid?.worst?.ev_pl ?? null;
  const worstProb = sum.worst_prob ?? dyn?.worst?.prob ?? bookMap.matrix_2d?.static_grid?.worst?.prob ?? null;

  const vegasNeedsDisplay = expandBettingText(
    sum.vegas_needs || sum.diag_note || 'Cân bằng',
    bookMap.sport,
    match.home_team,
    match.away_team
  );

  const spdBets = parsePctNumber(sum.spd_bets_home_pct ?? v?.spd_bets_home);
  const spdMoney = parsePctNumber(sum.spd_money_home_pct ?? v?.spd_money_home);
  const totBets = parsePctNumber(sum.tot_bets_over_pct ?? v?.tot_bets_over);
  const totMoney = parsePctNumber(sum.tot_money_over_pct ?? v?.tot_money_over);

  // Soccer: ưu tiên 1xBet, nếu trống thì lấy Pinnacle (không ghi tên nhà cái)
  const refSoccerOdds =
    t.odds_1x ||
    t.odds_pin ||
    (sum.pin_h && sum.pin_x && sum.pin_a
      ? { h: sum.pin_h, d: sum.pin_x, a: sum.pin_a }
      : null);
  const refO25Pct = v?.o25_implied_1x ?? v?.o25_implied_pin ?? null;

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadMatchBookMapCard(
        match,
        bookMap,
        isSoccer ? 'soccer' : matrixMode
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5 rounded-2xl border border-gold/30 bg-panel/95 p-4 sm:p-6 shadow-xl shadow-black/40">
      {/* Top Teaser Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 sm:text-sm">
            <span className="rounded-md bg-gold/15 px-2.5 py-0.5 font-semibold text-goldSoft">
              {bookMap.sport === 'SOCCER' ? 'Bóng đá' : bookMap.sport}
            </span>
            {match.league && match.league !== bookMap.sport && (
              <span className="text-silver font-medium">{match.league}</span>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {formatKickoffVN(match.kickoff_at)} +07
            </span>
          </div>
          <h3 className="mt-2 text-xl font-bold text-white sm:text-2xl">
            {matchupTitle}
          </h3>
        </div>

        <button
          type="button"
          onClick={handleExport}
          disabled={exporting}
          className="inline-flex items-center gap-2 rounded-xl border border-gold/50 bg-gold/15 px-4 py-2 text-sm font-semibold text-goldSoft transition hover:bg-gold/25 disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          {exporting ? 'Đang tạo ảnh...' : 'Tải ảnh Card (PNG)'}
        </button>
      </div>

      {/* Teaser Intelligence Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryTile
          label="Vegas Needs"
          value={paywallEnabled && !v ? '🔒 Mở khóa VIP' : vegasNeedsDisplay}
          accent="gold"
          sub={`Tổng tiền đếm: ${formatUsd(bookMap.total_stake_usd)}`}
        />
        <SummaryTile
          label="Biến động Line"
          value={
            isSoccer
              ? sum.pin_ah_line != null
                ? `Handicap ${formatSigned(sum.pin_ah_line)} · Total ${sum.pin_tot_line ?? '—'}`
                : refSoccerOdds
                ? `1X2: ${formatDecimal(refSoccerOdds.h)} - ${formatDecimal(refSoccerOdds.d)} - ${formatDecimal(refSoccerOdds.a)}`
                : '—'
              : t.spd_now != null
              ? `Spread ${t.spd_open != null ? `${t.spd_open}→` : ''}${t.spd_now} · Total ${t.tot_open != null ? `${t.tot_open}→` : ''}${t.tot_now ?? '—'}`
              : '—'
          }
          sub={
            expandBettingText(
              t.splits_flag || t.agreement || 'Theo dõi thị trường',
              bookMap.sport,
              match.home_team,
              match.away_team
            )
          }
        />
        <SummaryTile
          label="Kịch bản tốt nhất (Nhà cái lời nhất)"
          value={bestPl !== null ? formatSignedUsd(bestPl) : '—'}
          accent="emerald"
          sub={bestLabel ? `${bestLabel}${bestProb != null ? ` (${formatProbBadge(bestProb)})` : ''}` : '—'}
        />
        <SummaryTile
          label="Kịch bản tệ nhất (Nhà cái lỗ nhất)"
          value={worstPl !== null ? formatSignedUsd(worstPl) : '—'}
          accent="rose"
          sub={worstLabel ? `${worstLabel}${worstProb != null ? ` (${formatProbBadge(worstProb)})` : ''}` : '—'}
        />
      </div>

      {/* Bookmaker Risk Bar (US) or Soccer Diagnosis Banner */}
      {!isSoccer && sum.book_win_pct != null && sum.book_loss_pct != null && (
        <div className="rounded-xl border border-slate-800 bg-obsidian/70 p-3.5">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold sm:text-sm">
            <span className="text-rose-300">
              Vegas lỗ: {Math.round(sum.book_loss_pct)}%
            </span>
            <span className="text-slate-300">
              Expected P/L:{' '}
              <strong className={Number(sum.expected_pl) >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {formatSignedUsd(sum.expected_pl)}
              </strong>
            </span>
            <span className="text-emerald-300">
              Vegas lời: {Math.round(sum.book_win_pct)}%
            </span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              style={{ width: `${Math.min(100, Math.max(0, sum.book_loss_pct))}%` }}
              className="bg-gradient-to-r from-rose-600 to-rose-400"
            />
            <div
              style={{ width: `${Math.min(100, Math.max(0, sum.book_win_pct))}%` }}
              className="bg-gradient-to-r from-emerald-500 to-emerald-400"
            />
          </div>
        </div>
      )}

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
                ? 'Đồng thuận đa sàn'
                : sum.diag_status === 'CONFLICT'
                ? 'Lệch pha giữa các sàn'
                : sum.diag_status === 'DEEP'
                ? 'Kèo chấp sâu'
                : 'Tham khảo 1 sàn'}
              :
            </strong>{' '}
            {sum.diag_note}
          </div>
        </div>
      )}

      {/* 2D Scenario Heatmap */}
      <div className="rounded-xl border border-slate-800 bg-obsidian/60 p-3.5 sm:p-4">
        <MatrixHeatmap
          match={match}
          bookMap={bookMap}
          viewMode={matrixMode}
          onViewModeChange={setMatrixMode}
        />
      </div>

      {/* Multi-Venue Breakdown + Betting Splits */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-obsidian/60 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-bold text-silver">
            <Layers className="h-4 w-4 text-goldSoft" />
            Phân rã thanh khoản thị trường
          </div>
          {bookMap.venues && bookMap.venues.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-800 text-xs text-slate-400">
                    <th className="py-2 pr-2">Nguồn thanh khoản</th>
                    <th className="py-2 px-2 text-right">Khối lượng</th>
                    {isSoccer && <th className="py-2 pl-2 text-right">P/L 1 / X / 2</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {bookMap.venues.map((vn) => (
                    <tr key={vn.name}>
                      <td className="py-2.5 pr-2 font-medium text-slate-100">{vn.name}</td>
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
            <p className="text-sm text-slate-400">Chưa có chi tiết thanh khoản cho trận này.</p>
          )}

          {isSoccer && refSoccerOdds && (
            <div className="mt-3 border-t border-slate-800 pt-3 text-sm text-slate-300">
              • <strong>Tỷ lệ 1X2 tham khảo:</strong>{' '}
              {formatDecimal(refSoccerOdds.h)} – {formatDecimal(refSoccerOdds.d)} –{' '}
              {formatDecimal(refSoccerOdds.a)}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-obsidian/60 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-bold text-silver">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            {isSoccer ? 'Thông số Tài/Xỉu & Dòng tiền' : 'Betting Splits (% Vé vs % Tiền)'}
          </div>

          {!isSoccer ? (
            <div className="space-y-4">
              <SplitsBar
                title={`Spread (${homeFull} ${formatSigned(t.spd_now)})`}
                leftLabel={homeFull}
                rightLabel={awayFull}
                betsPct={spdBets}
                moneyPct={spdMoney}
              />
              <SplitsBar
                title={`Total (Mốc ${t.tot_now ?? '—'})`}
                leftLabel="Over"
                rightLabel="Under"
                betsPct={totBets}
                moneyPct={totMoney}
              />
              {t.poly_vol60 ? (
                <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200 sm:text-sm">
                  <strong>Polymarket Whale Flow:</strong> {t.poly_side || '—'} ·{' '}
                  {formatUsd(t.poly_vol60)} ({t.poly_wallets ?? 0} ví)
                  {t.poly_move ? ` · ${t.poly_move}` : ''}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2.5 text-sm text-slate-300">
              {paywallEnabled && !v ? (
                <div className="flex items-center gap-2 rounded-lg border border-gold/30 bg-gold/5 p-3 text-goldSoft">
                  <Lock className="h-4 w-4" />
                  Thông số Over 2.5 &amp; kèo chấp thuộc lớp VIP.
                </div>
              ) : (
                <>
                  <div>• <strong>Trạng thái đồng thuận:</strong> {t.agreement || '—'}</div>
                  <div>• <strong>Tỉ lệ Over 2.5:</strong> {refO25Pct != null ? `${refO25Pct}%` : '—'}</div>
                  {v?.soccer_eval ? (
                    <>
                      <div>• <strong>Đánh giá Over 2.5:</strong> <strong className="text-emerald-300">{v.soccer_eval.o25_label}</strong></div>
                      <div>• <strong>Asian Handicap:</strong> {v.soccer_eval.fair_ah} · {v.soccer_eval.ah_verdict}</div>
                    </>
                  ) : (
                    <div>• <strong>Thông số Over/Under &amp; Handicap:</strong> {v?.quant_ou || 'Chờ cập nhật'}</div>
                  )}
                  {t.poly_vol60 ? (
                    <div>• <strong>Polymarket 60 phút:</strong> {formatUsd(t.poly_vol60)} ({t.poly_wallets ?? 0} ví · Score {t.poly_score || '—'})</div>
                  ) : null}
                </>
              )}
            </div>
          )}
        </div>
      </div>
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
    <div className="rounded-xl border border-slate-800 bg-obsidian/70 p-3.5">
      <div className="text-xs font-semibold text-slate-400">{label}</div>
      <div className={`mt-1 text-base font-bold sm:text-lg ${valCls}`}>{value}</div>
      <div className="mt-0.5 truncate text-xs text-slate-400" title={sub}>
        {sub}
      </div>
    </div>
  );
}

function SplitsBar({
  title,
  leftLabel,
  rightLabel,
  betsPct,
  moneyPct,
}: {
  title: string;
  leftLabel: string;
  rightLabel: string;
  betsPct: number | null;
  moneyPct: number | null;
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
          <span className="truncate">% Vé: {leftLabel} {betsPct !== null ? `${Math.round(betsPct)}%` : '—'}</span>
          <span className="shrink-0">{rightLabel} {betsPct !== null ? `${100 - Math.round(betsPct)}%` : '—'}</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            style={{ width: `${betsPct ?? 50}%` }}
            className="h-full bg-sky-500/80"
          />
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex justify-between gap-2 text-xs text-slate-300">
          <span className="truncate">% Tiền: {leftLabel} {moneyPct !== null ? `${Math.round(moneyPct)}%` : '—'}</span>
          <span className="shrink-0">{rightLabel} {moneyPct !== null ? `${100 - Math.round(moneyPct)}%` : '—'}</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            style={{ width: `${moneyPct ?? 50}%` }}
            className="h-full bg-gold"
          />
        </div>
      </div>
    </div>
  );
}
