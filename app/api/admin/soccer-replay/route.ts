import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import {
  buildBetfairReplaySummary,
  buildVenueReplaySummary,
  fitDixonColes10,
  type BetfairSnapshotInput,
  type ParsedMarketKind,
  type ParsedMarketSpec,
} from '@/lib/soccerVectorEngine';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

const POLY_GAMMA = 'https://gamma-api.polymarket.com';
const POLY_DATA = 'https://data-api.polymarket.com';
const KALSHI_BASE = 'https://api.elections.kalshi.com/trade-api/v2';
const ESPN_SOCCER_ALL = 'https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard';

const POLY_SOCCER_SLUGS = [
  { slug: 'epl', label: 'Premier League' },
  { slug: 'premier-league', label: 'Premier League' },
  { slug: 'la-liga', label: 'La Liga' },
  { slug: 'serie-a', label: 'Serie A' },
  { slug: 'bundesliga', label: 'Bundesliga' },
  { slug: 'ligue-1', label: 'Ligue 1' },
  { slug: 'ucl', label: 'Champions League' },
  { slug: 'champions-league', label: 'Champions League' },
  { slug: 'soccer', label: 'Soccer' },
];

const KALSHI_LEAGUES = ['EPL', 'LALIGA', 'BUNDESLIGA', 'SERIEA', 'LIGUE1', 'UCL', 'UEL', 'EREDIVISIE'];

interface RawPolyMarket {
  conditionId: string;
  question: string;
  groupItemTitle?: string;
  sportsMarketType?: string;
  outcomes: string[];
  outcomePrices: number[];
  volume: number;
  line?: number | null;
  gameStartTime?: string | null;
}

interface RawKalshiMarket {
  ticker: string;
  eventTicker: string;
  title: string;
  yesSubTitle: string;
  kind: 'GAME' | 'TOTAL';
  floorStrike: number | null;
  volume: number;
  result?: string;
}

interface BfFixtureDbRow {
  fixture_id: string;
  league: string | null;
  home_team: string;
  away_team: string;
  kickoff_at: string;
  latest_bf_vol_1x2: number | null;
  latest_bf_vol_ou: number | null;
  snapshot_count: number | null;
  closing_pin_h: number | null;
  closing_pin_x: number | null;
  closing_pin_a: number | null;
  closing_tot_line: number | null;
  closing_pin_over: number | null;
  closing_pin_under: number | null;
  closing_bf_h: number | null;
  closing_bf_x: number | null;
  closing_bf_a: number | null;
}

export interface ReplayCandidateMatch {
  id: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  kickoffIso: string;
  isUpcoming?: boolean;
  actualScore: { home: number; away: number; status: string } | null;
  betfairFixtureId?: string | null;
  betfairVolEur?: number;
  betfairSnapCount?: number;
  polyVolumeUsd: number;
  polyMarketCount: number;
  polyMarkets: RawPolyMarket[];
  kalshiVolumeUsd: number;
  kalshiMarketCount: number;
  kalshiMarkets: RawKalshiMarket[];
}

function normTeam(raw: string): string {
  const s = String(raw || '')
    .replace(/[đĐ]/g, 'd').replace(/[łŁ]/g, 'l').replace(/[øØ]/g, 'o')
    .replace(/ß/g, 'ss').replace(/[æÆ]/g, 'ae').replace(/[œŒ]/g, 'oe').replace(/[ıİ]/g, 'i')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
  const stop = new Set([
    'fc', 'afc', 'cf', 'sc', 'ac', 'as', 'ss', 'rc', 'rcd', 'sv', 'sk', 'fk', 'vfl', 'vfb', 'fsv',
    'tsg', 'bsc', 'cd', 'ud', 'sd', 'us', 'ca', 'de', 'club', 'calcio', '1', '04', '05', '09', 'the',
  ]);
  const alias: Record<string, string> = {
    'man utd': 'manchester united', 'man united': 'manchester united', 'man city': 'manchester city',
    'spurs': 'tottenham', 'tottenham hotspur': 'tottenham', 'wolves': 'wolverhampton',
    'wolverhampton wanderers': 'wolverhampton', 'nottm forest': 'nottingham forest',
    'nottingham': 'nottingham forest', 'brighton hove albion': 'brighton',
    'brighton and hove albion': 'brighton', 'west ham united': 'west ham',
    'newcastle united': 'newcastle', 'leeds united': 'leeds', 'internazionale': 'inter',
    'inter milan': 'inter', 'inter milano': 'inter', 'ac milan': 'milan',
    'atletico madrid': 'atletico', 'atletico de madrid': 'atletico',
    'athletic bilbao': 'athletic', 'athletic club': 'athletic',
    'bayern munich': 'bayern', 'bayern munchen': 'bayern',
    'borussia dortmund': 'dortmund', 'bayer leverkusen': 'leverkusen',
    'psg': 'paris saint germain', 'paris sg': 'paris saint germain',
    'olympique marseille': 'marseille', 'olympique lyonnais': 'lyon',
    'real betis balompie': 'real betis', 'real betis seville': 'real betis',
  };
  if (alias[s]) return alias[s];
  const joined = s.split(/\s+/).filter((t) => t && !stop.has(t)).join(' ') || s;
  return alias[joined] || joined;
}

function sameTeam(a: string, b: string): boolean {
  const na = normTeam(a), nb = normTeam(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if ((na.length >= 4 && nb.includes(na)) || (nb.length >= 4 && na.includes(nb))) return true;
  const ta = na.split(' '), tb = nb.split(' ');
  const inter = ta.filter((t) => t.length >= 3 && tb.includes(t));
  return inter.length >= Math.min(ta.length, tb.length) && inter.length > 0;
}

function parseJsonArr(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try { const p = JSON.parse(raw); return Array.isArray(p) ? p : []; } catch { return []; }
  }
  return [];
}

function splitMatchTitle(title: string): [string, string] | null {
  const cleaned = String(title || '').replace(/\s*\([^)]*\)\s*$/g, '').replace(/^Will\s+/i, '').trim();
  const m = cleaned.match(/^(.+?)\s+vs\.?\s+(.+?)$/i);
  if (!m) return null;
  const a = m[1].trim(), b = m[2].replace(/\?$/, '').trim();
  return !a || !b || a.length > 45 || b.length > 45 ? null : [a, b];
}

async function fetchJsonSafe(url: string, timeoutMs = 12000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'SirHandicapAdmin/1.0' },
      cache: 'no-store',
    });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface EspnGame {
  kickoffMs: number;
  kickoffIso: string;
  home: string;
  away: string;
  home90: number;
  away90: number;
  league: string;
  status: string;
}

async function fetchEspnScores(days: number): Promise<EspnGame[]> {
  const now = Date.now();
  const dateStrs: string[] = [];
  for (let d = 0; d <= days; d++) {
    const dt = new Date(now - d * 86400000);
    dateStrs.push(`${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(dt.getUTCDate()).padStart(2, '0')}`);
  }
  const out: EspnGame[] = [];
  const seen = new Set<string>();
  const resList = await Promise.all(dateStrs.map((ds) => fetchJsonSafe(`${ESPN_SOCCER_ALL}?dates=${ds}&limit=500`, 10000)));
  for (const data of resList) {
    const events = (data as { events?: Array<Record<string, unknown>> } | null)?.events || [];
    for (const ev of events) {
      const eid = String(ev.id || '');
      if (eid && seen.has(eid)) continue;
      const comp = ((ev.competitions as Array<Record<string, unknown>> | undefined) || [])[0];
      if (!comp) continue;
      const stType = ((comp.status as Record<string, unknown>)?.type as Record<string, unknown>) || {};
      if (!Boolean(stType.completed) && String(stType.state || '').toLowerCase() !== 'post') continue;
      const competitors = (comp.competitors as Array<Record<string, unknown>> | undefined) || [];
      const hc = competitors.find((c) => c.homeAway === 'home');
      const ac = competitors.find((c) => c.homeAway === 'away');
      if (!hc || !ac) continue;
      let h90 = Number(hc.score), a90 = Number(ac.score);
      if (!Number.isFinite(h90) || !Number.isFinite(a90)) continue;
      const shortDet = String(stType.shortDetail || stType.detail || '').toUpperCase();
      const isAet = ['AET', 'PEN', 'ET', 'SO'].some((tok) => shortDet.includes(tok));
      const lsH = (hc.linescores as Array<{ value?: unknown }> | undefined) || [];
      const lsA = (ac.linescores as Array<{ value?: unknown }> | undefined) || [];
      if (isAet && lsH.length >= 2 && lsA.length >= 2) {
        const g1h = Number(lsH[0].value), g2h = Number(lsH[1].value);
        const g1a = Number(lsA[0].value), g2a = Number(lsA[1].value);
        if (Number.isFinite(g1h) && Number.isFinite(g2h) && Number.isFinite(g1a) && Number.isFinite(g2a)) {
          h90 = g1h + g2h; a90 = g1a + g2a;
        }
      }
      const koMs = Date.parse(String(ev.date || ''));
      if (Number.isNaN(koMs)) continue;
      const hTeam = (hc.team as Record<string, unknown>) || {};
      const aTeam = (ac.team as Record<string, unknown>) || {};
      out.push({
        kickoffMs: koMs,
        kickoffIso: new Date(koMs).toISOString(),
        home: String(hTeam.displayName || hTeam.shortDisplayName || ''),
        away: String(aTeam.displayName || aTeam.shortDisplayName || ''),
        home90: h90,
        away90: a90,
        league: String(((ev.league as Record<string, unknown>)?.name) || ''),
        status: isAet ? "FT (90' tách hiệp phụ)" : "FT 90'",
      });
      if (eid) seen.add(eid);
    }
  }
  return out;
}

async function fetchBetfairFixturesWindow(mode: 'upcoming' | 'past', days: number): Promise<BfFixtureDbRow[]> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return [];
  const now = Date.now();
  const fromIso = mode === 'upcoming' ? new Date(now - 20 * 60000).toISOString() : new Date(now - (days + 1) * 86400000).toISOString();
  const toIso = mode === 'upcoming' ? new Date(now + days * 86400000).toISOString() : new Date(now + 15 * 60000).toISOString();
  try {
    const { data, error } = await supabase
      .from('soccer_fixtures')
      .select('fixture_id, league, home_team, away_team, kickoff_at, latest_bf_vol_1x2, latest_bf_vol_ou, snapshot_count, closing_pin_h, closing_pin_x, closing_pin_a, closing_tot_line, closing_pin_over, closing_pin_under, closing_bf_h, closing_bf_x, closing_bf_a')
      .gte('kickoff_at', fromIso)
      .lte('kickoff_at', toIso)
      .order('kickoff_at', { ascending: mode === 'upcoming' })
      .limit(120);
    return !error && Array.isArray(data) ? (data as BfFixtureDbRow[]) : [];
  } catch {
    return [];
  }
}

interface KalshiEventGroup {
  eventTicker: string;
  league: string;
  homeGuess: string;
  awayGuess: string;
  kickMs: number;
  volume: number;
  markets: RawKalshiMarket[];
}

async function fetchKalshiSoccer(mode: 'upcoming' | 'past', days: number): Promise<KalshiEventGroup[]> {
  const now = Date.now();
  const minCutoffMs = mode === 'upcoming' ? now - 30 * 60000 : now - (days + 1) * 86400000;
  const maxCutoffMs = mode === 'upcoming' ? now + (days + 1) * 86400000 : now + 6 * 3600000;
  const statusParam = mode === 'upcoming' ? 'open' : 'settled';
  const groups = new Map<string, KalshiEventGroup>();

  const reqs: Array<{ league: string; kind: 'GAME' | 'TOTAL'; series: string }> = [];
  for (const lg of KALSHI_LEAGUES) {
    reqs.push({ league: lg, kind: 'GAME', series: `KX${lg}GAME` });
    reqs.push({ league: lg, kind: 'TOTAL', series: `KX${lg}TOTAL` });
  }
  const responses = await Promise.all(
    reqs.map(async (q) => {
      const data = await fetchJsonSafe(`${KALSHI_BASE}/markets?series_ticker=${encodeURIComponent(q.series)}&status=${statusParam}&limit=100`, 10000);
      return { q, markets: ((data as { markets?: Array<Record<string, unknown>> } | null)?.markets) || [] };
    })
  );

  for (const { q, markets } of responses) {
    for (const m of markets) {
      const et = String(m.event_ticker || '').toUpperCase();
      const ticker = String(m.ticker || '').toUpperCase();
      if (!et || !ticker) continue;
      const vol = Number(m.volume_fp ?? m.volume ?? 0);
      if (mode === 'past' && !(vol > 100)) continue;
      if (mode === 'upcoming' && !(vol >= 20)) continue;

      const occMs = Date.parse(String(m.expected_expiration_time || m.close_time || m.expiration_time || m.occurrence_datetime || ''));
      const kickMs = Number.isNaN(occMs) ? 0 : occMs - 2.5 * 3600000;
      if (kickMs > 0 && (kickMs < minCutoffMs || kickMs > maxCutoffMs)) continue;

      const suffix = et.includes('-') ? et.split('-').slice(1).join('-') : et;
      const gKey = `${q.league}|${suffix}`;
      let grp = groups.get(gKey);
      if (!grp) {
        const rules = String(m.rules_primary || '');
        const rm = rules.match(/the\s+((?:(?!\bthe\b).)+?)\s+vs\.?\s+(.+?)\s+professional/i);
        let t1 = rm ? rm[1].trim() : '', t2 = rm ? rm[2].trim() : '';
        if (!t1 || !t2) {
          const sp = splitMatchTitle(String(m.title || '').replace(/\s*(winner|total goals|spread)\??\s*$/i, ''));
          if (sp) { t1 = sp[0]; t2 = sp[1]; }
        }
        grp = { eventTicker: et, league: q.league, homeGuess: t1, awayGuess: t2, kickMs, volume: 0, markets: [] };
        groups.set(gKey, grp);
      }
      const strike = m.floor_strike !== undefined && m.floor_strike !== null ? Number(m.floor_strike) : null;
      grp.volume += vol;
      grp.markets.push({
        ticker, eventTicker: et, title: String(m.title || ''), yesSubTitle: String(m.yes_sub_title || ''),
        kind: q.kind, floorStrike: Number.isFinite(strike) ? strike : null, volume: vol,
        result: m.result ? String(m.result).toUpperCase() : undefined,
      });
    }
  }
  return Array.from(groups.values());
}

function classifyPolyMarket(
  m: RawPolyMarket,
  homeTeam: string,
  awayTeam: string
): { kind: ParsedMarketKind; target: string; line: number | null; yesIsTarget: boolean } | null {
  const q = `${m.question || ''} ${m.groupItemTitle || ''}`.trim();
  const ql = q.toLowerCase();
  const sType = String(m.sportsMarketType || '').toLowerCase();
  const outs = m.outcomes.map((o) => String(o || '').trim());
  const out0L = (outs[0] || '').toLowerCase();

  if (/(first half|1st half|halftime|ht\b|corner|card|booking|score a goal|anytime|assist|shots|to qualify|advance)/i.test(ql)) return null;
  if (/(both teams to score|btts)/i.test(ql)) return { kind: 'BTTS', target: 'YES', line: null, yesIsTarget: out0L !== 'no' };
  if (sType === 'totals' || /\b(o\/u|over\/under|total goals|more than \d+\.\d+ goals)\b/i.test(ql)) {
    let line = m.line !== undefined && m.line !== null && Number.isFinite(Number(m.line)) ? Number(m.line) : null;
    if (line === null) { const lm = q.match(/(\d+\.5|\b[1-6]\.0)\b/); line = lm ? Number(lm[1]) : 2.5; }
    if (line < 0.5 || line > 6.5) return null;
    return { kind: 'OU', target: out0L.startsWith('under') ? 'U' : 'O', line, yesIsTarget: true };
  }
  if (sType === 'spreads' || /\b(spread|handicap)\b/i.test(ql)) {
    const sm = q.match(/([+-]?\d+(?:\.\d+)?)/);
    if (!sm) return null;
    const line = Number(sm[1]);
    if (!Number.isFinite(line) || Math.abs(line) > 5.5) return null;
    const targetIsHome = sameTeam(outs[0] || '', homeTeam) || (!sameTeam(outs[0] || '', awayTeam) && sameTeam(q, homeTeam));
    return { kind: 'AH', target: targetIsHome ? 'H' : 'A', line, yesIsTarget: true };
  }
  if (/\b(draw|tie)\b/i.test(ql) || /\b(draw|tie)\b/i.test(m.groupItemTitle || '')) {
    return { kind: '1X2', target: 'X', line: null, yesIsTarget: out0L !== 'no' };
  }
  const grp = String(m.groupItemTitle || '').trim();
  const winMatch = q.match(/will\s+(.+?)\s+win\b/i);
  const candidateName = (winMatch ? winMatch[1] : grp) || outs[0] || '';
  if (candidateName && sameTeam(candidateName, homeTeam)) return { kind: '1X2', target: 'H', line: null, yesIsTarget: out0L !== 'no' };
  if (candidateName && sameTeam(candidateName, awayTeam)) return { kind: '1X2', target: 'A', line: null, yesIsTarget: out0L !== 'no' };
  if (outs.length === 2 && sameTeam(outs[0], homeTeam) && sameTeam(outs[1], awayTeam)) return { kind: 'DNB', target: 'H', line: null, yesIsTarget: true };
  return null;
}

async function fetchPolyTradesPregame(conditionId: string, kickoffMs: number, maxPages = 14, deadlineMs = Date.now() + 40000) {
  const walletVol = new Map<string, number>();
  const seen = new Set<string>();
  const allRows: Array<Record<string, unknown>> = [];
  let reached = false;
  const effectiveEndMs = Math.min(kickoffMs, Date.now() + 60000);
  const stopMs = effectiveEndMs - 72 * 3600000;

  const ingestBatch = (rows: Array<Record<string, unknown>>) => {
    let fresh = 0, oldest = Infinity, hasPregameInBatch = false;
    for (const t of rows) {
      const k = `${t.transaction_hash || t.transactionHash || ''}|${t.token_id || t.asset || ''}|${t.timestamp}|${t.size}|${t.price}|${t.side}`;
      if (seen.has(k)) continue;
      seen.add(k); fresh++; allRows.push(t);
      let ts = Number(t.timestamp);
      if (ts && ts < 1e12) ts *= 1000;
      if (ts) { oldest = Math.min(oldest, ts); if (ts < kickoffMs) hasPregameInBatch = true; }
    }
    return { fresh, oldest, hasPregameInBatch };
  };

  let cursor = '', pages = 0, useV1Offset = false;
  while (pages < maxPages && Date.now() < deadlineMs) {
    const url = `${POLY_DATA}/v2/trades?condition=${encodeURIComponent(conditionId)}&limit=500` + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');
    const j = (await fetchJsonSafe(url, 9000)) as { data?: Array<Record<string, unknown>>; pagination?: { next_cursor?: string } } | null;
    if (!j || !Array.isArray(j.data)) { if (pages === 0) useV1Offset = true; break; }
    const { fresh, oldest } = ingestBatch(j.data);
    pages++;
    const next = j.pagination?.next_cursor;
    if (oldest < stopMs || !next || fresh === 0) { reached = true; break; }
    cursor = next;
  }

  if (useV1Offset) {
    const v1MaxPages = Math.min(maxPages, 7);
    for (let p = 0; p < v1MaxPages && Date.now() < deadlineMs; p++) {
      const fb = await fetchJsonSafe(`${POLY_DATA}/trades?market=${encodeURIComponent(conditionId)}&limit=500&offset=${p * 500}&takerOnly=true`, 9000);
      if (!Array.isArray(fb) || fb.length === 0) { if (p > 0) reached = true; break; }
      const { fresh, oldest } = ingestBatch(fb as Array<Record<string, unknown>>);
      if (oldest < stopMs || fb.length < 500 || fresh === 0) { reached = true; break; }
    }
  }

  const preCount = allRows.reduce((acc, t) => {
    let ts = Number(t.timestamp);
    if (ts && ts < 1e12) ts *= 1000;
    return acc + (ts > 0 && ts < kickoffMs ? 1 : 0);
  }, 0);

  if (preCount === 0 && Date.now() < deadlineMs) {
    for (const minCash of [100, 500]) {
      let foundPregame = false;
      for (let p = 0; p < 5 && Date.now() < deadlineMs; p++) {
        const fb = await fetchJsonSafe(
          `${POLY_DATA}/trades?market=${encodeURIComponent(conditionId)}&limit=500&offset=${p * 500}&takerOnly=true&filterType=CASH&filterAmount=${minCash}`,
          9000
        );
        if (!Array.isArray(fb) || fb.length === 0) break;
        const { fresh, oldest, hasPregameInBatch } = ingestBatch(fb as Array<Record<string, unknown>>);
        if (hasPregameInBatch) foundPregame = true;
        if (oldest < stopMs || fb.length < 500 || fresh === 0) break;
      }
      if (foundPregame) break;
    }
  }

  let pregameVolumeUsd = 0, netYesShares = 0, netNoShares = 0, netCashUsd = 0, pregameTrades = 0, liveTradesSkipped = 0, latestPreTs = 0;
  let closingProb: number | null = null;
  for (const t of allRows) {
    const sz = Number(t.size), px = Number(t.price);
    const idx = t.outcome_index !== undefined ? Number(t.outcome_index) : Number(t.outcomeIndex);
    const side = String(t.side || '').toUpperCase();
    let ts = Number(t.timestamp);
    if (ts && ts < 1e12) ts *= 1000;
    if (!(sz > 0) || !(px > 0) || !(px < 1) || !ts || (idx !== 0 && idx !== 1)) continue;
    if (ts >= kickoffMs) { liveTradesSkipped++; continue; }
    pregameTrades++;
    const isBuy = side === 'BUY';
    const tradeUsd = isBuy ? sz * px : sz * (1 - px);
    pregameVolumeUsd += tradeUsd;
    if (idx === 0) { if (isBuy) { netYesShares += sz; netCashUsd -= sz * px; } else { netYesShares -= sz; netCashUsd += sz * px; } }
    else { if (isBuy) { netNoShares += sz; netCashUsd -= sz * px; } else { netNoShares -= sz; netCashUsd += sz * px; } }
    const wallet = String(t.proxy_wallet || t.proxyWallet || '').toLowerCase();
    if (wallet) walletVol.set(wallet, (walletVol.get(wallet) || 0) + tradeUsd);
    if (ts >= latestPreTs) { latestPreTs = ts; closingProb = idx === 0 ? px : 1 - px; }
  }
  return { pregameVolumeUsd, netYesShares, netNoShares, netCashUsd, pregameTrades, liveTradesSkipped, closingProb, partial: !reached, walletVol };
}

async function fetchKalshiTradesPregame(ticker: string, kickoffMs: number, maxPages = 10, deadlineMs = Date.now() + 40000) {
  let cursor = '', pages = 0, reached = false;
  const effectiveEndMs = Math.min(kickoffMs, Date.now());
  const stopMs = effectiveEndMs - 72 * 3600000;
  const maxTsSec = Math.max(0, Math.floor(effectiveEndMs / 1000) - 1);
  const minTsSec = Math.max(0, Math.floor(stopMs / 1000));

  let pregameVolumeUsd = 0, netYesShares = 0, netNoShares = 0, netCashUsd = 0, pregameTrades = 0, liveTradesSkipped = 0, latestPreTs = 0, maxSingleTradeUsd = 0;
  let closingProb: number | null = null;

  while (pages < maxPages && Date.now() < deadlineMs) {
    const url = `${KALSHI_BASE}/markets/trades?ticker=${encodeURIComponent(ticker)}&limit=1000&max_ts=${maxTsSec}&min_ts=${minTsSec}` + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');
    const j = (await fetchJsonSafe(url, 10000)) as { trades?: Array<Record<string, unknown>>; cursor?: string } | null;
    if (!j || !Array.isArray(j.trades)) break;
    let oldest = Infinity;
    for (const t of j.trades) {
      const count = Number(t.count_fp ?? t.count ?? 0);
      let yes = t.yes_price_dollars !== undefined ? Number(t.yes_price_dollars) : t.yes_price !== undefined ? Number(t.yes_price) / 100 : NaN;
      let no = t.no_price_dollars !== undefined ? Number(t.no_price_dollars) : t.no_price !== undefined ? Number(t.no_price) / 100 : NaN;
      if (Number.isNaN(yes) && !Number.isNaN(no)) yes = 1 - no;
      if (Number.isNaN(no) && !Number.isNaN(yes)) no = 1 - yes;
      const side = String(t.taker_side || '').toLowerCase();
      const ts = Date.parse(String(t.created_time || ''));
      if (!(count > 0) || !(yes > 0) || !(yes < 1) || Number.isNaN(ts) || (side !== 'yes' && side !== 'no')) continue;
      oldest = Math.min(oldest, ts);
      if (ts >= kickoffMs) { liveTradesSkipped++; continue; }
      pregameTrades++;
      const usd = side === 'yes' ? count * yes : count * no;
      pregameVolumeUsd += usd; netCashUsd -= usd;
      if (side === 'yes') netYesShares += count; else netNoShares += count;
      if (usd > maxSingleTradeUsd) maxSingleTradeUsd = usd;
      if (ts >= latestPreTs) { latestPreTs = ts; closingProb = yes; }
    }
    pages++;
    if (oldest < stopMs || !j.cursor || j.trades.length === 0) { reached = true; break; }
    cursor = String(j.cursor);
  }
  return { pregameVolumeUsd, netYesShares, netNoShares, netCashUsd, pregameTrades, liveTradesSkipped, closingProb, partial: !reached, maxSingleTradeUsd };
}

function oddsToNoVig3(hRaw: number | string | null | undefined, xRaw: number | string | null | undefined, aRaw: number | string | null | undefined) {
  const h = Number(hRaw), x = Number(xRaw), a = Number(aRaw);
  if (!(h > 1.01) || !(x > 1.01) || !(a > 1.01)) return null;
  const ih = 1 / h, ix = 1 / x, ia = 1 / a, sum = ih + ix + ia;
  return sum > 0 ? { h: ih / sum, x: ix / sum, a: ia / sum } : null;
}

function oddsToNoVig2(oRaw: number | string | null | undefined, uRaw: number | string | null | undefined): number | null {
  const o = Number(oRaw), u = Number(uRaw);
  if (!(o > 1.01) || !(u > 1.01)) return null;
  const io = 1 / o, iu = 1 / u, sum = io + iu;
  return sum > 0 ? io / sum : null;
}

/**
 * GET /api/admin/soccer-replay?mode=upcoming|past&days=5
 * Lists soccer matches across ALL 3 sources: Betfair Phase 1 (Supabase) + Polymarket + Kalshi.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.isAdmin) {
    return NextResponse.json({ ok: false, error: 'Chỉ Admin mới có quyền truy cập.' }, { status: 403 });
  }

  const mode: 'upcoming' | 'past' = (req.nextUrl.searchParams.get('mode') || 'past').trim().toLowerCase() === 'upcoming' ? 'upcoming' : 'past';
  const days = Math.max(1, Math.min(7, Number(req.nextUrl.searchParams.get('days') || (mode === 'upcoming' ? '3' : '5'))));
  const now = Date.now();
  const minIso = mode === 'upcoming' ? new Date(now - 2 * 3600000).toISOString() : new Date(now - days * 86400000).toISOString();
  const maxIso = mode === 'upcoming' ? new Date(now + (days + 2) * 86400000).toISOString() : new Date(now + 36 * 3600000).toISOString();

  const [polyBatches, kalshiGroups, bfFixtures, espnGames] = await Promise.all([
    Promise.all(
      POLY_SOCCER_SLUGS.map(async (s) => {
        const url =
          mode === 'upcoming'
            ? `${POLY_GAMMA}/events?tag_slug=${encodeURIComponent(s.slug)}&closed=false&active=true&limit=50&order=volume&ascending=false`
            : `${POLY_GAMMA}/events?tag_slug=${encodeURIComponent(s.slug)}&closed=true&limit=50&order=volume&ascending=false&end_date_min=${encodeURIComponent(minIso)}&end_date_max=${encodeURIComponent(maxIso)}`;
        const arr = await fetchJsonSafe(url, 10000);
        return { label: s.label, slug: s.slug, events: Array.isArray(arr) ? (arr as Array<Record<string, unknown>>) : [] };
      })
    ),
    fetchKalshiSoccer(mode, days),
    fetchBetfairFixturesWindow(mode, days),
    mode === 'past' ? fetchEspnScores(days) : Promise.resolve([] as EspnGame[]),
  ]);

  const seenEvent = new Set<string>();
  const matchedBfIds = new Set<string>();
  const matches: ReplayCandidateMatch[] = [];

  for (const batch of polyBatches) {
    for (const ev of batch.events) {
      const evId = String(ev.id || '');
      if (!evId || seenEvent.has(evId)) continue;
      const title = String(ev.title || '').trim();
      const pair = splitMatchTitle(title);
      if (!pair || /(women|u21|u20|u19|esoccer|efootball|nba|nfl|nhl|mlb|ncaa)/i.test(title)) continue;

      const rawMkts = (ev.markets as Array<Record<string, unknown>> | undefined) || [];
      const polyMarkets: RawPolyMarket[] = [];
      let totalVol = 0, startMs = NaN;

      for (const m of rawMkts) {
        const cid = String(m.conditionId || '');
        if (!cid) continue;
        const outs = parseJsonArr(m.outcomes).map(String);
        const prs = parseJsonArr(m.outcomePrices).map(Number);
        if (outs.length !== 2) continue;
        const vol = Number(m.volumeNum ?? m.volume ?? 0);
        const gst = String(m.gameStartTime || ev.startTime || '');
        const gm = Date.parse(gst);
        if (!Number.isNaN(gm) && (Number.isNaN(startMs) || gm < startMs)) startMs = gm;
        const mObj: RawPolyMarket = {
          conditionId: cid, question: String(m.question || ''),
          groupItemTitle: m.groupItemTitle ? String(m.groupItemTitle) : undefined,
          sportsMarketType: m.sportsMarketType ? String(m.sportsMarketType) : undefined,
          outcomes: outs, outcomePrices: prs, volume: Number.isFinite(vol) ? vol : 0,
          line: m.line !== undefined && m.line !== null ? Number(m.line) : null, gameStartTime: gst || null,
        };
        if (classifyPolyMarket(mObj, pair[0], pair[1])) { polyMarkets.push(mObj); totalVol += mObj.volume; }
      }

      if (polyMarkets.length === 0) continue;
      if (mode === 'past' && totalVol < 5000) continue;
      if (mode === 'upcoming' && totalVol < 1000) continue;
      seenEvent.add(evId);

      let homeTeam = pair[0], awayTeam = pair[1], leagueLabel = batch.label;
      let actualScore: { home: number; away: number; status: string } | null = null;

      if (mode === 'past') {
        const espnHit = espnGames.find((eg) => {
          if (!Number.isNaN(startMs) && Math.abs(eg.kickoffMs - startMs) > 20 * 3600000) return false;
          return (sameTeam(pair[0], eg.home) && sameTeam(pair[1], eg.away)) || (sameTeam(pair[0], eg.away) && sameTeam(pair[1], eg.home));
        });
        if (espnHit) {
          homeTeam = espnHit.home; awayTeam = espnHit.away; startMs = espnHit.kickoffMs;
          actualScore = { home: espnHit.home90, away: espnHit.away90, status: espnHit.status };
          if (espnHit.league && leagueLabel === 'Soccer') leagueLabel = espnHit.league;
        }
        if (Number.isNaN(startMs) || startMs > now - 2 * 3600000) continue;
      } else {
        if (Number.isNaN(startMs) || startMs < now - 15 * 60000 || startMs > now + days * 86400000) continue;
      }

      const bfHit = bfFixtures.find((bf) => {
        const bfKo = Date.parse(bf.kickoff_at);
        if (!Number.isNaN(bfKo) && Math.abs(bfKo - startMs) > 18 * 3600000) return false;
        return (sameTeam(homeTeam, bf.home_team) && sameTeam(awayTeam, bf.away_team)) || (sameTeam(homeTeam, bf.away_team) && sameTeam(awayTeam, bf.home_team));
      });
      if (bfHit) {
        matchedBfIds.add(bfHit.fixture_id);
        homeTeam = bfHit.home_team; awayTeam = bfHit.away_team;
        if (bfHit.league && leagueLabel === 'Soccer') leagueLabel = bfHit.league;
      }

      const kalHit = kalshiGroups.find((kg) => {
        if (kg.kickMs > 0 && Math.abs(kg.kickMs - startMs) > 18 * 3600000) return false;
        return (sameTeam(homeTeam, kg.homeGuess) && sameTeam(awayTeam, kg.awayGuess)) || (sameTeam(homeTeam, kg.awayGuess) && sameTeam(awayTeam, kg.homeGuess));
      });

      const poly1x2 = polyMarkets.filter((pm) => classifyPolyMarket(pm, homeTeam, awayTeam)?.kind === '1X2').sort((a, b) => b.volume - a.volume);
      const polyOther = polyMarkets.filter((pm) => classifyPolyMarket(pm, homeTeam, awayTeam)?.kind !== '1X2').sort((a, b) => b.volume - a.volume);
      const topPoly = [...poly1x2, ...polyOther].slice(0, 12);
      const bfVolEur = bfHit ? Math.round((Number(bfHit.latest_bf_vol_1x2) || 0) + (Number(bfHit.latest_bf_vol_ou) || 0)) : 0;

      matches.push({
        id: bfHit ? bfHit.fixture_id : evId,
        title: `${homeTeam} vs ${awayTeam}`,
        homeTeam, awayTeam, league: leagueLabel,
        kickoffIso: new Date(startMs).toISOString(),
        isUpcoming: mode === 'upcoming',
        actualScore,
        betfairFixtureId: bfHit ? bfHit.fixture_id : null,
        betfairVolEur: bfVolEur,
        betfairSnapCount: bfHit ? Number(bfHit.snapshot_count || 0) : 0,
        polyVolumeUsd: Math.round(totalVol),
        polyMarketCount: topPoly.length,
        polyMarkets: topPoly,
        kalshiVolumeUsd: kalHit ? Math.round(kalHit.volume) : 0,
        kalshiMarketCount: kalHit ? kalHit.markets.length : 0,
        kalshiMarkets: kalHit ? kalHit.markets.sort((a, b) => b.volume - a.volume).slice(0, 8) : [],
      });
    }
  }

  // Include Betfair Phase 1 fixtures that don't have a Polymarket event yet
  for (const bf of bfFixtures) {
    if (matchedBfIds.has(bf.fixture_id)) continue;
    const bfKo = Date.parse(bf.kickoff_at);
    if (Number.isNaN(bfKo)) continue;
    const bfVolEur = Math.round((Number(bf.latest_bf_vol_1x2) || 0) + (Number(bf.latest_bf_vol_ou) || 0));
    if (bfVolEur < 1000) continue;

    const kalHit = kalshiGroups.find((kg) => {
      if (kg.kickMs > 0 && Math.abs(kg.kickMs - bfKo) > 18 * 3600000) return false;
      return (sameTeam(bf.home_team, kg.homeGuess) && sameTeam(bf.away_team, kg.awayGuess)) || (sameTeam(bf.home_team, kg.awayGuess) && sameTeam(bf.away_team, kg.homeGuess));
    });

    matches.push({
      id: bf.fixture_id,
      title: `${bf.home_team} vs ${bf.away_team}`,
      homeTeam: bf.home_team, awayTeam: bf.away_team, league: bf.league || 'Soccer',
      kickoffIso: new Date(bfKo).toISOString(),
      isUpcoming: mode === 'upcoming',
      actualScore: null,
      betfairFixtureId: bf.fixture_id,
      betfairVolEur: bfVolEur,
      betfairSnapCount: Number(bf.snapshot_count || 0),
      polyVolumeUsd: 0, polyMarketCount: 0, polyMarkets: [],
      kalshiVolumeUsd: kalHit ? Math.round(kalHit.volume) : 0,
      kalshiMarketCount: kalHit ? kalHit.markets.length : 0,
      kalshiMarkets: kalHit ? kalHit.markets.sort((a, b) => b.volume - a.volume).slice(0, 8) : [],
    });
  }

  const deduped: ReplayCandidateMatch[] = [];
  const combinedScore = (x: ReplayCandidateMatch) => (x.betfairVolEur || 0) * 1.08 + x.polyVolumeUsd + x.kalshiVolumeUsd;
  for (const m of matches.sort((a, b) => combinedScore(b) - combinedScore(a))) {
    const dup = deduped.some(
      (x) => sameTeam(x.homeTeam, m.homeTeam) && sameTeam(x.awayTeam, m.awayTeam) && Math.abs(Date.parse(x.kickoffIso) - Date.parse(m.kickoffIso)) < 24 * 3600000
    );
    if (!dup) deduped.push(m);
  }

  return NextResponse.json({
    ok: true, mode, days, count: deduped.length,
    betfairLoaded: bfFixtures.length, espnLoaded: espnGames.length, kalshiEventsLoaded: kalshiGroups.length,
    matches: deduped.slice(0, 50),
  });
}

/**
 * POST /api/admin/soccer-replay
 * Runs full 3-source 10x10 Score Vector simulation (Betfair Phase 1 + Polymarket + Kalshi).
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.isAdmin) {
    return NextResponse.json({ ok: false, error: 'Chỉ Admin mới có quyền truy cập.' }, { status: 403 });
  }

  let body: { match?: ReplayCandidateMatch };
  try { body = (await req.json()) as { match?: ReplayCandidateMatch }; } catch {
    return NextResponse.json({ ok: false, error: 'Body JSON không hợp lệ.' }, { status: 400 });
  }

  const m = body.match;
  if (!m || !m.homeTeam || !m.awayTeam || !m.kickoffIso) {
    return NextResponse.json({ ok: false, error: 'Thiếu thông tin trận đấu cần phân tích.' }, { status: 400 });
  }
  const kickoffMs = Date.parse(m.kickoffIso);
  if (Number.isNaN(kickoffMs)) {
    return NextResponse.json({ ok: false, error: 'Giờ bóng lăn không hợp lệ.' }, { status: 400 });
  }

  const deadlineMs = Date.now() + 40000;

  // 0) Fetch Betfair Phase 1 fixture + pregame delta_vol snapshots from Supabase
  let bfFixtureRow: BfFixtureDbRow | null = null;
  let bfSnapshots: BetfairSnapshotInput[] = [];
  const supabase = getSupabaseAdmin();
  if (supabase && m.betfairFixtureId) {
    const [{ data: fRow }, { data: snapRows }] = await Promise.all([
      supabase
        .from('soccer_fixtures')
        .select('fixture_id, league, home_team, away_team, kickoff_at, latest_bf_vol_1x2, latest_bf_vol_ou, snapshot_count, closing_pin_h, closing_pin_x, closing_pin_a, closing_tot_line, closing_pin_over, closing_pin_under, closing_bf_h, closing_bf_x, closing_bf_a')
        .eq('fixture_id', m.betfairFixtureId)
        .maybeSingle(),
      supabase
        .from('soccer_bf_snapshots')
        .select('captured_at, mins_to_ko, market, line, side, bf_price, pin_price, cum_vol, delta_vol, delta_price, flow_type, is_anomaly')
        .eq('fixture_id', m.betfairFixtureId)
        .order('captured_at', { ascending: true })
        .limit(600),
    ]);
    if (fRow) bfFixtureRow = fRow as BfFixtureDbRow;
    if (Array.isArray(snapRows)) bfSnapshots = snapRows as BetfairSnapshotInput[];
  }

  // 1) Replay Polymarket pregame trades
  const polyWalletTotals = new Map<string, number>();
  const polyParsed: ParsedMarketSpec[] = [];
  const polyResults = await Promise.all(
    (m.polyMarkets || []).slice(0, 12).map(async (pm) => {
      const cls = classifyPolyMarket(pm, m.homeTeam, m.awayTeam);
      if (!cls) return null;
      const tr = await fetchPolyTradesPregame(pm.conditionId, kickoffMs, cls.kind === '1X2' ? 18 : 10, deadlineMs);
      let settled: 'YES' | 'NO' | null = null;
      if (pm.outcomePrices.length === 2) {
        if (pm.outcomePrices[0] > 0.9) settled = 'YES';
        else if (pm.outcomePrices[1] > 0.9) settled = 'NO';
      }
      return { pm, cls, tr, settled };
    })
  );

  let polyGrandVol = 0;
  for (const r of polyResults) {
    if (!r) continue;
    polyGrandVol += r.tr.pregameVolumeUsd;
    r.tr.walletVol.forEach((v, w) => polyWalletTotals.set(w, (polyWalletTotals.get(w) || 0) + v));
    polyParsed.push({
      id: r.pm.conditionId, title: r.pm.question || r.pm.groupItemTitle || r.pm.conditionId,
      kind: r.cls.kind, target: r.cls.target, line: r.cls.line, yesIsTarget: r.cls.yesIsTarget,
      closingProb: r.tr.closingProb, pregameVolumeUsd: Math.round(r.tr.pregameVolumeUsd),
      netYesShares: Math.round(r.tr.netYesShares * 100) / 100, netNoShares: Math.round(r.tr.netNoShares * 100) / 100,
      netCashUsd: Math.round(r.tr.netCashUsd * 100) / 100, pregameTrades: r.tr.pregameTrades,
      liveTradesSkipped: r.tr.liveTradesSkipped, partial: r.tr.partial, settledWinner: r.settled,
    });
  }
  let maxPolyWalletUsd = 0;
  polyWalletTotals.forEach((v) => { if (v > maxPolyWalletUsd) maxPolyWalletUsd = v; });
  const polyConcPct = polyGrandVol > 0 && maxPolyWalletUsd > 0 ? (maxPolyWalletUsd / polyGrandVol) * 100 : null;

  // 2) Replay Kalshi pregame trades
  const kalParsed: ParsedMarketSpec[] = [];
  let kalMaxSingleTrade = 0, kalGrandVol = 0;
  const kalResults = await Promise.all(
    (m.kalshiMarkets || []).slice(0, 8).map(async (km) => {
      const suffix = km.ticker.split('-').pop() || '';
      let kind: ParsedMarketKind | null = null, target = '', line: number | null = null;
      if (km.kind === 'GAME') {
        kind = '1X2';
        const sub = km.yesSubTitle || '';
        const titleHint = `${sub} ${km.title || ''}`;
        if (suffix === 'TIE' || /\btie\b|\bdraw\b/i.test(sub)) target = 'X';
        else if (sameTeam(sub, m.homeTeam)) target = 'H';
        else if (sameTeam(sub, m.awayTeam)) target = 'A';
        else if (!sub && sameTeam(titleHint, m.homeTeam) && !sameTeam(titleHint, m.awayTeam)) target = 'H';
        else if (!sub && sameTeam(titleHint, m.awayTeam) && !sameTeam(titleHint, m.homeTeam)) target = 'A';
        else return null;
      } else if (km.kind === 'TOTAL') {
        kind = 'OU'; target = 'O'; line = km.floorStrike ?? 2.5;
      }
      if (!kind) return null;
      const tr = await fetchKalshiTradesPregame(km.ticker, kickoffMs, 10, deadlineMs);
      return { km, kind, target, line, tr };
    })
  );

  for (const r of kalResults) {
    if (!r) continue;
    kalGrandVol += r.tr.pregameVolumeUsd;
    if (r.tr.maxSingleTradeUsd > kalMaxSingleTrade) kalMaxSingleTrade = r.tr.maxSingleTradeUsd;
    kalParsed.push({
      id: r.km.ticker, title: `${r.km.yesSubTitle || r.km.title} (${r.km.ticker})`,
      kind: r.kind, target: r.target, line: r.line, yesIsTarget: true,
      closingProb: r.tr.closingProb, pregameVolumeUsd: Math.round(r.tr.pregameVolumeUsd),
      netYesShares: Math.round(r.tr.netYesShares * 100) / 100, netNoShares: Math.round(r.tr.netNoShares * 100) / 100,
      netCashUsd: Math.round(r.tr.netCashUsd * 100) / 100, pregameTrades: r.tr.pregameTrades,
      liveTradesSkipped: r.tr.liveTradesSkipped, partial: r.tr.partial,
      settledWinner: r.km.result === 'YES' ? 'YES' : r.km.result === 'NO' ? 'NO' : null,
    });
  }
  const kalConcPct = kalGrandVol > 0 && kalMaxSingleTrade > 0 ? (kalMaxSingleTrade / kalGrandVol) * 100 : null;

  // 3) Fit Dixon-Coles benchmark (Priority: Pinnacle > Betfair > Polymarket/Kalshi)
  const pickCloseProb = (list: ParsedMarketSpec[], kind: ParsedMarketKind, target: string, line?: number): number | null => {
    const hit = list
      .filter((x) => x.kind === kind && x.target === target && (line === undefined || x.line === line) && x.closingProb !== null)
      .sort((a, b) => b.pregameVolumeUsd - a.pregameVolumeUsd)[0];
    return !hit || hit.closingProb === null ? null : hit.yesIsTarget ? hit.closingProb : 1 - hit.closingProb;
  };

  const pin1x2 = bfFixtureRow ? oddsToNoVig3(bfFixtureRow.closing_pin_h, bfFixtureRow.closing_pin_x, bfFixtureRow.closing_pin_a) : null;
  const bf1x2 = bfFixtureRow ? oddsToNoVig3(bfFixtureRow.closing_bf_h, bfFixtureRow.closing_bf_x, bfFixtureRow.closing_bf_a) : null;
  const pH = pickCloseProb(polyParsed, '1X2', 'H') ?? pickCloseProb(kalParsed, '1X2', 'H');
  const pX = pickCloseProb(polyParsed, '1X2', 'X') ?? pickCloseProb(kalParsed, '1X2', 'X');
  const pA = pickCloseProb(polyParsed, '1X2', 'A') ?? pickCloseProb(kalParsed, '1X2', 'A');
  const polyKal1x2 = pH !== null && pX !== null && pA !== null ? { h: pH, x: pX, a: pA } : null;

  const pinO25 =
    bfFixtureRow && bfFixtureRow.closing_tot_line !== null && Math.abs(Number(bfFixtureRow.closing_tot_line) - 2.5) < 0.05
      ? oddsToNoVig2(bfFixtureRow.closing_pin_over, bfFixtureRow.closing_pin_under)
      : null;
  const pO25 = pinO25 ?? pickCloseProb(polyParsed, 'OU', 'O', 2.5) ?? pickCloseProb(kalParsed, 'OU', 'O', 2.5);

  const chosen1x2 = pin1x2 ?? bf1x2 ?? polyKal1x2;
  const sourceNote = pin1x2
    ? 'Khớp mốc chuẩn từ giá Pinnacle trước trận (Pha 1)'
    : bf1x2
    ? 'Khớp mốc chuẩn từ giá Betfair trước trận (Pha 1)'
    : polyKal1x2
    ? 'Khớp mốc chuẩn từ giá đóng cửa trước trận (Taker)'
    : 'Ước lượng mặc định (thiếu đủ 3 cửa 1X2 trước trận)';

  const dcFit = fitDixonColes10(chosen1x2, pO25, sourceNote);

  // 4) Run 10x10 Vector Engine independently for all 3 sources
  const actual = m.actualScore ? { home: m.actualScore.home, away: m.actualScore.away } : null;
  const bfBuilt = buildBetfairReplaySummary(bfSnapshots, dcFit, actual);
  const polymarket = buildVenueReplaySummary('Polymarket', polyParsed, dcFit, actual, { maxPct: polyConcPct, type: 'wallet' });
  const kalshi = buildVenueReplaySummary('Kalshi', kalParsed, dcFit, actual, { maxPct: kalConcPct, type: 'trade' });

  return NextResponse.json({
    ok: true,
    match: {
      id: m.id, title: m.title, homeTeam: m.homeTeam, awayTeam: m.awayTeam,
      league: m.league, kickoffIso: m.kickoffIso, isUpcoming: Boolean(m.isUpcoming), actualScore: m.actualScore,
    },
    model: {
      lambdaHome: dcFit.lambdaHome, lambdaAway: dcFit.lambdaAway, rho: dcFit.rho,
      pH: Number((dcFit.pH * 100).toFixed(1)), pX: Number((dcFit.pX * 100).toFixed(1)),
      pA: Number((dcFit.pA * 100).toFixed(1)), pO25: Number((dcFit.pO25 * 100).toFixed(1)),
      fairAhHome: dcFit.fairAhHome, fairOuLine: dcFit.fairOuLine,
      probGrid10: dcFit.probGrid10.map((row) => row.map((v) => Number(v.toFixed(6)))),
      sourceNote: dcFit.sourceNote,
    },
    betfair: bfBuilt.summary,
    betfairSignals: bfBuilt.signals,
    polymarket,
    kalshi,
  });
}
