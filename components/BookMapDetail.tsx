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

  const matchupTitle = isSoccer
    ? `${match.home_team} vs ${match.away_team}`
    : `${match.away_team} @ ${match.home_team}`;

  const bestLabel = sum.best_label || dyn?.best?.label || bookMap.matrix_2d?.static_grid?.best?.label;
  const bestPl = sum.best_pl ?? dyn?.best?.ev_pl ?? bookMap.matrix_2d?.static_grid?.best?.ev_pl ?? null;
  const bestProb = sum.best_prob ?? dyn?.best?.prob ?? bookMap.matrix_2d?.static_grid?.best?.prob ?? null;

  const worstLabel = sum.worst_label || dyn?.worst?.label || bookMap.matrix_2d?.static_grid?.worst?.label;
  const worstPl = sum.worst_pl ?? dyn?.worst?.ev_pl ?? bookMap.matrix_2d?.static_grid?.worst?.ev_pl ?? null;
  const worstProb = sum.worst_prob ?? dyn?.worst?.prob ?? bookMap.matrix_2d?.static_grid?.worst?.prob ?? null;

  const spdBets = parsePctNumber(sum.spd_bets_home_pct ?? v?.spd_bets_home);
  const spdMoney = parsePctNumber(sum.spd_money_home_pct ?? v?.spd_money_home);
  const totBets = parsePctNumber(sum.tot_bets_over_pct ?? v?.tot_bets_over);
  const totMoney = parsePctNumber(sum.tot_money_over_pct ?? v?.tot_money_over);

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
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="rounded-md bg-gold/15 px-2.5 py-1 font-semibold text-goldSoft">
              {bookMap.sport}
            </span>
            {match.league && <span className="text-silver font-medium">{match.league}</span>}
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
          value={
            paywallEnabled && !v
              ? '🔒 Mở khóa VIP'
              : sum.vegas_needs || sum.diag_note || 'Cân bằng'
          }
          accent="gold"
          sub={`Tổng tiền đếm: ${formatUsd(bookMap.total_stake_usd)}`}
        />
        <SummaryTile
          label="Biến động Line"
          value={
            isSoccer
              ? sum.pin_ah_line != null
                ? `AH ${formatSigned(sum.pin_ah_line)} · O/U ${sum.pin_tot_line ?? '—'}`
                : t.line_move || '—'
              : t.spd_now != null
              ? `Spd ${t.spd_open != null ? `${t.spd_open}→` : ''}${t.spd_now} | Tot ${t.tot_open != null ? `${t.tot_open}→` : ''}${t.tot_now ?? '—'}`
              : '—'
          }
          sub={t.splits_flag || t.agreement || 'Theo dõi thị trường'}
        />
        <SummaryTile
          label="Best Outcome (Nhà cái lời nhất)"
          value={bestPl !== null ? formatSignedUsd(bestPl) : '—'}
          accent="emerald"
          sub={bestLabel ? `${bestLabel}${bestProb != null ? ` (${formatProbBadge(bestProb)})` : ''}` : '—'}
        />
        <SummaryTile
          label="Worst Outcome (Nhà cái lỗ nhất)"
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
              Expected P/L: <strong className={Number(sum.expected_pl) >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{formatSignedUsd(sum.expected_pl)}</strong>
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
            <strong>{sum.diag_status === 'AGREE' ? 'ĐỒNG THUẬN ĐA SÀN' : sum.diag_status === 'CONFLICT' ? 'LỆCH PHA GIỮA CÁC SÀN' : sum.diag_status === 'DEEP' ? 'KÈO CHẤP SÂU' : 'THAM KHẢO 1 SÀN'}:</strong>{' '}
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
        {/* Venue Table */}
        <div className="rounded-xl border border-slate-800 bg-obsidian/60 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-silver">
            <Layers className="h-4 w-4 text-goldSoft" />
            Phân rã thanh khoản &amp; Nhà cái
          </div>
          {bookMap.venues && bookMap.venues.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-800 text-xs text-slate-400">
                    <th className="py-2 pr-2">Nguồn / Sàn</th>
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
            <p className="text-sm text-slate-400">Chưa có chi tiết từng sàn cho trận này.</p>
          )}

          {/* Pinnacle vs 1xBet Odds strip for Soccer */}
          {isSoccer && (t.odds_pin || t.odds_1x || sum.pin_h) && (
            <div className="mt-3 space-y-1.5 border-t border-slate-800 pt-3 text-sm text-slate-300">
              {(t.odds_pin || sum.pin_h) && (
                <div>
                  • <strong>Pinnacle 1X2:</strong>{' '}
                  {formatDecimal(t.odds_pin?.h ?? sum.pin_h)} –{' '}
                  {formatDecimal(t.odds_pin?.d ?? sum.pin_x)} –{' '}
                  {formatDecimal(t.odds_pin?.a ?? sum.pin_a)}
                </div>
              )}
              {t.odds_1x && (
                <div>
                  • <strong>1xBet 1X2:</strong>{' '}
                  {formatDecimal(t.odds_1x.h)} – {formatDecimal(t.odds_1x.d)} –{' '}
                  {formatDecimal(t.odds_1x.a)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Betting Splits Dual Bar OR Quant Snapshot */}
        <div className="rounded-xl border border-slate-800 bg-obsidian/60 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-silver">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            {isSoccer ? 'Tín hiệu dòng tiền & Quant' : 'Betting Splits (% Vé vs % Tiền)'}
          </div>

          {!isSoccer ? (
            <div className="space-y-4">
              <SplitsBar
                title={`Spread (${match.home_team} ${formatSigned(t.spd_now)})`}
                leftLabel={match.home_team}
                rightLabel={match.away_team}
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
                  Chỉ số Dixon-Coles O2.5 ẩn &amp; Quant O/U thuộc lớp VIP.
                </div>
              ) : (
                <>
                  <div>• <strong>Trạng thái đồng thuận:</strong> {t.agreement || '—'}</div>
                  <div>• <strong>O2.5 ẩn (Pin / 1x):</strong> {v?.o25_implied_pin != null ? `${v.o25_implied_pin}%` : '—'} / {v?.o25_implied_1x != null ? `${v.o25_implied_1x}%` : '—'}</div>
                  <div>• <strong>Quant O/U &amp; AH:</strong> {v?.quant_ou || '—'} · {v?.quant_ah || '—'}</div>
                  {t.poly_vol60 ? (
                    <div>• <strong>Polymarket 60p:</strong> {formatUsd(t.poly_vol60)} ({t.poly_wallets ?? 0} ví · Score {t.poly_score || '—'})</div>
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
      <div className="text-xs font-medium uppercase tracking-wider text-slate-400">{label}</div>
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
      <div className="flex items-center justify-between text-xs sm:text-sm">
        <span className="font-semibold text-slate-200">{title}</span>
        {isSharp && gap !== null && (
          <span className="rounded bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-200">
            Sharp {gap > 0 ? leftLabel : rightLabel} (+{Math.abs(gap)}%)
          </span>
        )}
      </div>

      {/* Bets row */}
      <div className="space-y-1">
        <div className="flex justify-between text-xs text-slate-400">
          <span>% Vé: {leftLabel} {betsPct !== null ? `${Math.round(betsPct)}%` : '—'}</span>
          <span>{rightLabel} {betsPct !== null ? `${100 - Math.round(betsPct)}%` : '—'}</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            style={{ width: `${betsPct ?? 50}%` }}
            className="h-full bg-sky-500/80"
          />
        </div>
      </div>

      {/* Money row */}
      <div className="space-y-1">
        <div className="flex justify-between text-xs text-slate-300">
          <span>% Tiền: {leftLabel} {moneyPct !== null ? `${Math.round(moneyPct)}%` : '—'}</span>
          <span>{rightLabel} {moneyPct !== null ? `${100 - Math.round(moneyPct)}%` : '—'}</span>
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
