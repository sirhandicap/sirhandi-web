'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { NbaModelCard, type PublicModelCardData } from '@/components/NbaModelCard';

interface QuesItem {
  player: string;
  team: string;
  if_in_min?: number;
  if_out_shift?: Record<string, number>;
  status?: 'IN' | 'OUT';
}

interface TacticalAnalysisInput {
  matchup?: string;
  home_case?: string;
  away_case?: string;
  over_case?: string;
  under_case?: string;
}

interface GameInput {
  match_key?: string;
  away: string;
  home: string;
  out?: string[];
  b2b?: string[];
  spread?: number[];
  total?: number[];
  ml?: [number, number];
  ques?: QuesItem[];
  ques_state?: Record<string, 'IN' | 'OUT'>;
  minutes: Record<string, Record<string, number>>;
  analysis?: TacticalAnalysisInput;
  note?: string;
  selected?: boolean;
}

interface SlatePayload {
  slate_date: string;
  games: GameInput[];
}

interface BranchNumbers {
  margin_home: number;
  model_spread: number;
  total: number;
  proj_home: number;
  proj_away: number;
  win_prob_home: number;
}

interface GameResult {
  match_key: string;
  away: string;
  home: string;
  date_et?: string;
  b2b?: string[];
  out_applied?: string[];
  ques_notes?: string[];
  ai_note?: string;
  rank_base?: BranchNumbers & { raw_margin_home?: number; raw_total?: number; source?: string };
  ai_exact?: {
    ai_raw: BranchNumbers;
    ai_p4_clean: BranchNumbers | null;
    ai_p4_full: BranchNumbers | null;
    applied_minutes?: Record<string, Record<string, number>>;
    raw_minute_sums?: Record<string, number>;
  } | null;
  public_model_card?: PublicModelCardData | null;
  model_card_saved?: boolean;
  model_card_msg?: string;
  diff_margin?: number | null;
  diff_total?: number | null;
  big_diff?: boolean;
  push_branch?: string;
  hub_pushed?: boolean;
  hub_msg?: string;
  warnings?: string[];
  elapsed_sec?: number;
  error?: string;
}

interface SimJobRow {
  id: string;
  slate_date: string;
  sport: string;
  status: 'queued' | 'running' | 'done' | 'error';
  push_branch: string;
  n_sims: number;
  input_payload: SlatePayload;
  results?: GameResult[] | null;
  summary?: {
    total_games?: number;
    ok_games?: number;
    error_games?: number;
    big_diff_count?: number;
    hub_pushed_count?: number;
    model_cards_saved_count?: number;
    data_label?: string;
    engine_lock_ok?: boolean;
    duration_sec?: number;
  } | null;
  error_text?: string | null;
  created_at: string;
  finished_at?: string | null;
}

const SAMPLE_JSON: SlatePayload = {
  slate_date: new Date().toISOString().slice(0, 10),
  games: [
    {
      match_key: 'NBA_SAMPLE_CHI_DAL',
      away: 'CHI',
      home: 'DAL',
      b2b: ['CHI'],
      spread: [-5.5],
      total: [227.5],
      out: ['Kyrie Irving', 'P.J. Washington', 'Dereck Lively II', 'Jalen Smith'],
      ques: [],
      minutes: {
        DAL: {
          'Cooper Flagg': 37,
          'Naji Marshall': 35,
          'Zaccharie Risacher': 33,
          'Daniel Gafford': 31,
          'Caleb Martin': 28,
          'Max Christie': 26,
          'Santi Aldama': 28,
          'Jaden Hardy': 22,
        },
        CHI: {
          'Norman Powell': 37,
          'Josh Giddey': 35,
          'Matas Buzelis': 34,
          'Isaac Okoro': 30,
          'Nic Claxton': 30,
          'Tre Jones': 26,
          'Patrick Williams': 24,
          'Buddy Hield': 24,
        },
      },
      analysis: {
        matchup: 'Dallas vắng Kyrie Irving và P.J. Washington nên gánh nặng cầm trịch dồn lên Cooper Flagg, còn Daniel Gafford đơn độc đấu sức với Nic Claxton dưới rổ.',
        away_case: 'Dàn phòng ngự vòng ngoài cực rát của Isaac Okoro cùng sải tay dài từ Matas Buzelis giúp Chicago đủ sức kìm hãm thế trận và bám sát kèo chấp.',
        home_case: 'Nếu Chicago xuống sức sớm từ hiệp 3 do thi đấu 2 ngày liên tiếp và để dàn cánh cao to của Dallas càn lướt phản công, chủ nhà đủ lực bứt xa trên sân nhà.',
        under_case: 'Chicago thi đấu 2 ngày liên tiếp nhiều khả năng chủ động ghìm nhịp, chơi chậm chắc dựa vào nhãn quan điều phối của Josh Giddey và bản lĩnh dứt điểm của Norman Powell thay vì đôi công tốn sức.',
        over_case: 'Nếu hai đội tăng tốc chuyển trạng thái và dàn ném xa vòng ngoài cùng vào tay từ sớm, tổng điểm có thể bị đẩy vượt mốc.',
      },
      note: 'Test Thẻ 2/2 CHI @ DAL',
    },
  ],
};

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return match ? match[1].trim() : trimmed;
}

function computeEffectiveMinutes(g: GameInput): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const [tm, mp] of Object.entries(g.minutes || {})) {
    out[tm.toUpperCase()] = { ...mp };
  }
  const qState = g.ques_state || {};
  for (const q of g.ques || []) {
    const tm = (q.team || '').toUpperCase();
    const key = `${tm}:${q.player}`;
    const st = qState[key] || q.status || 'IN';
    if (!out[tm]) out[tm] = {};
    if (st === 'OUT') {
      delete out[tm][q.player];
      for (const [mate, addM] of Object.entries(q.if_out_shift || {})) {
        out[tm][mate] = Number(((out[tm][mate] || 0) + Number(addM || 0)).toFixed(1));
      }
    } else if (q.if_in_min && out[tm][q.player] === undefined) {
      out[tm][q.player] = Number(q.if_in_min);
    }
  }
  return out;
}

function fmtSigned(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;
}

export function AdminSimConsole() {
  const [rawText, setRawText] = useState<string>('');
  const [parsed, setParsed] = useState<SlatePayload | null>(null);
  const [parseError, setParseError] = useState<string>('');

  const [pushBranch, setPushBranch] = useState<'rank_base' | 'ai_exact_p4' | 'ai_exact_raw' | 'none'>('rank_base');
  const [nSims, setNSims] = useState<number>(10000);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [actionMsg, setActionMsg] = useState<string>('');
  const [actionErr, setActionErr] = useState<string>('');

  const [jobs, setJobs] = useState<SimJobRow[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [expandedGame, setExpandedGame] = useState<string | null>(null);
  const [previewCardKey, setPreviewCardKey] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/sim', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data.jobs) ? (data.jobs as SimJobRow[]) : [];
      setJobs(list);
      if (!activeJobId && list.length > 0) {
        setActiveJobId(list[0].id);
      }
    } catch {
      // silent poll error
    }
  }, [activeJobId]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const activeJob = useMemo(
    () => jobs.find((j) => j.id === activeJobId) || jobs[0] || null,
    [jobs, activeJobId]
  );

  useEffect(() => {
    const hasPending = jobs.some((j) => j.status === 'queued' || j.status === 'running');
    if (!hasPending) return;
    const t = setInterval(() => {
      loadJobs();
    }, 4000);
    return () => clearInterval(t);
  }, [jobs, loadJobs]);

  const parseRawInput = useCallback((txt: string) => {
    setRawText(txt);
    setActionErr('');
    if (!txt.trim()) {
      setParsed(null);
      setParseError('');
      return;
    }
    try {
      const cleaned = stripCodeFences(txt);
      const obj = JSON.parse(cleaned) as SlatePayload;
      if (!obj || !Array.isArray(obj.games) || obj.games.length === 0) {
        setParsed(null);
        setParseError('JSON thiếu mảng "games" hoặc không có trận nào.');
        return;
      }
      const normalizedGames: GameInput[] = obj.games.map((g) => {
        const qState: Record<string, 'IN' | 'OUT'> = { ...(g.ques_state || {}) };
        for (const q of g.ques || []) {
          const k = `${(q.team || '').toUpperCase()}:${q.player}`;
          if (!qState[k]) qState[k] = q.status === 'OUT' ? 'OUT' : 'IN';
        }
        return {
          ...g,
          away: String(g.away || '').toUpperCase(),
          home: String(g.home || '').toUpperCase(),
          selected: g.selected !== false,
          ques_state: qState,
        };
      });
      setParsed({
        slate_date: obj.slate_date || new Date().toISOString().slice(0, 10),
        games: normalizedGames,
      });
      setParseError('');
    } catch (e: unknown) {
      setParsed(null);
      setParseError(`Lỗi cú pháp JSON: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);

  const toggleGameSelected = (idx: number) => {
    if (!parsed) return;
    const nextGames = parsed.games.map((g, i) => (i === idx ? { ...g, selected: g.selected === false } : g));
    const next = { ...parsed, games: nextGames };
    setParsed(next);
    setRawText(JSON.stringify(next, null, 2));
  };

  const toggleQuesStatus = (gameIdx: number, team: string, player: string) => {
    if (!parsed) return;
    const key = `${team.toUpperCase()}:${player}`;
    const nextGames = parsed.games.map((g, i) => {
      if (i !== gameIdx) return g;
      const cur = (g.ques_state || {})[key] || 'IN';
      const nextVal: 'IN' | 'OUT' = cur === 'IN' ? 'OUT' : 'IN';
      return {
        ...g,
        ques_state: { ...(g.ques_state || {}), [key]: nextVal },
      };
    });
    const next = { ...parsed, games: nextGames };
    setParsed(next);
    setRawText(JSON.stringify(next, null, 2));
  };

  const autoNormalize240 = () => {
    if (!parsed) return;
    const nextGames = parsed.games.map((g) => {
      const nextMinutes: Record<string, Record<string, number>> = {};
      for (const [tm, mp] of Object.entries(g.minutes || {})) {
        const entries = Object.entries(mp).filter(([, v]) => Number(v) > 0);
        const sum = entries.reduce((acc, [, v]) => acc + Number(v), 0);
        if (sum <= 0) {
          nextMinutes[tm] = mp;
          continue;
        }
        const scaled: Record<string, number> = {};
        let running = 0;
        entries.forEach(([p, v], i) => {
          if (i === entries.length - 1) {
            scaled[p] = Number((240 - running).toFixed(1));
          } else {
            const val = Number(((Number(v) / sum) * 240).toFixed(1));
            scaled[p] = val;
            running += val;
          }
        });
        nextMinutes[tm] = scaled;
      }
      return { ...g, minutes: nextMinutes };
    });
    const next = { ...parsed, games: nextGames };
    setParsed(next);
    setRawText(JSON.stringify(next, null, 2));
    setActionMsg('Đã co giãn tỷ lệ phút toàn bộ đội về đúng 240.0 phút.');
  };

  const loadLatestJobIntoEditor = () => {
    if (!jobs.length || !jobs[0].input_payload) {
      setActionErr('Chưa có loạt chạy cũ nào trong lịch sử.');
      return;
    }
    const txt = JSON.stringify(jobs[0].input_payload, null, 2);
    parseRawInput(txt);
    setActionMsg(`Đã nạp lại JSON từ loạt ${jobs[0].slate_date} (${jobs[0].input_payload.games?.length || 0} trận). Bạn có thể gạt nút QUES và bỏ chọn các trận không đổi.`);
  };

  const handleSubmit = async () => {
    if (!parsed) return;
    const selectedCount = parsed.games.filter((g) => g.selected !== false).length;
    if (selectedCount === 0) {
      setActionErr('Hãy chọn ít nhất 1 trận để chạy sim.');
      return;
    }
    setSubmitting(true);
    setActionErr('');
    setActionMsg('');
    try {
      const res = await fetch('/api/admin/sim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input_payload: parsed,
          push_branch: pushBranch,
          n_sims: nSims,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionErr(data.error || `Lỗi gửi lệnh chạy sim (${res.status}).`);
      } else {
        setActionMsg(`Đã gửi lệnh chạy song song ${selectedCount} trận sang GitHub Actions (đang chờ kết quả ~25–45 giây)...`);
        if (data.job?.id) {
          setActiveJobId(data.job.id);
        }
        await loadJobs();
      }
    } catch (err: unknown) {
      setActionErr(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-3 py-4 sm:px-6">
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-amber-400 font-semibold">
              Sir Handicap · Admin NBA Sim Console (v1.3)
            </p>
            <h1 className="text-xl font-bold text-white">Chạy Sim Song Song & Xuất Thẻ 2/2</h1>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Link
              href="/admin/soccer-audit"
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-amber-500/40 hover:border-amber-400 text-amber-300"
            >
              Pha 1 Bóng đá
            </Link>
            <Link
              href="/admin/soccer"
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-300"
            >
              Admin Hub
            </Link>
            <Link
              href="/"
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-300"
            >
              Trang chủ
            </Link>
          </div>
        </div>

        {/* Section 1: JSON Input */}
        <section className="rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-amber-300">1. Dán khối JSON từ Gemini Task (21:00 VN)</h2>
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={loadLatestJobIntoEditor}
                className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700"
              >
                Nạp loạt gần nhất (05:30)
              </button>
              <button
                type="button"
                onClick={() => parseRawInput(JSON.stringify(SAMPLE_JSON, null, 2))}
                className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
              >
                Dán mẫu thử
              </button>
              {parsed && (
                <button
                  type="button"
                  onClick={autoNormalize240}
                  className="px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40"
                >
                  Tự chuẩn hóa 240p
                </button>
              )}
            </div>
          </div>

          <textarea
            value={rawText}
            onChange={(e) => parseRawInput(e.target.value)}
            rows={7}
            placeholder='Dán nguyên khối ```json ... ``` từ Gemini Task vào đây...'
            className="w-full rounded-lg bg-slate-950 border border-slate-700 focus:border-amber-400 focus:outline-none p-3 font-mono text-xs text-slate-200"
          />

          {parseError && (
            <p className="text-xs text-rose-400 bg-rose-950/50 border border-rose-800/70 rounded-lg px-3 py-2">
              {parseError}
            </p>
          )}
        </section>

        {/* Section 2: Interactive Preview & QUES Toggles */}
        {parsed && (
          <section className="rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-amber-300">
                2. Duyệt danh sách trận & gạt QUES ({parsed.games.filter((g) => g.selected !== false).length}/{parsed.games.length} trận chọn chạy)
              </h2>
              <span className="text-xs text-slate-400">Ngày ET: {parsed.slate_date}</span>
            </div>

            <div className="space-y-3">
              {parsed.games.map((g, idx) => {
                const effMin = computeEffectiveMinutes(g);
                const awaySum = Object.values(effMin[g.away] || {}).reduce((a, b) => a + Number(b || 0), 0);
                const homeSum = Object.values(effMin[g.home] || {}).reduce((a, b) => a + Number(b || 0), 0);
                const awayBad = Math.abs(awaySum - 240) > 10;
                const homeBad = Math.abs(homeSum - 240) > 10;
                const isSelected = g.selected !== false;
                const hasAnalysis = Boolean(g.analysis && (g.analysis.matchup || g.analysis.home_case || g.analysis.away_case));

                return (
                  <div
                    key={`${g.away}_${g.home}_${idx}`}
                    className={`rounded-lg border p-3 space-y-2 ${
                      isSelected ? 'bg-slate-950/90 border-slate-700' : 'bg-slate-950/40 border-slate-800 opacity-55'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleGameSelected(idx)}
                          className="h-4 w-4 accent-amber-400"
                        />
                        <span className="font-bold text-sm text-white">
                          {g.home} vs {g.away}
                        </span>
                        <span className="text-[11px] text-slate-400">(Chủ vs Khách)</span>
                      </label>
                      <div className="flex items-center gap-1.5 text-[11px] font-mono">
                        <span
                          className={`px-2 py-0.5 rounded ${
                            homeBad ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {g.home}: {homeSum.toFixed(0)}p
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded ${
                            awayBad ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {g.away}: {awaySum.toFixed(0)}p
                        </span>
                        {hasAnalysis && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-sans">
                            Có phân tích
                          </span>
                        )}
                      </div>
                    </div>

                    {(g.out || []).length > 0 && (
                      <p className="text-xs text-rose-300">
                        <span className="font-semibold">OUT:</span> {(g.out || []).join(', ')}
                      </p>
                    )}

                    {(g.ques || []).length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-[11px] uppercase tracking-wider text-amber-400 font-semibold">
                          Công tắc QUES (không chia đôi phút):
                        </p>
                        {(g.ques || []).map((q) => {
                          const qKey = `${(q.team || '').toUpperCase()}:${q.player}`;
                          const st = (g.ques_state || {})[qKey] || q.status || 'IN';
                          const shiftTxt = Object.entries(q.if_out_shift || {})
                            .map(([m, v]) => `${m} +${v}p`)
                            .join(', ');
                          return (
                            <div
                              key={qKey}
                              className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 rounded-md px-2.5 py-1.5 border border-slate-800"
                            >
                              <div className="text-xs">
                                <span className="font-semibold text-slate-100">
                                  {q.player} ({q.team})
                                </span>
                                {shiftTxt && (
                                  <span className="block text-[11px] text-slate-400">
                                    Nếu OUT → {shiftTxt}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleQuesStatus(idx, q.team, q.player)}
                                className={`px-3 py-1 rounded-full text-xs font-bold transition ${
                                  st === 'IN'
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                                    : 'bg-rose-500/25 text-rose-200 border border-rose-500/60'
                                }`}
                              >
                                {st === 'IN' ? 'ĐANG BẬT: IN' : 'ĐANG GẠT: OUT'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {g.analysis?.matchup && (
                      <p className="text-xs text-slate-300">🎯 {g.analysis.matchup}</p>
                    )}
                    {!g.analysis?.matchup && g.note && (
                      <p className="text-xs text-slate-400 italic">💡 {g.note}</p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Section 3: Run Controls */}
            <div className="pt-2 border-t border-slate-800 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1 block">
                  <span className="text-slate-400">Nhánh xuất ra Hub & Thẻ 2/2 (Web / Telegram)</span>
                  <select
                    value={pushBranch}
                    onChange={(e) => setPushBranch(e.target.value as 'rank_base' | 'ai_exact_p4' | 'ai_exact_raw' | 'none')}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100"
                  >
                    <option value="rank_base">Nhánh Gốc Rank P4 (Khuyến nghị — giữ sạch log)</option>
                    <option value="ai_exact_p4">Nhánh AI Exact (P4 sạch, không trừ trùng vắng)</option>
                    <option value="ai_exact_raw">Nhánh AI Exact (Số gốc thuần Monte Carlo)</option>
                    <option value="none">Chỉ chạy đối chiếu (KHÔNG đẩy Hub / Thẻ 2/2)</option>
                  </select>
                </label>

                <label className="space-y-1 block">
                  <span className="text-slate-400">Số vòng mô phỏng / nhánh</span>
                  <select
                    value={nSims}
                    onChange={(e) => setNSims(Number(e.target.value))}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100"
                  >
                    <option value={2000}>2.000 sim (Test nhanh ~15s)</option>
                    <option value={5000}>5.000 sim (Cân bằng ~25s)</option>
                    <option value={10000}>10.000 sim (Chuẩn 10.000 kịch bản ~40s)</option>
                  </select>
                </label>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-bold text-sm transition"
              >
                {submitting ? 'Đang gửi sang GitHub Actions...' : 'Chạy Sim Song Song & Đồng Bộ'}
              </button>
            </div>
          </section>
        )}

        {actionMsg && (
          <div className="text-xs text-emerald-300 bg-emerald-950/60 border border-emerald-700/70 rounded-lg px-3 py-2">
            {actionMsg}
          </div>
        )}
        {actionErr && (
          <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-700/70 rounded-lg px-3 py-2">
            {actionErr}
          </div>
        )}

        {/* Section 4: Recent Jobs & Comparison Output */}
        <section className="rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-amber-300">3. Kết quả đối chiếu & Xem trước Thẻ 2/2</h2>
            <button
              type="button"
              onClick={loadJobs}
              className="text-xs px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              Làm mới
            </button>
          </div>

          {jobs.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {jobs.slice(0, 6).map((j) => {
                const isActive = activeJob?.id === j.id;
                const badgeCol =
                  j.status === 'done'
                    ? 'text-emerald-300'
                    : j.status === 'error'
                    ? 'text-rose-400'
                    : 'text-amber-300';
                return (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => setActiveJobId(j.id)}
                    className={`shrink-0 px-3 py-1.5 rounded-lg text-xs border text-left ${
                      isActive
                        ? 'bg-slate-800 border-amber-400/70 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <div className="font-semibold">{j.slate_date}</div>
                    <div className={`text-[11px] ${badgeCol}`}>
                      {j.status.toUpperCase()} · {j.summary?.total_games ?? j.input_payload?.games?.length ?? 0} trận
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {!activeJob ? (
            <p className="text-xs text-slate-400">Chưa có lượt chạy sim nào.</p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs bg-slate-950 rounded-lg px-3 py-2 border border-slate-800">
                <span>
                  Trạng thái:{' '}
                  <strong
                    className={
                      activeJob.status === 'done'
                        ? 'text-emerald-400'
                        : activeJob.status === 'error'
                        ? 'text-rose-400'
                        : 'text-amber-300'
                    }
                  >
                    {activeJob.status.toUpperCase()}
                  </strong>
                </span>
                <span className="text-slate-600">·</span>
                <span>Nhánh xuất: <strong className="text-slate-200">{activeJob.push_branch}</strong></span>
                {activeJob.summary?.duration_sec !== undefined && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span>{activeJob.summary.duration_sec}s</span>
                  </>
                )}
                {activeJob.summary?.model_cards_saved_count !== undefined && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span className="text-emerald-300">Thẻ 2/2 đã lưu: {activeJob.summary.model_cards_saved_count}</span>
                  </>
                )}
                {activeJob.summary?.data_label && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-400">{activeJob.summary.data_label}</span>
                  </>
                )}
              </div>

              {activeJob.error_text && (
                <p className="text-xs text-rose-300 bg-rose-950/60 border border-rose-800 rounded-lg p-2.5">
                  {activeJob.error_text}
                </p>
              )}

              {(activeJob.results || []).map((r, i) => {
                const aiP4 = r.ai_exact?.ai_p4_clean;
                const aiRaw = r.ai_exact?.ai_raw;
                const aiMain = aiP4 || aiRaw;
                const cardKey = `${activeJob.id}_${r.match_key}_${i}`;
                const isMinOpen = expandedGame === cardKey;
                const isCardPreviewOpen = previewCardKey === cardKey;

                return (
                  <div
                    key={cardKey}
                    className={`rounded-lg border p-3 space-y-2.5 ${
                      r.big_diff
                        ? 'bg-amber-950/20 border-amber-500/50'
                        : 'bg-slate-950 border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-white">
                          {r.home} vs {r.away}
                        </span>
                        {r.big_diff && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-400/20 text-amber-300 border border-amber-400/40">
                            LỆCH LỚN
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded ${
                            r.model_card_saved
                              ? 'bg-sky-500/15 text-sky-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {r.model_card_saved ? 'Thẻ 2/2: Đã lưu' : 'Thẻ 2/2: Nháp'}
                        </span>
                        <span
                          title={r.hub_msg || ''}
                          className={`px-2 py-0.5 rounded ${
                            r.hub_pushed
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {r.hub_pushed
                            ? 'Đã đẩy Hub'
                            : r.hub_msg && r.push_branch !== 'none'
                            ? `Chưa đẩy Hub (${r.hub_msg.slice(0, 42)})`
                            : 'Chưa đẩy Hub'}
                        </span>
                      </div>
                    </div>

                    {r.error ? (
                      <p className="text-xs text-rose-400">Lỗi chạy trận: {r.error}</p>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                          <div className="rounded-md bg-slate-900 p-2 border border-slate-800">
                            <div className="text-[11px] text-slate-400">Rank Gốc (P4)</div>
                            <div className="font-mono font-bold text-slate-100 mt-0.5">
                              {r.home} {fmtSigned(r.rank_base?.margin_home)} · T {r.rank_base?.total.toFixed(1)}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {r.rank_base?.proj_home}–{r.rank_base?.proj_away} (Chủ–Khách)
                            </div>
                          </div>

                          <div className="rounded-md bg-slate-900 p-2 border border-slate-800">
                            <div className="text-[11px] text-sky-300">
                              AI Exact ({aiP4 ? 'P4 sạch' : 'Raw'})
                            </div>
                            <div className="font-mono font-bold text-white mt-0.5">
                              {r.home} {fmtSigned(aiMain?.margin_home)} · T {aiMain ? aiMain.total.toFixed(1) : '—'}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {aiMain ? `${aiMain.proj_home}–${aiMain.proj_away}` : 'N/A'}
                              {aiRaw && aiP4 ? ` (Raw ${fmtSigned(aiRaw.margin_home)})` : ''}
                            </div>
                          </div>

                          <div className="rounded-md bg-slate-900 p-2 border border-slate-800">
                            <div className="text-[11px] text-amber-300">Chênh (AI − Rank)</div>
                            <div className={`font-mono font-bold mt-0.5 ${r.big_diff ? 'text-amber-300' : 'text-slate-200'}`}>
                              Margin {fmtSigned(r.diff_margin)} · Tổng {fmtSigned(r.diff_total)}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Kèo chấp chuẩn: {r.home} {fmtSigned(r.rank_base?.model_spread)} vs {fmtSigned(aiMain?.model_spread)}
                            </div>
                          </div>
                        </div>

                        {(r.warnings || []).length > 0 && (
                          <p className="text-[11px] text-amber-300/90">
                            ⚠️ {(r.warnings || []).slice(0, 3).join(' | ')}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-3 text-[11px] pt-0.5">
                          {r.public_model_card && (
                            <button
                              type="button"
                              onClick={() => setPreviewCardKey(isCardPreviewOpen ? null : cardKey)}
                              className="text-amber-300 hover:underline font-semibold"
                            >
                              {isCardPreviewOpen ? 'Ẩn xem trước Thẻ 2/2' : 'Xem trước Thẻ 2/2 (Giao diện khách)'}
                            </button>
                          )}
                          {r.ai_exact?.applied_minutes && (
                            <button
                              type="button"
                              onClick={() => setExpandedGame(isMinOpen ? null : cardKey)}
                              className="text-sky-400 hover:underline"
                            >
                              {isMinOpen ? 'Ẩn phút AI' : 'Xem phút AI đã áp (240p/đội)'}
                            </button>
                          )}
                        </div>

                        {isCardPreviewOpen && r.public_model_card && (
                          <div className="pt-2">
                            <NbaModelCard cardData={r.public_model_card} isAdmin={true} />
                          </div>
                        )}

                        {isMinOpen && r.ai_exact?.applied_minutes && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] font-mono">
                            {[r.home, r.away].map((tm) => (
                              <div key={tm} className="bg-slate-900 rounded p-2 border border-slate-800">
                                <div className="font-bold text-slate-200 mb-1">
                                  {tm} (gốc AI: {r.ai_exact?.raw_minute_sums?.[tm] ?? '—'}p → 240p)
                                </div>
                                {Object.entries(r.ai_exact?.applied_minutes?.[tm] || {}).map(([p, m]) => (
                                  <div key={p} className="flex justify-between text-slate-300">
                                    <span>{p}</span>
                                    <span>{m}p</span>
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
