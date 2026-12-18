'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { BookMapRow, MatchRow } from '@/lib/supabase';
import { tr, type Lang } from '@/lib/i18n';
import { TreemapBoard, type BookMapItem } from './TreemapBoard';
import { BookMapDetail } from './BookMapDetail';

interface Props {
  matches: MatchRow[];
  bookMaps: BookMapRow[];
  selectedKey: string | null;
  onSelectKey: (key: string) => void;
  paywallEnabled: boolean;
  isLoggedIn: boolean;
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
  onOpenAuth,
  serverNowIso,
  lang,
}: Props) {
  const detailRef = useRef<HTMLDivElement | null>(null);

  const items: BookMapItem[] = useMemo(() => {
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

  const activeItem = useMemo(() => {
    if (items.length === 0) return null;
    if (selectedKey) {
      const found = items.find((it) => it.match.match_key === selectedKey);
      if (found) return found;
    }
    const firstUnlocked = items.find((it) => !it.bookMap.is_locked);
    return firstUnlocked || items[0];
  }, [items, selectedKey]);

  useEffect(() => {
    if (!selectedKey && items.length > 0) {
      onSelectKey(items[0].match.match_key);
    }
  }, [selectedKey, items, onSelectKey]);

  const handleSelectFromMap = (key: string) => {
    onSelectKey(key);
    setTimeout(() => {
      detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-panel/70 px-6 py-12 text-center">
        <p className="text-base font-semibold text-silver">{tr(lang, 'bmEmpty')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <TreemapBoard
        items={items}
        selectedKey={activeItem?.match.match_key || null}
        onSelect={handleSelectFromMap}
        serverNowIso={serverNowIso}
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
            onOpenAuth={onOpenAuth}
            lang={lang}
          />
        </div>
      )}
    </div>
  );
}
