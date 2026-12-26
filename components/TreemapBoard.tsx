'use client';

import { useMemo, useState, type CSSProperties } from 'react';
import type { BookMapRow, MatchRow, Sport } from '@/lib/supabase';
import { computeTreemap } from '@/lib/treemap';
import { formatSignedUsd, formatUsd } from '@/lib/format';
import { expandBettingText, formatTeamFull, formatTeamShort } from '@/lib/teams';
import { tr, translateDynamicText, type Lang } from '@/lib/i18n';
import { buildSoccerLeagueOptions, normalizeSoccerLeague } from '@/lib/soccerLeagues';

export interface BookMapItem {
  match: MatchRow;
  bookMap: BookMapRow;
}

export type TimeScope = 'LIVE' | 'ALL24H';

interface Props {
  items: BookMapItem[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  timeScope: TimeScope;
  onTimeScopeChange: (scope: TimeScope) => void;
  lang: Lang;
}

type MapMode = 'EXPOSURE' | 'STAKE';
type SportScope = 'ALL' | Sport;

function tileBgStyle(item: BookMapItem, mode: MapMode): CSSProperties {
  if (item.bookMap.is_locked) {
    return {
      backgroundColor: '#131B2B',
      borderColor: 'rgba(148, 163, 184, 0.25)',
    };
  }
  const sum = item.bookMap.summary || {};
  if (mode === 'STAKE') {
    return {
      backgroundColor: '#162338',
      borderColor: 'rgba(212, 175, 55, 0.35)',
    };
  }
  const ev = sum.expected_pl;
  const winPct = sum.book_win_pct;
  const diag = sum.diag_status;

  if (diag === 'CONFLICT') return { backgroundColor: '#5C2329', borderColor: '#B91C1C' };
  if (diag === 'AGREE') return { backgroundColor: '#145335', borderColor: '#22C55E' };
  if (ev !== undefined && ev !== null) {
    if (ev > 5000) return { backgroundColor: '#155E3B', borderColor: '#22C55E' };
    if (ev > 0) return { backgroundColor: '#1E4A39', borderColor: '#34D399' };
    if (ev < -5000) return { backgroundColor: '#7A1F28', borderColor: '#EF4444' };
    if (ev < 0) return { backgroundColor: '#56262E', borderColor: '#F87171' };
  }
  if (winPct !== undefined && winPct !== null) {
    if (winPct >= 55) return { backgroundColor: '#155E3B', borderColor: '#22C55E' };
    if (winPct <= 45) return { backgroundColor: '#7A1F28', borderColor: '#EF4444' };
  }
  return { backgroundColor: '#263042', borderColor: '#475569' };
}

export function TreemapBoard({
  items,
  selectedKey,
  onSelect,
  timeScope,
  onTimeScopeChange,
  lang,
}: Props) {
  const [scope, setScope] = useState<SportScope>('ALL');
  const [soccerLeague, setSoccerLeague] = useState<string>('ALL');
  const [mode, setMode] = useState<MapMode>('EXPOSURE');

  const timeFiltered = items;

  const soccerLeagueOptions = useMemo(
    () =>
      buildSoccerLeagueOptions(
        timeFiltered.filter((it) => it.bookMap.sport === 'SOCCER').map((it) => it.match.league)
      ),
    [timeFiltered]
  );

  const scoped = useMemo(() => {
    return timeFiltered.filter((it) => {
      if (scope !== 'ALL' && it.bookMap.sport !== scope) return false;
      if (
        it.bookMap.sport === 'SOCCER' &&
        soccerLeague !== 'ALL' &&
        normalizeSoccerLeague(it.match.league) !== soccerLeague
      ) {
        return false;
      }
      return true;
    });
  }, [timeFiltered, scope, soccerLeague]);

  const groups = useMemo(() => {
    const order: Sport[] = ['NBA', 'NFL', 'SOCCER'];
    return order
      .map((sp) => {
        const list = scoped.filter((it) => it.bookMap.sport === sp);
        const totalStake = list.reduce((a, x) => a + (Number(x.bookMap.total_stake_usd) || 0), 0);
        const totalEv = list.reduce((a, x) => a + (Number(x.bookMap.summary?.expected_pl) || 0), 0);
        return { sport: sp, list, totalStake, totalEv };
      })
      .filter((g) => g.list.length > 0);
  }, [scoped]);

  return (
    <div className="space-y-4 rounded-2xl border border-slate-800 bg-panel/90 p-3.5 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white sm:text-xl">
            {tr(lang, 'bmTitle')}
          </h2>
          <p className="text-xs text-slate-400 sm:text-sm">
            {tr(lang, 'bmSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Live vs Last 24h switch */}
          <div className="inline-flex rounded-xl border border-slate-700 bg-obsidian p-1 text-xs">
            <button
              type="button"
              onClick={() => onTimeScopeChange('LIVE')}
              className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                timeScope === 'LIVE' ? 'bg-slate-200 text-slate-950' : 'text-slate-300'
              }`}
            >
              {tr(lang, 'bmScopeLive')}
            </button>
            <button
              type="button"
              onClick={() => onTimeScopeChange('ALL24H')}
              className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                timeScope === 'ALL24H' ? 'bg-slate-200 text-slate-950' : 'text-slate-300'
              }`}
            >
              {tr(lang, 'bmScope24h')}
            </button>
          </div>

          {/* Exposure vs Liquidity switch */}
          <div className="inline-flex rounded-xl border border-slate-700 bg-obsidian p-1 text-xs">
            <button
              type="button"
              onClick={() => setMode('EXPOSURE')}
              className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                mode === 'EXPOSURE' ? 'bg-gold/20 text-goldSoft' : 'text-slate-300 hover:text-white'
              }`}
            >
              {tr(lang, 'bmModeEv')}
            </button>
            <button
              type="button"
              onClick={() => setMode('STAKE')}
              className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                mode === 'STAKE' ? 'bg-gold/20 text-goldSoft' : 'text-slate-300 hover:text-white'
              }`}
            >
              {tr(lang, 'bmModeStake')}
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          ['ALL', `${tr(lang, 'filterAll')} (${timeFiltered.length})`],
          ['NBA', `🏀 NBA (${timeFiltered.filter((x) => x.bookMap.sport === 'NBA').length})`],
          ['NFL', `🏈 NFL (${timeFiltered.filter((x) => x.bookMap.sport === 'NFL').length})`],
          ['SOCCER', `⚽ ${tr(lang, 'filterSoccer')} (${timeFiltered.filter((x) => x.bookMap.sport === 'SOCCER').length})`],
        ] as [SportScope, string][]).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setScope(k);
              if (k !== 'SOCCER' && k !== 'ALL') setSoccerLeague('ALL');
            }}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
              scope === k
                ? 'border-gold/60 bg-gold/15 text-goldSoft'
                : 'border-slate-700 bg-panelSoft/70 text-silver hover:border-slate-500'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {(scope === 'SOCCER' || scope === 'ALL') && soccerLeagueOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
            ⚽ Giải đấu:
          </span>
          <button
            type="button"
            onClick={() => setSoccerLeague('ALL')}
            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
              soccerLeague === 'ALL'
                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                : 'border-slate-700 bg-obsidian/70 text-slate-300 hover:border-slate-500'
            }`}
          >
            Tất cả giải
          </button>
          {soccerLeagueOptions.map((lg) => (
            <button
              key={lg.key}
              type="button"
              onClick={() => {
                setScope('SOCCER');
                setSoccerLeague(lg.key);
              }}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                soccerLeague === lg.key
                  ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-obsidian/70 text-slate-300 hover:border-slate-500'
              }`}
            >
              {lg.label} ({lg.count})
            </button>
          ))}
        </div>
      )}

      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 bg-obsidian/60 px-6 py-10 text-center text-sm text-slate-400">
          {tr(lang, 'bmEmpty')}
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((grp) => {
            const maxStake = Math.max(
              1,
              ...grp.list.map((x) => Number(x.bookMap.total_stake_usd) || 0)
            );
            const rects = computeTreemap(
              grp.list.map((it) => ({
                id: it.match.match_key,
                value: Math.max(maxStake * 0.18, Number(it.bookMap.total_stake_usd) || 1000),
                data: it,
              })),
              100,
              100
            );
            const containerHeight =
              grp.list.length <= 2 ? 210 : grp.list.length <= 6 ? 310 : 420;

            return (
              <div
                key={grp.sport}
                className="overflow-hidden rounded-xl border border-slate-800 bg-obsidian/80"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-panelSoft/70 px-3.5 py-2.5 text-xs font-bold sm:text-sm">
                  <span className="text-silver">
                    {grp.sport === 'SOCCER' ? tr(lang, 'filterSoccer') : grp.sport} · {grp.list.length} {tr(lang, 'matchesUnit')}
                  </span>
                  <span className="text-goldSoft">
                    {tr(lang, 'bmLiquidity')}: {formatUsd(grp.totalStake)}
                    {grp.totalEv !== 0 ? ` · EV ${formatSignedUsd(grp.totalEv)}` : ''}
                  </span>
                </div>

                <div className="relative w-full" style={{ height: containerHeight }}>
                  {rects.map((rect) => {
                    const it = rect.data;
                    const isSelected = selectedKey === it.match.match_key;
                    const isSoccer = it.bookMap.sport === 'SOCCER';
                    const compact = rect.w < 26 || rect.h < 28;
                    const homeTxt = compact
                      ? formatTeamShort(it.bookMap.sport, it.match.home_team)
                      : formatTeamFull(it.bookMap.sport, it.match.home_team);
                    const awayTxt = compact
                      ? formatTeamShort(it.bookMap.sport, it.match.away_team)
                      : formatTeamFull(it.bookMap.sport, it.match.away_team);
                    const title = isSoccer ? `${homeTxt} vs ${awayTxt}` : `${awayTxt} @ ${homeTxt}`;

                    const isLockedTile = Boolean(it.bookMap.is_locked);
                    const ev = it.bookMap.summary?.expected_pl;
                    const primaryNum = isLockedTile
                      ? `🔒 ${formatUsd(it.bookMap.total_stake_usd)}`
                      : mode === 'STAKE' || ev === undefined || ev === null
                      ? formatUsd(it.bookMap.total_stake_usd)
                      : formatSignedUsd(ev);

                    const subText = isLockedTile
                      ? tr(lang, 'badgeVipOnly')
                      : it.bookMap.is_public
                      ? `★ ${tr(lang, 'badgePublicFree')} · ${formatUsd(it.bookMap.total_stake_usd)}`
                      : mode === 'EXPOSURE'
                      ? `${tr(lang, 'bmLiquidity')} ${formatUsd(it.bookMap.total_stake_usd)}`
                      : translateDynamicText(
                          lang,
                          expandBettingText(
                            it.bookMap.summary?.vegas_needs || it.bookMap.summary?.diag_status || '',
                            it.bookMap.sport,
                            it.match.home_team,
                            it.match.away_team
                          )
                        );

                    return (
                      <button
                        key={rect.id}
                        type="button"
                        onClick={() => onSelect(it.match.match_key)}
                        style={{
                          left: `${rect.x}%`,
                          top: `${rect.y}%`,
                          width: `${rect.w}%`,
                          height: `${rect.h}%`,
                          ...tileBgStyle(it, mode),
                        }}
                        className={`group absolute flex flex-col items-center justify-center overflow-hidden border p-1.5 text-center transition hover:z-10 hover:brightness-110 ${
                          isSelected ? 'z-20 ring-2 ring-inset ring-goldSoft brightness-110' : ''
                        }`}
                      >
                        <div
                          className={`line-clamp-2 font-bold leading-tight text-white drop-shadow ${
                            compact ? 'text-xs' : 'text-sm sm:text-base'
                          }`}
                        >
                          {title}
                        </div>
                        <div
                          className={`mt-1 font-extrabold text-white/95 ${
                            compact ? 'text-xs' : 'text-base sm:text-lg'
                          }`}
                        >
                          {primaryNum}
                        </div>
                        {!compact && subText && (
                          <div className="mt-0.5 max-w-full truncate text-xs text-white/80">
                            {subText}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
