import type { BookMapRow, MatchRow, Sport } from './supabase';
import { formatSigned, parsePctNumber } from './format';
import { formatTeamFull, formatTeamShort } from './teams';
import { ecDict, sanitizeBookmakerNames, type Lang } from './i18n';

const DOMAIN_TEXT = 'sirhandi-web.vercel.app';
const FONT_STACK =
  '"Inter", "Noto Sans", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif';

interface NormalizedCell {
  valid: boolean;
  val: number | null;
  dispVal: number | null;
  dispText: string;
}

interface RowSpec {
  line1: string;
  line2?: string;
  line2Muted?: boolean;
  inlineDesc: string;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function setFont(
  ctx: CanvasRenderingContext2D,
  size: number,
  weight: '700' | '600' | '500' = '700'
) {
  ctx.font = `${weight} ${size}px ${FONT_STACK}`;
}

function fitFontText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: '700' | '600' | '500' = '700'
): { text: string; size: number } {
  let size = startSize;
  while (size > minSize) {
    setFont(ctx, size, weight);
    if (ctx.measureText(text).width <= maxWidth) {
      return { text, size };
    }
    size -= 1;
  }
  setFont(ctx, minSize, weight);
  let trimmed = text;
  while (trimmed.length > 4 && ctx.measureText(trimmed + '…').width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return {
    text: trimmed === text ? text : trimmed.trimEnd() + '…',
    size: minSize,
  };
}

function wrapTwoLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  size: number,
  weight: '700' | '600' | '500' = '500'
): string[] {
  setFont(ctx, size, weight);
  if (ctx.measureText(text).width <= maxWidth) return [text];

  // Try splitting on ' · ' first for clean natural breaks
  if (text.includes(' · ')) {
    const [a, b] = text.split(' · ', 2);
    if (ctx.measureText(a).width <= maxWidth && ctx.measureText(b).width <= maxWidth) {
      return [a, b];
    }
  }

  const words = text.split(' ');
  if (words.length <= 1) {
    return [fitFontText(ctx, text, maxWidth, size, Math.max(12, size - 3), weight).text];
  }
  let line1 = '';
  let idx = 0;
  while (idx < words.length) {
    const candidate = line1 ? `${line1} ${words[idx]}` : words[idx];
    if (ctx.measureText(candidate).width <= maxWidth) {
      line1 = candidate;
      idx++;
    } else {
      break;
    }
  }
  if (!line1) {
    line1 = words[0];
    idx = 1;
  }
  const rest = words.slice(idx).join(' ');
  const fitted2 = fitFontText(ctx, rest, maxWidth, size, size, weight).text;
  return [line1, fitted2];
}

// ==================== MONEY FORMATTING (UNIFIED RULE, NO $0K, NO $0.6K) ====================
export function roundDisplayMoney(val: number): number {
  const av = Math.abs(val);
  const sign = val < 0 ? -1 : 1;
  if (av < 0.5) return 0;
  if (av < 1000) return sign * Math.round(av);
  if (av < 1_000_000) {
    const k = Math.round(av / 1000);
    if (k >= 1000) return sign * 1_000_000;
    return sign * k * 1000;
  }
  return sign * Math.round((av / 1_000_000) * 10) * 100_000;
}

export function formatExportMoneyUnsigned(val: number): string {
  const r = Math.abs(roundDisplayMoney(val));
  if (r === 0) return '$0';
  if (r < 1000) return `$${r}`;
  if (r < 1_000_000) return `$${Math.round(r / 1000)}K`;
  const m = (r / 1_000_000).toFixed(1).replace(/\.0$/, '');
  return `$${m}M`;
}

export function formatExportMoneySigned(val: number): string {
  const r = roundDisplayMoney(val);
  if (r === 0) return '$0';
  const sign = r > 0 ? '+' : '-';
  return `${sign}${formatExportMoneyUnsigned(r)}`;
}

// ==================== TIMEZONE FORMATTING (REAL Intl.DateTimeFormat) ====================
function parseValidDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getDatePart(parts: Intl.DateTimeFormatPart[], type: string): string {
  return parts.find((p) => p.type === type)?.value || '';
}

function formatExportTimeLine(
  sportLabel: string,
  kickoffIso: string | null | undefined,
  updatedIso: string | null | undefined,
  lang: Lang
): string {
  const ec = ecDict(lang);
  const ko = parseValidDate(kickoffIso);
  const upd = parseValidDate(updatedIso);
  const segments: string[] = [sportLabel];

  if (lang === 'en') {
    const tz = 'America/New_York';
    if (ko) {
      const dateStr = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        month: 'short',
        day: 'numeric',
      }).format(ko);
      const timeStr = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZoneName: 'short',
      }).format(ko);
      segments.push(dateStr, timeStr);
    }
    if (upd) {
      const updStr = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZoneName: 'short',
      }).format(upd);
      segments.push(`${ec.updatedPrefix} ${updStr}`);
    }
    return segments.join(' · ');
  }

  if (lang === 'vi') {
    const tz = 'Asia/Ho_Chi_Minh';
    if (ko) {
      const dp = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        day: '2-digit',
        month: '2-digit',
      }).formatToParts(ko);
      const dateStr = `${getDatePart(dp, 'day')}/${getDatePart(dp, 'month')}`;
      const tp = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(ko);
      const timeStr = `${getDatePart(tp, 'hour')}:${getDatePart(tp, 'minute')} giờ VN`;
      segments.push(dateStr, timeStr);
    }
    if (upd) {
      const tp = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(upd);
      segments.push(`${ec.updatedPrefix} ${getDatePart(tp, 'hour')}:${getDatePart(tp, 'minute')}`);
    }
    return segments.join(' · ');
  }

  // ZH (Asia/Shanghai)
  const tz = 'Asia/Shanghai';
  if (ko) {
    const dp = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(ko);
    const dateStr = `${getDatePart(dp, 'month')}月${getDatePart(dp, 'day')}日`;
    const tp = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(ko);
    const timeStr = `${getDatePart(tp, 'hour')}:${getDatePart(tp, 'minute')} 北京时间`;
    segments.push(dateStr, timeStr);
  }
  if (upd) {
    const tp = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(upd);
    segments.push(`${ec.updatedPrefix} ${getDatePart(tp, 'hour')}:${getDatePart(tp, 'minute')}`);
  }
  return segments.join(' · ');
}

// ==================== PLAIN LANGUAGE HELPERS (NO SPREAD/COVER/OVER/UNDER) ====================
function isHalfLine(line: number): boolean {
  return Math.abs((Math.abs(line) % 1) - 0.5) < 0.01;
}

function formatPlainMarginCondition(lang: Lang, teamShort: string, line: number): string {
  const ec = ecDict(lang);
  if (isHalfLine(line)) {
    if (line < 0) {
      const n = Math.ceil(Math.abs(line));
      if (lang === 'en') return `${teamShort} win by ${n}+`;
      if (lang === 'vi') return `${teamShort} thắng từ ${n} điểm`;
      return `${teamShort}至少赢${n}分`;
    }
    const n = Math.floor(Math.abs(line));
    if (lang === 'en') {
      return n === 1
        ? `${teamShort} win or lose by 1`
        : `${teamShort} win or lose by ${n} or less`;
    }
    if (lang === 'vi') return `${teamShort} không thua quá ${n} điểm`;
    return `${teamShort}赢球或最多输${n}分`;
  }
  // Whole-integer line fallback: do NOT invent push/tie phrasing
  if (line === 0) {
    return lang === 'zh' ? `${teamShort}${ec.winWord}` : `${teamShort} ${ec.winWord}`;
  }
  return `${teamShort} ${formatSigned(line)}`;
}

function formatPlainTotalBound(side: 'LOW' | 'HIGH', line: number): string {
  if (isHalfLine(line)) {
    return side === 'LOW' ? `≤${Math.floor(line)}` : `≥${Math.ceil(line)}`;
  }
  return side === 'LOW' ? `≤${line}` : `≥${line}`;
}

function normalizeColRange(raw: string | undefined | null): string {
  return String(raw || '')
    .trim()
    .replace(/[–—]/g, '-')
    .replace(/≤\s+/g, '≤')
    .replace(/≥\s+/g, '≥')
    .replace(/\s*-\s*/g, '-');
}

function normalizeMarginRange(raw: string | undefined | null): string {
  const s = String(raw || '')
    .trim()
    .replace(/[–—]/g, '-')
    .replace(/\s*-\s*/g, '-');
  const eq = s.match(/^(\d+)-(\d+)$/);
  if (eq && eq[1] === eq[2]) return eq[1];
  return s;
}

function resolveTeamShortFromText(
  sport: Sport,
  rawTeam: string,
  homeCode: string,
  awayCode: string
): string {
  const clean = rawTeam.trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  const hFull = formatTeamFull(sport, homeCode);
  const hShort = formatTeamShort(sport, homeCode);
  const aFull = formatTeamFull(sport, awayCode);
  const aShort = formatTeamShort(sport, awayCode);

  if (
    low === homeCode.toLowerCase() ||
    low === hFull.toLowerCase() ||
    low === hShort.toLowerCase() ||
    hFull.toLowerCase().includes(low)
  ) {
    return hShort;
  }
  if (
    low === awayCode.toLowerCase() ||
    low === aFull.toLowerCase() ||
    low === aShort.toLowerCase() ||
    aFull.toLowerCase().includes(low)
  ) {
    return aShort;
  }
  return formatTeamShort(sport, clean);
}

interface NeedsChips {
  chip1Label: string;
  chip1Value: string;
  chip2Label?: string;
  chip2Value?: string;
}

function buildNeedsChips(
  match: MatchRow,
  bm: BookMapRow,
  lang: Lang
): NeedsChips | null {
  const ec = ecDict(lang);
  const rawNeeds = sanitizeBookmakerNames(lang, bm.summary?.vegas_needs || '');
  const isSoccer = bm.sport === 'SOCCER';

  if (isSoccer) {
    const homeShort = formatTeamShort('SOCCER', match.home_team);
    const awayShort = formatTeamShort('SOCCER', match.away_team);
    let resultVal = '';
    let goalsVal = '';

    if (rawNeeds) {
      const parts = rawNeeds.split('|').map((p) => p.trim()).filter(Boolean);
      for (const p of parts) {
        const totMatch = p.match(/(?:Under|Xỉu|Over|Tài)\s*(\d+(?:\.\d+)?)/i);
        if (totMatch) {
          const isLow = /^(?:Under|Xỉu)/i.test(totMatch[0]);
          goalsVal = formatPlainTotalBound(isLow ? 'LOW' : 'HIGH', Number(totMatch[1]));
          continue;
        }
        // Clean 1X2 / Result phrasing without forbidden words
        let cleaned = p
          .replace(/^(?:1X2|Result|Kết quả|赛果)\s*:\s*/i, '')
          .replace(/\b(?:Chủ|Home)\b/gi, lang === 'zh' ? `${homeShort}${ec.winWord}` : `${homeShort} ${ec.winWord}`)
          .replace(/\b(?:Khách|Away)\b/gi, lang === 'zh' ? `${awayShort}${ec.winWord}` : `${awayShort} ${ec.winWord}`)
          .replace(/\b(?:Hòa|Draw)\b/gi, ec.drawWord)
          .replace(/\((?:H|A|X)\)/gi, '')
          .replace(/\s{2,}/g, ' ')
          .trim();
        if (cleaned) resultVal = cleaned;
      }
    }

    if (!resultVal && !goalsVal) return null;
    if (resultVal && goalsVal) {
      return {
        chip1Label: ec.chipResult,
        chip1Value: resultVal,
        chip2Label: ec.chipGoals,
        chip2Value: goalsVal,
      };
    }
    if (resultVal) {
      return { chip1Label: ec.chipResult, chip1Value: resultVal };
    }
    return { chip1Label: ec.chipGoals, chip1Value: goalsVal };
  }

  // US Sports: translate existing vegas_needs direction ONLY (never re-pick by P/L sign!)
  let marginVal = '';
  let totalVal = '';

  if (rawNeeds) {
    const spdMatch = rawNeeds.match(/(?:Spd|Spread)\s*:\s*([^|]+)/i);
    if (spdMatch) {
      const seg = spdMatch[1].trim();
      if (/^(?:Cân bằng|Balanced|None|Không có)$/i.test(seg)) {
        marginVal = /Cân bằng|Balanced/i.test(seg) ? ec.balanced : '';
      } else {
        const m = seg.match(/^(.+?)\s*([+-]?\d+(?:\.\d+)?)\s*$/);
        if (m) {
          const teamShort = resolveTeamShortFromText(
            bm.sport,
            m[1],
            match.home_team,
            match.away_team
          );
          const line = Number(m[2]);
          if (teamShort && !Number.isNaN(line)) {
            marginVal = formatPlainMarginCondition(lang, teamShort, line);
          }
        }
      }
    }

    const totMatch = rawNeeds.match(/(?:Tot|Total)\s*:\s*([^|]+)/i);
    if (totMatch) {
      const seg = totMatch[1].trim();
      const tm = seg.match(/(Under|Xỉu|Over|Tài)\s*(\d+(?:\.\d+)?)/i);
      if (tm) {
        const isLow = /^(?:Under|Xỉu)$/i.test(tm[1]);
        const line = Number(tm[2]);
        if (!Number.isNaN(line)) {
          totalVal = formatPlainTotalBound(isLow ? 'LOW' : 'HIGH', line);
        }
      }
    }
  }

  if (!marginVal && !totalVal) return null;
  if (marginVal && totalVal) {
    return {
      chip1Label: ec.chipMargin,
      chip1Value: marginVal,
      chip2Label: ec.chipTotal,
      chip2Value: totalVal,
    };
  }
  if (marginVal) return { chip1Label: ec.chipMargin, chip1Value: marginVal };
  return { chip1Label: ec.chipTotal, chip1Value: totalVal };
}

// ==================== ROW LABELS (PLAIN, NO "no cov", NO "1-1") ====================
function buildUsRowSpec(
  lang: Lang,
  rowKey: string,
  rawRange: string,
  favShort: string,
  dogShort: string
): RowSpec {
  const ec = ecDict(lang);
  const range = normalizeMarginRange(rawRange);

  if (rowKey === 'DOG_WIN' || /^Win$/i.test(range)) {
    if (lang === 'en') {
      return {
        line1: `${dogShort} win`,
        line2: ec.anyMarginSub,
        line2Muted: true,
        inlineDesc: `${dogShort} ${ec.anyMarginInline}`,
      };
    }
    if (lang === 'vi') {
      return {
        line1: `${dogShort} thắng`,
        line2: ec.anyMarginSub,
        line2Muted: true,
        inlineDesc: `${dogShort} ${ec.anyMarginInline}`,
      };
    }
    return {
      line1: `${dogShort}${ec.winWord}`,
      line2: ec.anyMarginSub,
      line2Muted: true,
      inlineDesc: `${dogShort}${ec.anyMarginInline}`,
    };
  }

  // Plus range (e.g. "10+", "18+")
  const plusMatch = range.match(/^(\d+)\+$/);
  if (plusMatch || rowKey === 'FAV_BLOWOUT') {
    const n = plusMatch ? plusMatch[1] : range.replace(/\D/g, '') || '10';
    if (lang === 'en') {
      return {
        line1: `${favShort} by ${n}+`,
        inlineDesc: `${favShort} by ${n}+`,
      };
    }
    if (lang === 'vi') {
      return {
        line1: `${favShort} thắng`,
        line2: `từ ${n} điểm`,
        inlineDesc: `${favShort} thắng từ ${n} điểm`,
      };
    }
    return {
      line1: `${favShort}赢${n}分以上`,
      inlineDesc: `${favShort}赢${n}分以上`,
    };
  }

  // Exact single point (e.g. "1" or normalized from "1-1") or band (e.g. "2-9", "1-2", "1-10")
  if (lang === 'en') {
    return {
      line1: `${favShort} by ${range}`,
      inlineDesc: `${favShort} by ${range}`,
    };
  }
  if (lang === 'vi') {
    return {
      line1: `${favShort} thắng`,
      line2: `${range} điểm`,
      inlineDesc: `${favShort} thắng ${range} điểm`,
    };
  }
  return {
    line1: `${favShort}赢${range}分`,
    inlineDesc: `${favShort}赢${range}分`,
  };
}

// ==================== RANGE MERGING FOR TIED MAX / MIN CELLS ====================
function parseColRangeBounds(range: string): { low: number | null; high: number | null } | null {
  const s = normalizeColRange(range);
  const le = s.match(/^≤(\d+)$/);
  if (le) return { low: null, high: Number(le[1]) };
  const ge = s.match(/^≥(\d+)$/);
  if (ge) return { low: Number(ge[1]), high: null };
  const band = s.match(/^(\d+)-(\d+)$/);
  if (band) return { low: Number(band[1]), high: Number(band[2]) };
  return null;
}

function mergeContiguousRanges(colRanges: string[], colIndices: number[]): string | null {
  if (colIndices.length === 0) return null;
  if (colIndices.length === 1) return normalizeColRange(colRanges[colIndices[0]]);

  const sorted = [...colIndices].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] !== sorted[i - 1] + 1) return null;
  }

  const first = parseColRangeBounds(colRanges[sorted[0]]);
  const last = parseColRangeBounds(colRanges[sorted[sorted.length - 1]]);
  if (!first || !last) return null;

  if (first.low === null && last.high !== null) return `≤${last.high}`;
  if (first.low !== null && last.high === null) return `≥${first.low}`;
  if (first.low !== null && last.high !== null) return `${first.low}-${last.high}`;
  // Covers all possible totals (-Infinity .. +Infinity)
  return '';
}

function buildExtremeSummary(
  matched: Array<{ r: number; c: number }>,
  rowSpecs: RowSpec[],
  colRanges: string[],
  isSoccer: boolean,
  lang: Lang
): string {
  if (matched.length === 0) return '';
  const ec = ecDict(lang);
  const totalPrefix = isSoccer ? ec.goalsPrefix : ec.totalPrefix;

  const firstRow = matched[0].r;
  const sameRow = matched.every((m) => m.r === firstRow);
  const colSet = Array.from(new Set(matched.map((m) => m.c))).sort((a, b) => a - b);

  let chosenRow = firstRow;
  let mergedRange: string | null = null;

  if (sameRow && colSet.length > 1) {
    mergedRange = mergeContiguousRanges(colRanges, colSet);
  }
  if (mergedRange === null) {
    // Not contiguous or different rows -> pick first cell (row-major order)
    chosenRow = matched[0].r;
    mergedRange = colRanges[matched[0].c] ? normalizeColRange(colRanges[matched[0].c]) : '';
  }

  const rowDesc = rowSpecs[chosenRow]?.inlineDesc || '';
  if (!mergedRange) return rowDesc;

  const totalPart =
    lang === 'zh' ? `${totalPrefix}${mergedRange}` : `${totalPrefix} ${mergedRange}`;
  return rowDesc ? `${rowDesc} · ${totalPart}` : totalPart;
}

// ==================== SIGN-BASED COLORS ====================
function boxPaletteBySign(val: number | null): {
  bg: string;
  border: string;
  numColor: string;
  textColor: string;
} {
  if (val === null || roundDisplayMoney(val) === 0) {
    return {
      bg: '#1E2533',
      border: '#475569',
      numColor: '#CBD5E1',
      textColor: '#CBD5E1',
    };
  }
  if (val > 0) {
    return {
      bg: '#0E2820',
      border: '#22C55E',
      numColor: '#4ADE80',
      textColor: '#BBF7D0',
    };
  }
  return {
    bg: '#2E131B',
    border: '#EF4444',
    numColor: '#F87171',
    textColor: '#FECACA',
  };
}

function heatCellFill(val: number | null, maxAbs: number): string {
  if (val === null) return '#131824';
  const r = roundDisplayMoney(val);
  if (r === 0) return '#2A3241';
  const ratio = maxAbs > 0 ? Math.min(1, Math.abs(r) / maxAbs) : 1;
  if (r > 0) {
    const a = 0.32 + 0.52 * ratio;
    return `rgba(22, 163, 74, ${a.toFixed(2)})`;
  }
  // Keep strong red floor so even small negatives are clearly red!
  const a = 0.38 + 0.50 * ratio;
  return `rgba(195, 32, 42, ${a.toFixed(2)})`;
}

// ==================== MAIN EXPORT CARD RENDERER (UNIFIED TEMPLATE) ====================
export async function downloadMatchBookMapCard(
  match: MatchRow,
  bm: BookMapRow,
  mode: 'grid4x4' | 'dynamic' | 'soccer',
  lang: Lang = 'vi',
  snapMode: 'PREGAME' | 'INGAME' | 'DELTA' = 'PREGAME'
) {
  const ec = ecDict(lang);
  const isSoccer = bm.sport === 'SOCCER';
  const grid4 = !isSoccer ? bm.matrix_2d?.grid_4x4 || null : null;
  const dyn =
    !isSoccer ? bm.matrix_2d?.dynamic || (bm.matrix_2d?.rows ? bm.matrix_2d : null) : null;

  const homeFull = formatTeamFull(bm.sport, match.home_team);
  const awayFull = formatTeamFull(bm.sport, match.away_team);
  const homeShort = formatTeamShort(bm.sport, match.home_team);
  const awayShort = formatTeamShort(bm.sport, match.away_team);

  // Build unified matrix structure (rows, cols, cells, totalBoxes, bottomBars)
  let rowSpecs: RowSpec[] = [];
  let colRanges: string[] = [];
  let normCells: NormalizedCell[][] = [];
  let totalBoxes: Array<{ range: string; val: number }> = [];
  let bottomBars: Array<{ cond: string; val: number }> = [];

  if (!isSoccer && grid4 && (mode === 'grid4x4' || !dyn)) {
    const favCode = grid4.fav_team || match.home_team;
    const dogCode =
      grid4.dog_team || (favCode === match.home_team ? match.away_team : match.home_team);
    const favShort = formatTeamShort(bm.sport, favCode);
    const dogShort = formatTeamShort(bm.sport, dogCode);

    const g4Rows = grid4.rows;
    const g4Cols = grid4.cols;
    const g4Cells = grid4.cells;
    rowSpecs = g4Rows.map((r) => buildUsRowSpec(lang, r.key, r.range, favShort, dogShort));
    colRanges = g4Cols.map((c) => normalizeColRange(c.range));
    normCells = g4Rows.map((_, i) =>
      g4Cols.map((__, j) => {
        const c = g4Cells[i]?.[j];
        if (!c || !c.valid || c.ev_pl === null || Number.isNaN(Number(c.ev_pl))) {
          return { valid: false, val: null, dispVal: null, dispText: '' };
        }
        const v = Number(c.ev_pl);
        return {
          valid: true,
          val: v,
          dispVal: roundDisplayMoney(v),
          dispText: formatExportMoneySigned(v),
        };
      })
    );

    if (grid4.marginals?.under && grid4.marginals?.over && grid4.total_line != null) {
      const uVal = grid4.marginals.under.ev_pl;
      const oVal = grid4.marginals.over.ev_pl;
      if (uVal !== null && oVal !== null) {
        totalBoxes = [
          { range: formatPlainTotalBound('LOW', grid4.total_line), val: Number(uVal) },
          { range: formatPlainTotalBound('HIGH', grid4.total_line), val: Number(oVal) },
        ];
      }
    }

    if (
      grid4.marginals?.fav_cover &&
      grid4.marginals?.dog_cover &&
      grid4.fav_spread !== null &&
      grid4.fav_spread !== undefined
    ) {
      const fVal = grid4.marginals.fav_cover.ev_pl;
      const dVal = grid4.marginals.dog_cover.ev_pl;
      if (fVal !== null && dVal !== null) {
        bottomBars = [
          {
            cond: formatPlainMarginCondition(lang, favShort, grid4.fav_spread),
            val: Number(fVal),
          },
          {
            cond: formatPlainMarginCondition(lang, dogShort, -grid4.fav_spread),
            val: Number(dVal),
          },
        ];
      }
    }
  } else if (isSoccer && bm.matrix_2d?.pl) {
    const pl = bm.matrix_2d.pl;
    const ou = bm.matrix_2d.ou;
    const line = bm.matrix_2d.line ?? 2.5;
    const keys: Array<'H' | 'X' | 'A'> = ['H', 'X', 'A'];

    rowSpecs = keys.map((k) => {
      if (k === 'H') {
        const txt = lang === 'zh' ? `${homeShort}${ec.winWord}` : `${homeShort} ${ec.winWord}`;
        return { line1: txt, inlineDesc: txt };
      }
      if (k === 'X') {
        return { line1: ec.drawWord, inlineDesc: ec.drawWord };
      }
      const txt = lang === 'zh' ? `${awayShort}${ec.winWord}` : `${awayShort} ${ec.winWord}`;
      return { line1: txt, inlineDesc: txt };
    });

    if (ou) {
      const lowBound = formatPlainTotalBound('LOW', line);
      const highBound = formatPlainTotalBound('HIGH', line);
      colRanges = [lowBound, highBound];
      normCells = keys.map((k) => {
        const vals = [Number(pl[k]) + Number(ou.U), Number(pl[k]) + Number(ou.O)];
        return vals.map((v) => ({
          valid: !Number.isNaN(v),
          val: Number.isNaN(v) ? null : v,
          dispVal: Number.isNaN(v) ? null : roundDisplayMoney(v),
          dispText: Number.isNaN(v) ? '' : formatExportMoneySigned(v),
        }));
      });
      totalBoxes = [
        { range: lowBound, val: Number(ou.U) },
        { range: highBound, val: Number(ou.O) },
      ];
      bottomBars = keys.map((k, idx) => ({
        cond: rowSpecs[idx].inlineDesc,
        val: Number(pl[k]),
      }));
    } else {
      colRanges = [''];
      normCells = keys.map((k) => {
        const v = Number(pl[k]);
        return [
          {
            valid: !Number.isNaN(v),
            val: Number.isNaN(v) ? null : v,
            dispVal: Number.isNaN(v) ? null : roundDisplayMoney(v),
            dispText: Number.isNaN(v) ? '' : formatExportMoneySigned(v),
          },
        ];
      });
    }
  } else if (dyn && dyn.rows && dyn.cols && dyn.cells) {
    const dynRows = dyn.rows;
    const dynCols = dyn.cols;
    const dynCells = dyn.cells;
    const favCode = dyn.fav_team || match.home_team;
    const dogCode =
      dyn.dog_team || (favCode === match.home_team ? match.away_team : match.home_team);
    const favShort = formatTeamShort(bm.sport, favCode);
    const dogShort = formatTeamShort(bm.sport, dogCode);
    const favLine = dyn.fav_spread;

    rowSpecs = dynRows.map((r) => {
      if (r.key === 'FAV_COV' && favLine != null) {
        const c = formatPlainMarginCondition(lang, favShort, favLine);
        return { line1: c, inlineDesc: c };
      }
      if (r.key === 'DOG_COV' && favLine != null) {
        const c = formatPlainMarginCondition(lang, dogShort, -favLine);
        return { line1: c, inlineDesc: c };
      }
      if (r.key === 'FAV_WIN_NO_COV' && favLine != null) {
        const maxNoCov = Math.max(1, Math.floor(Math.abs(favLine)));
        const rng = maxNoCov === 1 ? '1' : `1-${maxNoCov}`;
        return buildUsRowSpec(lang, r.key, rng, favShort, dogShort);
      }
      if (r.key === 'DOG_WIN') {
        return buildUsRowSpec(lang, r.key, 'Win', favShort, dogShort);
      }
      const fb = sanitizeBookmakerNames(lang, r.short || r.label || '');
      return { line1: fb, inlineDesc: fb };
    });
    colRanges = dynCols.map((c) => normalizeColRange(c.range || ''));
    normCells = dynRows.map((_, i) =>
      dynCols.map((__, j) => {
        const c = dynCells[i]?.[j];
        if (!c || !c.valid || c.ev_pl === null || Number.isNaN(Number(c.ev_pl))) {
          return { valid: false, val: null, dispVal: null, dispText: '' };
        }
        const v = Number(c.ev_pl);
        return {
          valid: true,
          val: v,
          dispVal: roundDisplayMoney(v),
          dispText: formatExportMoneySigned(v),
        };
      })
    );
  }

  // Compute Dream & Nightmare from rounded displayed values
  let maxDisp = -Infinity;
  let minDisp = Infinity;
  let maxAbs = 1;
  for (let i = 0; i < normCells.length; i++) {
    for (let j = 0; j < normCells[i].length; j++) {
      const c = normCells[i][j];
      if (!c.valid || c.dispVal === null) continue;
      if (c.dispVal > maxDisp) maxDisp = c.dispVal;
      if (c.dispVal < minDisp) minDisp = c.dispVal;
      if (Math.abs(c.dispVal) > maxAbs) maxAbs = Math.abs(c.dispVal);
    }
  }

  const dreamCells: Array<{ r: number; c: number }> = [];
  const nightmareCells: Array<{ r: number; c: number }> = [];
  if (maxDisp > -Infinity) {
    for (let i = 0; i < normCells.length; i++) {
      for (let j = 0; j < normCells[i].length; j++) {
        const c = normCells[i][j];
        if (!c.valid || c.dispVal === null) continue;
        if (c.dispVal === maxDisp) dreamCells.push({ r: i, c: j });
        if (c.dispVal === minDisp && minDisp !== maxDisp) nightmareCells.push({ r: i, c: j });
      }
    }
  }

  const hasMatrix = normCells.length > 0 && colRanges.length > 0 && maxDisp > -Infinity;
  const dreamVal = dreamCells.length > 0 ? maxDisp : null;
  const nightmareVal = nightmareCells.length > 0 ? minDisp : null;
  const dreamDesc = buildExtremeSummary(dreamCells, rowSpecs, colRanges, isSoccer, lang);
  const nightmareDesc = buildExtremeSummary(nightmareCells, rowSpecs, colRanges, isSoccer, lang);

  const needsChips = buildNeedsChips(match, bm, lang);
  const hasExtremes = dreamVal !== null && nightmareVal !== null;
  const hasTotalBoxes = totalBoxes.length === 2;
  const hasBottomBars = bottomBars.length >= 2;

  // Betting Splits & Server-Computed Flow Direction (NBA / NFL only)
  const tData = match.teaser_data || {};
  const vData = match.vip_data;
  const bmSum = bm.summary || {};
  const spdBetsPct = !isSoccer ? parsePctNumber(bmSum.spd_bets_home_pct ?? vData?.spd_bets_home) : null;
  const spdMoneyPct = !isSoccer ? parsePctNumber(bmSum.spd_money_home_pct ?? vData?.spd_money_home) : null;
  const totBetsPct = !isSoccer ? parsePctNumber(bmSum.tot_bets_over_pct ?? vData?.tot_bets_over) : null;
  const totMoneyPct = !isSoccer ? parsePctNumber(bmSum.tot_money_over_pct ?? vData?.tot_money_over) : null;
  const hasSpdSplit = spdBetsPct !== null || spdMoneyPct !== null;
  const hasTotSplit = totBetsPct !== null || totMoneyPct !== null;
  const flowDir = !isSoccer ? bmSum.splits_direction || null : null;
  const hasSplitsCard = !isSoccer && (hasSpdSplit || hasTotSplit || Boolean(flowDir));

  // Build plain-language directional conclusion string for Export Card PNG (zero R1-R5 / T1 / jargon)
  const spdNowNum =
    tData.spd_now !== null && tData.spd_now !== undefined && tData.spd_now !== ''
      ? Number(tData.spd_now)
      : NaN;
  const totNowNum =
    tData.tot_now !== null && tData.tot_now !== undefined && tData.tot_now !== ''
      ? Number(tData.tot_now)
      : NaN;

  const flowDirParts: string[] = [];
  if (flowDir) {
    if (flowDir.spread_side) {
      const sideTeam = flowDir.spread_side === 'HOME' ? homeShort : awayShort;
      if (!Number.isNaN(spdNowNum)) {
        const lineForSide = flowDir.spread_side === 'HOME' ? spdNowNum : -spdNowNum;
        flowDirParts.push(formatPlainMarginCondition(lang, sideTeam, lineForSide));
      } else {
        flowDirParts.push(sideTeam);
      }
    } else if (flowDir.spread_strength === 'CONFLICT') {
      flowDirParts.push(`${ec.chipMargin}: ${ec.flowDirConflict}`);
    }

    if (flowDir.total_side) {
      if (!Number.isNaN(totNowNum)) {
        const bound = formatPlainTotalBound(flowDir.total_side === 'UNDER' ? 'LOW' : 'HIGH', totNowNum);
        flowDirParts.push(lang === 'zh' ? `${ec.totalPrefix}${bound}` : `${ec.totalPrefix} ${bound}`);
      } else {
        const sideWord = flowDir.total_side === 'OVER' ? ec.splitsHighWord : ec.splitsLowWord;
        flowDirParts.push(lang === 'zh' ? `${ec.totalPrefix}${sideWord}` : `${ec.totalPrefix} ${sideWord}`);
      }
    } else if (flowDir.total_strength === 'CONFLICT') {
      flowDirParts.push(`${ec.chipTotal}: ${ec.flowDirConflict}`);
    }
  }
  const hasActiveFlowDir = flowDirParts.length > 0;
  const flowDirDisplayText = hasActiveFlowDir ? flowDirParts.join(' · ') : ec.flowDirNeutral;

  // Dynamic Y layout calculation (ZERO empty gaps when sections are missing!)
  const W = 1080;
  const PAD_X = 40;
  const CONTENT_W = W - PAD_X * 2;

  let curY = 28;
  const headerY = curY;
  const headerH = 104;
  curY += headerH + 22;

  const titleY = curY;
  curY += 76;

  const needsY = curY;
  const needsH = 102;
  if (needsChips) curY += needsH + 16;

  const extremeY = curY;
  const extremeH = 118;
  if (hasExtremes) curY += extremeH + 22;

  const legendY = curY;
  if (hasMatrix) curY += 28;

  const totalBoxY = curY;
  const totalBoxH = 56;
  if (hasTotalBoxes) curY += totalBoxH + 18;

  const axisY = curY;
  const hasColHeaders = colRanges.some((r) => Boolean(r));
  const colHeaderY = axisY + 26;
  const gridStartY = hasColHeaders ? colHeaderY + 38 : axisY + 30;
  const cellH = 96;
  const rowGap = 16;
  if (hasMatrix) {
    curY = gridStartY + rowSpecs.length * cellH + Math.max(0, rowSpecs.length - 1) * rowGap + 20;
  }

  const botBarY = curY;
  const botBarH = 74;
  if (hasBottomBars) curY += botBarH + 20;

  const splitsCardY = curY;
  const splitsCardH = hasSpdSplit || hasTotSplit ? (flowDir ? 212 : 160) : 76;
  if (hasSplitsCard) curY += splitsCardH + 20;

  const footerY = curY + 4;
  const H = footerY + 62;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background
  ctx.fillStyle = '#080C15';
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createRadialGradient(W / 2, 0, 40, W / 2, 0, 740);
  grad.addColorStop(0, 'rgba(212, 175, 55, 0.14)');
  grad.addColorStop(1, 'rgba(8, 12, 21, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // ==================== 1. HEADER ====================
  drawRoundedRect(ctx, PAD_X, headerY, CONTENT_W, headerH, 20);
  ctx.fillStyle = '#101726';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.38)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const logo = await loadImage('/logo.png');
  if (logo) {
    ctx.save();
    drawRoundedRect(ctx, PAD_X + 20, headerY + 16, 72, 72, 14);
    ctx.clip();
    ctx.drawImage(logo, PAD_X + 20, headerY + 16, 72, 72);
    ctx.restore();
  }

  const brandX = PAD_X + 108;
  ctx.fillStyle = '#EED278';
  setFont(ctx, 30, '700');
  ctx.fillText('SIR HANDICAP', brandX, headerY + 48);

  ctx.fillStyle = '#94A3B8';
  setFont(ctx, 18, '500');
  ctx.fillText(ec.subtitle, brandX, headerY + 78);
  const subtitleRight = brandX + ctx.measureText(ec.subtitle).width;

  // Pill badge (top-right, NEVER overlaps subtitle!)
  const sportLabel: string = isSoccer ? ec.sportSoccer : bm.sport;
  const stageLabel: string =
    snapMode === 'INGAME'
      ? ec.stageIngame
      : snapMode === 'DELTA'
      ? ec.stageDelta
      : bm.sport === 'NBA'
      ? ec.stagePregameNBA
      : ec.stagePregameOther;
  const stakeNum = Number(bm.total_stake_usd) || 0;
  const badgeParts: string[] = [sportLabel, stageLabel];
  if (stakeNum > 0) {
    const amt = formatExportMoneyUnsigned(stakeNum);
    badgeParts.push(
      ec.inMarketPrefix ? `${ec.inMarketPrefix} ${amt}` : `${amt} ${ec.inMarketSuffix}`
    );
  }
  const badgeText = badgeParts.join(' · ');
  const maxBadgeW = Math.max(220, W - PAD_X - 20 - (subtitleRight + 24));
  const fittedBadge = fitFontText(ctx, badgeText, maxBadgeW - 28, 16, 12, '700');
  setFont(ctx, fittedBadge.size, '700');
  const bw = ctx.measureText(fittedBadge.text).width + 28;
  const bx = W - PAD_X - 20 - bw;
  const by = headerY + 28;
  drawRoundedRect(ctx, bx, by, bw, 42, 12);
  ctx.fillStyle = 'rgba(212, 175, 55, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#EED278';
  ctx.fillText(fittedBadge.text, bx + 14, by + 27);

  // ==================== 2. MATCH TITLE & TIME ====================
  const matchTitle =
    lang === 'en' && !isSoccer ? `${awayFull} @ ${homeFull}` : `${homeFull} vs ${awayFull}`;
  const fittedTitle = fitFontText(ctx, matchTitle, CONTENT_W, 34, 24, '700');
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(fittedTitle.text, PAD_X + 2, titleY + 30);

  const timeLine = formatExportTimeLine(sportLabel, match.kickoff_at, bm.updated_at, lang);
  const fittedTime = fitFontText(ctx, timeLine, CONTENT_W, 18, 14, '500');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(fittedTime.text, PAD_X + 2, titleY + 60);

  // ==================== 3. WHAT VEGAS NEEDS BOX (FULL WIDTH, 62/38 CHIPS) ====================
  if (needsChips) {
    drawRoundedRect(ctx, PAD_X, needsY, CONTENT_W, needsH, 16);
    ctx.fillStyle = '#111B2E';
    ctx.fill();
    ctx.strokeStyle = '#26344E';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    setFont(ctx, 15, '600');
    ctx.fillText(ec.needsTitle, PAD_X + 20, needsY + 28);

    const chipGap = 14;
    const chipsInnerW = CONTENT_W - 40;
    const chipY = needsY + 42;
    const chipH = 46;

    const drawChip = (x: number, w: number, label: string, val: string) => {
      drawRoundedRect(ctx, x, chipY, w, chipH, 10);
      ctx.fillStyle = 'rgba(212, 175, 55, 0.08)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.42)';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      const sep = lang === 'zh' ? '：' : ': ';
      const prefix = `${label}${sep}`;
      setFont(ctx, 17, '500');
      const pw = ctx.measureText(prefix).width;
      ctx.fillStyle = '#CBD5E1';
      ctx.fillText(prefix, x + 16, chipY + 29);

      const fittedVal = fitFontText(ctx, val, Math.max(80, w - 32 - pw), 19, 14, '700');
      ctx.fillStyle = '#EED278';
      ctx.fillText(fittedVal.text, x + 16 + pw, chipY + 29);
    };

    if (needsChips.chip2Label && needsChips.chip2Value) {
      const w1 = Math.round((chipsInnerW - chipGap) * 0.62);
      const w2 = chipsInnerW - chipGap - w1;
      drawChip(PAD_X + 20, w1, needsChips.chip1Label, needsChips.chip1Value);
      drawChip(PAD_X + 20 + w1 + chipGap, w2, needsChips.chip2Label, needsChips.chip2Value);
    } else {
      drawChip(PAD_X + 20, chipsInnerW, needsChips.chip1Label, needsChips.chip1Value);
    }
  }

  // ==================== 4. DREAM & NIGHTMARE BOXES ====================
  const halfGap = 16;
  const halfW = (CONTENT_W - halfGap) / 2;

  if (hasExtremes && dreamVal !== null && nightmareVal !== null) {
    const drawExtremeBox = (x: number, title: string, val: number, desc: string) => {
      const pal = boxPaletteBySign(val);
      drawRoundedRect(ctx, x, extremeY, halfW, extremeH, 14);
      ctx.fillStyle = pal.bg;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#94A3B8';
      setFont(ctx, 15, '600');
      ctx.fillText(title, x + 20, extremeY + 26);

      ctx.fillStyle = pal.numColor;
      setFont(ctx, 30, '700');
      ctx.fillText(formatExportMoneySigned(val), x + 20, extremeY + 62);

      const lines = wrapTwoLines(ctx, desc, halfW - 40, 16, '500');
      ctx.fillStyle = '#CBD5E1';
      setFont(ctx, 16, '500');
      if (lines.length === 1) {
        ctx.fillText(lines[0], x + 20, extremeY + 94);
      } else {
        ctx.fillText(lines[0], x + 20, extremeY + 86);
        ctx.fillText(lines[1], x + 20, extremeY + 106);
      }
    };

    drawExtremeBox(PAD_X, ec.dreamTitle, dreamVal, dreamDesc);
    drawExtremeBox(PAD_X + halfW + halfGap, ec.nightmareTitle, nightmareVal, nightmareDesc);
  }

  // ==================== 5. COLOR LEGEND (CENTERED, 10px DOTS, NO EMOJI) ====================
  if (hasMatrix) {
    setFont(ctx, 16, '500');
    const wg = ctx.measureText(ec.legendGreen).width;
    const wr = ctx.measureText(ec.legendRed).width;
    const dotD = 10;
    const gapBetween = 34;
    const totalLegW = dotD + 8 + wg + gapBetween + dotD + 8 + wr;
    let lx = (W - totalLegW) / 2;

    // Green dot
    ctx.beginPath();
    ctx.arc(lx + dotD / 2, legendY + 4, dotD / 2, 0, Math.PI * 2);
    ctx.fillStyle = '#22C55E';
    ctx.fill();
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(ec.legendGreen, lx + dotD + 8, legendY + 10);

    lx += dotD + 8 + wg + gapBetween;
    ctx.beginPath();
    ctx.arc(lx + dotD / 2, legendY + 4, dotD / 2, 0, Math.PI * 2);
    ctx.fillStyle = '#EF4444';
    ctx.fill();
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(ec.legendRed, lx + dotD + 8, legendY + 10);
  }

  // ==================== 6. TWO TOTAL POINTS / GOALS BOXES ====================
  if (hasTotalBoxes) {
    const totPrefix = isSoccer ? ec.goalsPrefix : ec.totalPrefix;
    totalBoxes.forEach((tb, idx) => {
      const bx2 = idx === 0 ? PAD_X : PAD_X + halfW + halfGap;
      const pal = boxPaletteBySign(tb.val);
      drawRoundedRect(ctx, bx2, totalBoxY, halfW, totalBoxH, 12);
      ctx.fillStyle = pal.bg;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const rVal = roundDisplayMoney(tb.val);
      const leftHead = lang === 'zh' ? `${totPrefix}${tb.range}` : `${totPrefix} ${tb.range}`;
      const rightPhrase =
        rVal > 0
          ? `${ec.vegasProfits} ${formatExportMoneySigned(rVal)}`
          : rVal < 0
          ? `${ec.vegasLoses} ${formatExportMoneyUnsigned(rVal)}`
          : `${ec.vegasEven} $0`;
      const fullTxt = `${leftHead} → ${rightPhrase}`;
      const fitted = fitFontText(ctx, fullTxt, halfW - 28, 19, 14, '700');
      setFont(ctx, fitted.size, '700');
      ctx.fillStyle = pal.textColor;
      ctx.fillText(
        fitted.text,
        bx2 + (halfW - ctx.measureText(fitted.text).width) / 2,
        totalBoxY + 35
      );
    });
  }

  // ==================== 7. HEATMAP TABLE (NO ROW TOTAL COLUMN!) ====================
  if (hasMatrix) {
    const labelW = 248;
    const gridGapX = 12;
    const gridX = PAD_X + labelW + gridGapX;
    const gridW = CONTENT_W - labelW - gridGapX;
    const colGap = 10;
    const colCount = colRanges.length;
    const colW = (gridW - colGap * (colCount - 1)) / colCount;

    // Axis title row
    ctx.fillStyle = '#94A3B8';
    setFont(ctx, 13, '700');
    ctx.fillText(ec.axisResult, PAD_X + 8, axisY + 14);

    if (hasColHeaders) {
      const topAxis = isSoccer ? ec.axisTotalGoals : ec.axisTotalPoints;
      const aw = ctx.measureText(topAxis).width;
      ctx.fillText(topAxis, gridX + (gridW - aw) / 2, axisY + 14);

      // Column headers (range ONLY!)
      colRanges.forEach((rangeStr, j) => {
        const cx = gridX + j * (colW + colGap) + colW / 2;
        const fitted = fitFontText(ctx, rangeStr, colW - 8, 21, 15, '700');
        setFont(ctx, fitted.size, '700');
        ctx.fillStyle = '#F1F5F9';
        ctx.fillText(fitted.text, cx - ctx.measureText(fitted.text).width / 2, colHeaderY + 18);
      });
    }

    const dreamKeySet = new Set(dreamCells.map((p) => `${p.r}_${p.c}`));
    const nightmareKeySet = new Set(nightmareCells.map((p) => `${p.r}_${p.c}`));

    rowSpecs.forEach((row, i) => {
      const y = gridStartY + i * (cellH + rowGap);

      // Row label box
      drawRoundedRect(ctx, PAD_X, y, labelW, cellH, 12);
      ctx.fillStyle = '#151F33';
      ctx.fill();

      if (row.line2) {
        const f1 = fitFontText(ctx, row.line1, labelW - 28, 19, 14, '700');
        setFont(ctx, f1.size, '700');
        ctx.fillStyle = '#F1F5F9';
        ctx.fillText(f1.text, PAD_X + 16, y + (row.line2Muted ? 44 : 42));

        const f2 = fitFontText(
          ctx,
          row.line2,
          labelW - 28,
          row.line2Muted ? 14 : 18,
          12,
          row.line2Muted ? '500' : '700'
        );
        setFont(ctx, f2.size, row.line2Muted ? '500' : '700');
        ctx.fillStyle = row.line2Muted ? '#94A3B8' : '#E2E8F0';
        ctx.fillText(f2.text, PAD_X + 16, y + (row.line2Muted ? 68 : 68));
      } else {
        const f1 = fitFontText(ctx, row.line1, labelW - 28, 20, 14, '700');
        setFont(ctx, f1.size, '700');
        ctx.fillStyle = '#F1F5F9';
        ctx.fillText(f1.text, PAD_X + 16, y + cellH / 2 + 7);
      }

      // Data cells
      for (let j = 0; j < colCount; j++) {
        const cell = normCells[i]?.[j];
        const x = gridX + j * (colW + colGap);
        const key = `${i}_${j}`;
        const isDream = dreamKeySet.has(key);
        const isNightmare = nightmareKeySet.has(key);

        drawRoundedRect(ctx, x, y, colW, cellH, 12);
        if (!cell || !cell.valid || cell.dispVal === null) {
          ctx.fillStyle = '#131824';
          ctx.fill();
        } else {
          ctx.fillStyle = heatCellFill(cell.dispVal, maxAbs);
          ctx.fill();

          if (isDream || isNightmare) {
            ctx.strokeStyle = '#FACC15';
            ctx.lineWidth = 3.5;
            ctx.stroke();

            const tag = isDream ? ec.badgeDream : ec.badgeNightmare;
            const fittedTag = fitFontText(ctx, tag, colW - 20, 13, 10, '700');
            setFont(ctx, fittedTag.size, '700');
            const tagW = Math.min(colW - 8, ctx.measureText(fittedTag.text).width + 18);
            const tagH = 22;
            const tagX = x + (colW - tagW) / 2;
            const tagY = y - 11;
            drawRoundedRect(ctx, tagX, tagY, tagW, tagH, 8);
            ctx.fillStyle = '#FACC15';
            ctx.fill();
            ctx.fillStyle = '#080C15';
            ctx.fillText(
              fittedTag.text,
              x + (colW - ctx.measureText(fittedTag.text).width) / 2,
              tagY + 15
            );
          }

          const fittedNum = fitFontText(ctx, cell.dispText, colW - 16, 27, 20, '700');
          setFont(ctx, fittedNum.size, '700');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(
            fittedNum.text,
            x + (colW - ctx.measureText(fittedNum.text).width) / 2,
            y + cellH / 2 + (isDream || isNightmare ? 12 : 9)
          );
        }
      }
    });
  }

  // ==================== 8. BOTTOM MARGIN RESULT BARS (2 LINES EACH) ====================
  if (hasBottomBars) {
    const barGap = 14;
    const barCount = bottomBars.length;
    const barW = (CONTENT_W - barGap * (barCount - 1)) / barCount;

    bottomBars.forEach((bar, idx) => {
      const bx3 = PAD_X + idx * (barW + barGap);
      const pal = boxPaletteBySign(bar.val);
      drawRoundedRect(ctx, bx3, botBarY, barW, botBarH, 12);
      ctx.fillStyle = pal.bg;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const colon = lang === 'zh' ? '：' : ':';
      const line1 = `${bar.cond}${colon}`;
      const f1 = fitFontText(ctx, line1, barW - 24, 17, 13, '500');
      setFont(ctx, f1.size, '500');
      ctx.fillStyle = '#CBD5E1';
      ctx.fillText(f1.text, bx3 + (barW - ctx.measureText(f1.text).width) / 2, botBarY + 28);

      const line2 = `${ec.houseLabel} ${formatExportMoneySigned(bar.val)}`;
      const f2 = fitFontText(ctx, line2, barW - 24, 22, 16, '700');
      setFont(ctx, f2.size, '700');
      ctx.fillStyle = pal.numColor;
      ctx.fillText(f2.text, bx3 + (barW - ctx.measureText(f2.text).width) / 2, botBarY + 57);
    });
  }

  // ==================== 8B. BETTING SPLITS & FLOW DIRECTION ====================
  if (hasSplitsCard) {
    drawRoundedRect(ctx, PAD_X, splitsCardY, CONTENT_W, splitsCardH, 16);
    ctx.fillStyle = '#111B2E';
    ctx.fill();
    ctx.strokeStyle = '#26344E';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const innerPad = 20;
    const innerX = PAD_X + innerPad;
    const innerW = CONTENT_W - innerPad * 2;
    let sy = splitsCardY + 28;

    if (hasSpdSplit || hasTotSplit) {
      ctx.fillStyle = '#94A3B8';
      setFont(ctx, 15, '600');
      ctx.fillText(ec.splitsTitle, innerX, sy);
      sy += 16;

      const splitGap = 24;
      const bothSplits = hasSpdSplit && hasTotSplit;
      const colW = bothSplits ? (innerW - splitGap) / 2 : innerW;

      const drawSplitCol = (
        cx: number,
        cw: number,
        colTitle: string,
        leftLbl: string,
        rightLbl: string,
        betsPct: number | null,
        moneyPct: number | null
      ) => {
        let cy = sy + 12;
        const ft = fitFontText(ctx, colTitle, cw, 16, 13, '700');
        setFont(ctx, ft.size, '700');
        ctx.fillStyle = '#F1F5F9';
        ctx.fillText(ft.text, cx, cy);
        cy += 20;

        const drawBarRow = (rowLabel: string, pct: number | null, fillHex: string) => {
          const leftPct = pct !== null ? Math.round(pct) : null;
          const rightPct = leftPct !== null ? 100 - leftPct : null;
          const leftText = `${rowLabel}: ${leftLbl} ${leftPct !== null ? `${leftPct}%` : '—'}`;
          const rightText = `${rightLbl} ${rightPct !== null ? `${rightPct}%` : '—'}`;

          setFont(ctx, 14, '500');
          ctx.fillStyle = '#CBD5E1';
          ctx.fillText(leftText, cx, cy);
          const rw = ctx.measureText(rightText).width;
          ctx.fillText(rightText, cx + cw - rw, cy);

          cy += 8;
          const barH = 10;
          drawRoundedRect(ctx, cx, cy, cw, barH, 5);
          ctx.fillStyle = '#1E293B';
          ctx.fill();

          const ratio = leftPct !== null ? Math.max(0.02, Math.min(1, leftPct / 100)) : 0.5;
          drawRoundedRect(ctx, cx, cy, Math.max(8, cw * ratio), barH, 5);
          ctx.fillStyle = fillHex;
          ctx.fill();

          cy += barH + 18;
        };

        drawBarRow(ec.splitsTickets, betsPct, '#38BDF8');
        drawBarRow(ec.splitsMoney, moneyPct, '#EAB308');
      };

      let nextX = innerX;
      if (hasSpdSplit) {
        const spdColTitle = !Number.isNaN(spdNowNum)
          ? formatPlainMarginCondition(lang, homeShort, spdNowNum)
          : `${homeShort} vs ${awayShort}`;
        drawSplitCol(nextX, colW, spdColTitle, homeShort, awayShort, spdBetsPct, spdMoneyPct);
        nextX += colW + splitGap;
      }

      if (hasTotSplit) {
        const totColTitle = !Number.isNaN(totNowNum)
          ? lang === 'zh'
            ? `${ec.totalPrefix} ${totNowNum}`
            : `${ec.totalPrefix} ${totNowNum}`
          : ec.chipTotal;
        const leftTotLbl = !Number.isNaN(totNowNum)
          ? isHalfLine(totNowNum)
            ? formatPlainTotalBound('HIGH', totNowNum)
            : `${ec.splitsHighWord} ${totNowNum}`
          : ec.splitsHighWord;
        const rightTotLbl = !Number.isNaN(totNowNum)
          ? isHalfLine(totNowNum)
            ? formatPlainTotalBound('LOW', totNowNum)
            : `${ec.splitsLowWord} ${totNowNum}`
          : ec.splitsLowWord;
        drawSplitCol(nextX, colW, totColTitle, leftTotLbl, rightTotLbl, totBetsPct, totMoneyPct);
      }

      sy = splitsCardY + splitsCardH - 58;
    } else {
      sy = splitsCardY + 15;
    }

    if (flowDir) {
      const stripH = 44;
      drawRoundedRect(ctx, innerX, sy, innerW, stripH, 10);
      ctx.fillStyle = hasActiveFlowDir ? 'rgba(212, 175, 55, 0.10)' : 'rgba(30, 41, 59, 0.7)';
      ctx.fill();
      ctx.strokeStyle = hasActiveFlowDir ? 'rgba(212, 175, 55, 0.45)' : '#334155';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      const sep = lang === 'zh' ? '：' : ': ';
      const prefix = `${ec.flowDirLabel}${sep}`;
      setFont(ctx, 16, '600');
      const pw = ctx.measureText(prefix).width;
      ctx.fillStyle = '#CBD5E1';
      ctx.fillText(prefix, innerX + 16, sy + 28);

      const fittedDir = fitFontText(
        ctx,
        flowDirDisplayText,
        Math.max(120, innerW - 32 - pw),
        18,
        13,
        '700'
      );
      setFont(ctx, fittedDir.size, '700');
      ctx.fillStyle = hasActiveFlowDir ? '#EED278' : '#94A3B8';
      ctx.fillText(fittedDir.text, innerX + 16 + pw, sy + 28);
    }
  }

  // ==================== 9. FOOTER ====================
  const fDisc = fitFontText(ctx, ec.disclaimer, CONTENT_W, 14, 12, '500');
  setFont(ctx, fDisc.size, '500');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(fDisc.text, PAD_X + 2, footerY + 14);

  const brandFooter = `${DOMAIN_TEXT} · ${ec.brandLine}`;
  const fBrand = fitFontText(ctx, brandFooter, CONTENT_W, 15, 12, '600');
  setFont(ctx, fBrand.size, '600');
  ctx.fillStyle = '#64748B';
  ctx.fillText(fBrand.text, PAD_X + 2, footerY + 40);

  // Unique timestamped filename so mobile NEVER prompts to overwrite!
  const now = new Date();
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(
    now.getHours()
  )}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;

  const link = document.createElement('a');
  link.download = `SirHandicap_${match.match_key}_${lang}_${stamp}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
