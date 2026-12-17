'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { BookMapRow, MatchRow } from '@/lib/supabase';
import { TreemapBoard, type BookMapItem } from './TreemapBoard';
import { BookMapDetail } from './BookMapDetail';

interface Props {
  matches: MatchRow[];
  bookMaps: BookMapRow[];
  selectedKey: string | null;
  onSelectKey: (key: string) => void;
  paywallEnabled: boolean;
}

export function BookMapView({
  matches,
  bookMaps,
  selectedKey,
  onSelectKey,
  paywallEnabled,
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
    return items[0];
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
        <p className="text-base font-semibold text-silver">
          Chưa có dữ liệu Book Map trong Supabase
        </p>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
          Hãy cập nhật file Web_Sync_Hub.gs bản Phase 2 trong Apps Script rồi bấm Run hàm syncWebNow() để nạp đầy đủ Ma trận 2D và Bản đồ thị trường.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <TreemapBoard
        items={items}
        selectedKey={activeItem?.match.match_key || null}
        onSelect={handleSelectFromMap}
      />

      {activeItem && (
        <div ref={detailRef} className="scroll-mt-4">
          <BookMapDetail
            key={activeItem.match.match_key}
            match={activeItem.match}
            bookMap={activeItem.bookMap}
            paywallEnabled={paywallEnabled}
          />
        </div>
      )}
    </div>
  );
}
