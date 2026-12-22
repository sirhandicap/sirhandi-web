'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckSquare, Download, Images, Square, X } from 'lucide-react';
import type { BookMapRow, MatchRow, Sport } from '@/lib/supabase';
import { formatUsd } from '@/lib/format';
import { formatTeamShort } from '@/lib/teams';
import { tr, type Lang } from '@/lib/i18n';
import { downloadMatchBookMapCard } from '@/lib/exportCard';
import { TreemapBoard, type BookMapItem, type TimeScope } from './TreemapBoard';
import { BookMapDetail } from './BookMapDetail';

interface Props {
  matches: MatchRow[];
  bookMaps: BookMapRow[];
  selectedKey: string | null;
  onSelectKey: (key: string) => void;
  paywallEnabled: boolean;
  isLoggedIn: boolean;
  isAdmin: boolean;
  onOpenAuth: () => void;
  serverNowIso: string;
  lang: Lang;
}

export function BookMapView({
  matches,
  bookMaps,
  selectedKey,
  onSelectKey,
  paywallEnabled,
  isLoggedIn,
  isAdmin,
  onOpenAuth,
  serverNowIso,
  lang,
}: Props) {
  const detailRef = useRef<HTMLDivElement | null>(null);
  const [timeScope, setTimeScope] = useState<TimeScope>('LIVE');
  const [batchOpen, setBatchOpen] = useState(false);
  const [selectedBatch, setSelectedBatch] = useState<Record<string, boolean>>({});
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  const nowMs = useMemo(() => Date.parse(serverNowIso) || Date.now(), [serverNowIso]);

  const allItems: BookMapItem[] = useMemo(() => {
    const matchByKey = new Map(matches.map((m) => [m.match_key, m]));
    return bookMaps
      .map((bm) => {
        const match = matchByKey.get(bm.match_key);
        if (!match) return null;
        return { match, bookMap: bm };
      })
      .filter((x): x is BookMapItem => x !== null)
      .sort((a, b) => (b.bookMap.total_stake_usd || 0) - (a.bookMap.total_stake_usd || 0));
  }, [matches, bookMaps]);

  // Đồng bộ bộ lọc Sắp đá / Đang đá cho cả Treemap lẫn khung chi tiết (không mở mặc định trận đã đá/trống giờ)
  const items: BookMapItem[] = useMemo(() => {
    if (timeScope === 'ALL24H') return allItems;
    return allItems.filter((it) => {
      const koMs = it.match.kickoff_at ? Date.parse(it.match.kickoff_at) : NaN;
      return !Number.isNaN(koMs) && koMs >= nowMs - 3.5 * 3600000;
    });
  }, [allItems, timeScope, nowMs]);

  const activeItem = useMemo(() => {
    if (items.length === 0) return null;
    if (selectedKey) {
      const found = items.find((it) => it.match.match_key === selectedKey);
      if (found) return found;
    }
    const firstUnlocked = items.find((it) => !it.bookMap.is_locked);
    return firstUnlocked || items[0];
  }, [items, selectedKey]);

  // Hạn chế lưu trang / in PDF bằng phím tắt Ctrl+P, Ctrl+S với tài khoản không phải Admin
  useEffect(() => {
    if (isAdmin) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === 'p' || k === 's')) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAdmin]);

  useEffect(() => {
    if (items.length > 0) {
      const existsInScope = selectedKey && items.some((it) => it.match.match_key === selectedKey);
      if (!existsInScope) {
        const firstUnlocked = items.find((it) => !it.bookMap.is_locked);
        onSelectKey((firstUnlocked || items[0]).match.match_key);
      }
    }
  }, [selectedKey, items, onSelectKey]);

  const handleSelectFromMap = (key: string) => {
    onSelectKey(key);
    setTimeout(() => {
      detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const selectedItems = useMemo(
    () => items.filter((it) => selectedBatch[it.match.match_key]),
    [items, selectedBatch]
  );

  const toggleOne = (key: string) => {
    setSelectedBatch((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const selectBySport = (sp: 'ALL' | Sport) => {
    const next: Record<string, boolean> = {};
    for (const it of items) {
      if (sp === 'ALL' || it.bookMap.sport === sp) {
        next[it.match.match_key] = true;
      }
    }
    setSelectedBatch(next);
  };

  const runBatchExport = async () => {
    if (selectedItems.length === 0 || batchProgress) return;
    setBatchProgress({ done: 0, total: selectedItems.length });
    try {
      for (let i = 0; i < selectedItems.length; i++) {
        const it = selectedItems[i];
        const preSnap = it.bookMap.matrix_2d?.pregame_snapshot || null;
        const bmPayload: BookMapRow = preSnap
          ? {
              ...it.bookMap,
              total_stake_usd: preSnap.total_stake_usd,
              matrix_2d: {
                grid_4x4: preSnap.grid_4x4 ?? null,
                dynamic: preSnap.dynamic ?? null,
                static_grid: preSnap.static_grid ?? null,
                line: preSnap.line ?? null,
                pl: preSnap.pl ?? null,
                ou: preSnap.ou ?? null,
                dc_grid: preSnap.dc_grid ?? null,
              },
              summary: {
                ...it.bookMap.summary,
                ...preSnap.summary,
                splits_direction: it.bookMap.summary?.splits_direction ?? null,
              },
              updated_at: preSnap.captured_at || it.bookMap.updated_at,
            }
          : it.bookMap;

        await downloadMatchBookMapCard(
          it.match,
          bmPayload,
          it.bookMap.sport === 'SOCCER' ? 'soccer' : 'grid4x4',
          lang,
          'PREGAME'
        );
        setBatchProgress({ done: i + 1, total: selectedItems.length });
        if (i < selectedItems.length - 1) {
          await new Promise((res) => setTimeout(res, 380));
        }
      }
    } finally {
      setBatchProgress(null);
    }
  };

  if (allItems.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-panel/70 px-6 py-12 text-center">
        <p className="text-base font-semibold text-silver">{tr(lang, 'bmEmpty')}</p>
      </div>
    );
  }

  return (
    <div
      onContextMenu={isAdmin ? undefined : (e) => e.preventDefault()}
      onCopy={isAdmin ? undefined : (e) => e.preventDefault()}
      className={`space-y-5 ${isAdmin ? '' : 'select-none print:hidden'}`}
    >
      {/* Admin-only Batch PNG Export Bar */}
      {isAdmin && (
        <div className="rounded-2xl border border-gold/35 bg-panel/90 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setBatchOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-xl border border-gold/50 bg-gold/15 px-3.5 py-2 text-xs font-bold text-goldSoft transition hover:bg-gold/25 sm:text-sm"
            >
              <Images className="h-4 w-4" />
              {tr(lang, 'batchExportBtn')}
            </button>

            {batchOpen && (
              <button
                type="button"
                onClick={() => setBatchOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-panelSoft hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {batchOpen && (
            <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-silver sm:text-sm">
                  {tr(lang, 'batchExportTitle')}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => selectBySport('ALL')}
                    className="rounded-lg border border-slate-700 bg-obsidian px-2.5 py-1 font-semibold text-slate-200 hover:border-gold/50"
                  >
                    {tr(lang, 'batchSelectAll')} ({items.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => selectBySport('NBA')}
                    className="rounded-lg border border-slate-700 bg-obsidian px-2.5 py-1 font-semibold text-slate-200 hover:border-gold/50"
                  >
                    NBA
                  </button>
                  <button
                    type="button"
                    onClick={() => selectBySport('NFL')}
                    className="rounded-lg border border-slate-700 bg-obsidian px-2.5 py-1 font-semibold text-slate-200 hover:border-gold/50"
                  >
                    NFL
                  </button>
                  <button
                    type="button"
                    onClick={() => selectBySport('SOCCER')}
                    className="rounded-lg border border-slate-700 bg-obsidian px-2.5 py-1 font-semibold text-slate-200 hover:border-gold/50"
                  >
                    {tr(lang, 'filterSoccer')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedBatch({})}
                    className="rounded-lg border border-slate-700 bg-obsidian px-2.5 py-1 font-semibold text-slate-400 hover:text-white"
                  >
                    {tr(lang, 'batchClear')}
                  </button>
                </div>
              </div>

              <div className="grid max-h-60 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((it) => {
                  const key = it.match.match_key;
                  const checked = Boolean(selectedBatch[key]);
                  const homeS = formatTeamShort(it.bookMap.sport, it.match.home_team);
                  const awayS = formatTeamShort(it.bookMap.sport, it.match.away_team);
                  const label =
                    it.bookMap.sport === 'SOCCER' ? `${homeS} vs ${awayS}` : `${awayS} @ ${homeS}`;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleOne(key)}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                        checked
                          ? 'border-gold/60 bg-gold/15 text-white'
                          : 'border-slate-800 bg-obsidian/70 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {checked ? (
                          <CheckSquare className="h-4 w-4 shrink-0 text-goldSoft" />
                        ) : (
                          <Square className="h-4 w-4 shrink-0 text-slate-500" />
                        )}
                        <span className="truncate font-semibold">
                          [{it.bookMap.sport}] {label}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-400">
                        {formatUsd(it.bookMap.total_stake_usd)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-[11px] text-slate-400">{tr(lang, 'batchHint')}</p>
                <button
                  type="button"
                  disabled={selectedItems.length === 0 || Boolean(batchProgress)}
                  onClick={() => void runBatchExport()}
                  className="inline-flex items-center gap-2 rounded-xl bg-gold px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-goldSoft disabled:opacity-50 sm:text-sm"
                >
                  <Download className="h-4 w-4" />
                  {batchProgress
                    ? `${tr(lang, 'batchProgress')} ${batchProgress.done}/${batchProgress.total}...`
                    : `${tr(lang, 'batchStart')} (${selectedItems.length})`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <TreemapBoard
        items={items}
        selectedKey={activeItem?.match.match_key || null}
        onSelect={handleSelectFromMap}
        timeScope={timeScope}
        onTimeScopeChange={setTimeScope}
        lang={lang}
      />

      {activeItem && (
        <div ref={detailRef} className="scroll-mt-4">
          <BookMapDetail
            key={activeItem.match.match_key}
            match={activeItem.match}
            bookMap={activeItem.bookMap}
            paywallEnabled={paywallEnabled}
            isLoggedIn={isLoggedIn}
            isAdmin={isAdmin}
            serverNowIso={serverNowIso}
            onOpenAuth={onOpenAuth}
            lang={lang}
          />
        </div>
      )}
    </div>
  );
}
