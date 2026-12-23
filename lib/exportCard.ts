import type { BookMapRow, MatchRow, Sport } from './supabase';
import { formatSigned, parsePctNumber } from './format';
import { formatTeamFull, formatTeamShort } from './teams';
import { ecDict, formatMoneyFlowPace, sanitizeBookmakerNames, type Lang } from './i18n';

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

// ==================== MONEY FORMATTING ====================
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

// ==================== TIMEZONE FORMATTING ====================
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

// ==================== PLAIN LANGUAGE HELPERS ====================
function isHalfLine(line: number): boolean {
  return Math.abs((Math.abs(line) % 1) - 0.5) < 0.01;
}

function formatPlainMarginCondition(
  lang: Lang,
  teamShort: string,
  line: number,
  compact = false
): string {
  const ec = ecDict(lang);
  if (isHalfLine(line)) {
    if (line < 0) {
      const n = Math.ceil(Math.abs(line));
      if (lang === 'en') return `${teamShort} win by ${n}+`;
      if (lang === 'vi') return compact ? `${teamShort} thắng ${n}+` : `${teamShort} thắng từ ${n} điểm`;
      return `${teamShort}至少赢${n}分`;
    }
    const n = Math.floor(Math.abs(line));
    if (lang === 'en') {
      return n === 1
        ? `${teamShort} win or lose by 1`
        : `${teamShort} win or lose by ${n} or less`;
    }
    if (lang === 'vi') return compact ? `${teamShort} không thua quá ${n}` : `${teamShort} không thua quá ${n} điểm`;
    return `${teamShort}赢球或最多输${n}分`;
  }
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

function buildHouseNeedsLine(match: MatchRow, bm: BookMapRow, lang: Lang): string {
  const ec = ecDict(lang);
  const rawNeeds = sanitizeBookmakerNames(lang, bm.summary?.vegas_needs || '');
  const isSoccer = bm.sport === 'SOCCER';
  const partsOut: string[] = [];

  if (isSoccer) {
    const homeShort = formatTeamShort('SOCCER', match.home_team);
    const awayShort = formatTeamShort('SOCCER', match.away_team);
    if (rawNeeds) {
      const parts = rawNeeds.split('|').map((p) => p.trim()).filter(Boolean);
      for (const p of parts) {
        const totMatch = p.match(/(?:Under|Xỉu|Over|Tài)\s*(\d+(?:\.\d+)?)/i);
        if (totMatch) {
          const isLow = /^(?:Under|Xỉu)/i.test(totMatch[0]);
          const bound = formatPlainTotalBound(isLow ? 'LOW' : 'HIGH', Number(totMatch[1]));
          partsOut.push(lang === 'zh' ? `${ec.goalsPrefix}${bound}` : `${ec.goalsPrefix} ${bound}`);
          continue;
        }
        const cleaned = p
          .replace(/^(?:1X2|Result|Kết quả|赛果)\s*:\s*/i, '')
          .replace(/\b(?:Chủ|Home)\b/gi, lang === 'zh' ? `${homeShort}${ec.winWord}` : `${homeShort} ${ec.winWord}`)
          .replace(/\b(?:Khách|Away)\b/gi, lang === 'zh' ? `${awayShort}${ec.winWord}` : `${awayShort} ${ec.winWord}`)
          .replace(/\b(?:Hòa|Draw)\b/gi, ec.drawWord)
          .replace(/\((?:H|A|X)\)/gi, '')
          .replace(/\s{2,}/g, ' ')
          .trim();
        if (cleaned) partsOut.push(cleaned);
      }
    }
    return partsOut.join(' · ');
  }

  if (rawNeeds) {
    const spdMatch = rawNeeds.match(/(?:Spd|Spread)\s*:\s*([^|]+)/i);
    if (spdMatch) {
      const seg = spdMatch[1].trim();
      if (/^(?:Cân bằng|Balanced)$/i.test(seg)) {
        partsOut.push(ec.balanced);
      } else if (!/^(?:None|Không có)$/i.test(seg)) {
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
            partsOut.push(formatPlainMarginCondition(lang, teamShort, line, true));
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
          const bound = formatPlainTotalBound(isLow ? 'LOW' : 'HIGH', line);
          partsOut.push(lang === 'zh' ? `${ec.totalPrefix}${bound}` : `${ec.totalPrefix} ${bound}`);
        }
      }
    }
  }

  return partsOut.join(' · ');
}

// ==================== ROW LABELS ====================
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
        line1: `${favShort} thắng ${n}+`,
        inlineDesc: `${favShort} thắng từ ${n} điểm`,
      };
    }
    return {
      line1: `${favShort}赢${n}分以上`,
      inlineDesc: `${favShort}赢${n}分以上`,
    };
  }

  if (lang === 'en') {
    return {
      line1: `${favShort} by ${range}`,
      inlineDesc: `${favShort} by ${range}`,
    };
  }
  if (lang === 'vi') {
    return {
      line1: `${favShort} thắng ${range}`,
      inlineDesc: `${favShort} thắng ${range} điểm`,
    };
  }
  return {
    line1: `${favShort}赢${range}分`,
    inlineDesc: `${favShort}赢${range}分`,
  };
}

// ==================== TIED MAX / MIN RANGE MERGING ====================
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
    const a = 0.30 + 0.50 * ratio;
    return `rgba(22, 163, 74, ${a.toFixed(2)})`;
  }
  const a = 0.36 + 0.48 * ratio;
  return `rgba(195, 32, 42, ${a.toFixed(2)})`;
}

function formatHousePlPhrase(val: number, lang: Lang): string {
  const ec = ecDict(lang);
  const rv = roundDisplayMoney(val);
  if (rv > 0) return `${ec.vegasProfits} ${formatExportMoneySigned(rv)}`;
  if (rv < 0) return `${ec.vegasLoses} ${formatExportMoneyUnsigned(rv)}`;
  return `${ec.vegasEven} $0`;
}

// ==================== MAIN EXPORT CARD RENDERER (AIRY 2-SIDE TEMPLATE) ====================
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
            cond: formatPlainMarginCondition(lang, favShort, grid4.fav_spread, false),
            val: Number(fVal),
          },
          {
            cond: formatPlainMarginCondition(lang, dogShort, -grid4.fav_spread, false),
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
        const c = formatPlainMarginCondition(lang, favShort, favLine, true);
        return { line1: c, inlineDesc: c };
      }
      if (r.key === 'DOG_COV' && favLine != null) {
        const c = formatPlainMarginCondition(lang, dogShort, -favLine, true);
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

  // Dream & Nightmare from rounded displayed values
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

  // Betting Splits & Server-Computed Shark Money Pick (NBA / NFL only)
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

  const spdNowNum =
    tData.spd_now !== null && tData.spd_now !== undefined && tData.spd_now !== ''
      ? Number(tData.spd_now)
      : NaN;
  const totOpenNum =
    tData.tot_open !== null && tData.tot_open !== undefined && tData.tot_open !== ''
      ? Number(tData.tot_open)
      : NaN;
  const totNowNum =
    tData.tot_now !== null && tData.tot_now !== undefined && tData.tot_now !== ''
      ? Number(tData.tot_now)
      : NaN;

  // Đọc mã xung đột Tài/Xỉu 2 chiều từ Server (kèm fallback tính trực tiếp từ open/now + splits)
  let totalConflictCode = String(
    ((flowDir as unknown as Record<string, unknown>) || {}).total_conflict_code || ''
  )
    .trim()
    .toUpperCase();
  if (!isSoccer && !totalConflictCode && !Number.isNaN(totOpenNum) && !Number.isNaN(totNowNum)) {
    const totDelta = Math.round((totNowNum - totOpenNum) * 100) / 100;
    const totGapOver =
      totMoneyPct !== null && totBetsPct !== null
        ? Math.round((totMoneyPct - totBetsPct) * 100) / 100
        : null;
    if (
      totDelta <= -2.5 &&
      ((totMoneyPct !== null && totMoneyPct >= 70) || (totGapOver !== null && totGapOver >= 20))
    ) {
      totalConflictCode = 'BUY_DIP_OVER';
    } else if (
      totDelta >= 2.5 &&
      ((totMoneyPct !== null && totMoneyPct <= 30) || (totGapOver !== null && totGapOver <= -20))
    ) {
      totalConflictCode = 'FADE_TOP_UNDER';
    }
  }

  const houseNeedsLine = buildHouseNeedsLine(match, bm, lang);
  const sharkParts: string[] = [];
  if (!isSoccer && (flowDir || totalConflictCode)) {
    if (flowDir?.spread_side) {
      const sideTeam = flowDir.spread_side === 'HOME' ? homeShort : awayShort;
      if (!Number.isNaN(spdNowNum)) {
        const lineForSide = flowDir.spread_side === 'HOME' ? spdNowNum : -spdNowNum;
        sharkParts.push(formatPlainMarginCondition(lang, sideTeam, lineForSide, true));
      } else {
        sharkParts.push(sideTeam);
      }
    } else if (flowDir?.spread_strength === 'CONFLICT') {
      sharkParts.push(`${ec.chipMargin}: ${ec.flowDirConflict}`);
    }

    if (totalConflictCode === 'BUY_DIP_OVER') {
      sharkParts.push(
        lang === 'vi'
          ? 'Xung đột: Có tiền bắt đáy Tài'
          : lang === 'zh'
          ? '分歧：低位抄底大分'
          : 'Conflict: Over buy-back'
      );
    } else if (totalConflictCode === 'FADE_TOP_UNDER') {
      sharkParts.push(
        lang === 'vi'
          ? 'Xung đột: Có tiền chặn đỉnh Xỉu'
          : lang === 'zh'
          ? '分歧：高位压制小分'
          : 'Conflict: Under fade-top'
      );
    } else if (flowDir?.total_side) {
      if (!Number.isNaN(totNowNum)) {
        const bound = formatPlainTotalBound(flowDir.total_side === 'UNDER' ? 'LOW' : 'HIGH', totNowNum);
        sharkParts.push(lang === 'zh' ? `${ec.totalPrefix}${bound}` : `${ec.totalPrefix} ${bound}`);
      } else {
        const sideWord = flowDir.total_side === 'OVER' ? ec.splitsHighWord : ec.splitsLowWord;
        sharkParts.push(lang === 'zh' ? `${ec.totalPrefix}${sideWord}` : `${ec.totalPrefix} ${sideWord}`);
      }
    } else if (flowDir?.total_strength === 'CONFLICT') {
      sharkParts.push(`${ec.chipTotal}: ${ec.flowDirConflict}`);
    }
  }
  const hasSharkPick = !isSoccer && Boolean(flowDir || totalConflictCode);
  const sharkLine = sharkParts.length > 0 ? sharkParts.join(' · ') : ec.flowDirNeutral;
  const hasSharkActive = sharkParts.length > 0;

  const hasHouseBox = Boolean(houseNeedsLine);
  const hasTopCompare = hasHouseBox || hasSharkPick;
  const hasExtremes = dreamVal !== null && nightmareVal !== null;
  const hasTotalBoxes = totalBoxes.length === 2;
  const hasBottomBars = bottomBars.length >= 2;
  const hasSplitsSec = !isSoccer && (hasSpdSplit || hasTotSplit);

  // ==================== DYNAMIC LAYOUT CALCULATION (AIRY, ZERO DEAD SPACE) ====================
  const W = 1080;
  const PAD = 44;
  const CW = W - PAD * 2;
  const halfGap = 18;
  const halfW = (CW - halfGap) / 2;

  let curY = 28;
  const headerY = curY;
  const headerH = 94;
  curY += headerH + 24;

  const titleY = curY;
  curY += 78;

  const compareY = curY;
  const compareH = 96;
  if (hasTopCompare) curY += compareH + 26;

  const sec1HeaderY = curY;
  if (hasExtremes || hasMatrix) curY += 32;

  const extremeY = curY;
  const extremeH = 104;
  if (hasExtremes) curY += extremeH + 18;

  // Framed table box height
  const tableBoxY = curY;
  const inPad = 18;
  const topPillH = 54;
  const hasColHeaders = colRanges.some((r) => Boolean(r));
  const cellH = 92;
  const rowGap = 14;
  const botBarH = 64;

  let tableInnerH = inPad;
  const topPillOffset = tableInnerH;
  if (hasTotalBoxes) tableInnerH += topPillH + 16;

  const colHeaderOffset = tableInnerH;
  tableInnerH += hasColHeaders ? 36 : 24;

  const gridRowsOffset = tableInnerH;
  if (hasMatrix) {
    tableInnerH += rowSpecs.length * cellH + Math.max(0, rowSpecs.length - 1) * rowGap + 18;
  }

  const botBarOffset = tableInnerH;
  if (hasBottomBars) tableInnerH += botBarH + inPad;
  else tableInnerH += inPad - 4;

  const tableBoxH = tableInnerH;
  if (hasMatrix) curY += tableBoxH + 26;

  const sec2HeaderY = curY;
  const splitsBoxY = sec2HeaderY + 30;
  const splitsBoxH = 158;
  if (hasSplitsSec) curY = splitsBoxY + splitsBoxH + 24;

  const footerY = curY + 2;
  const H = footerY + 58;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background + soft gold glow
  ctx.fillStyle = '#080C15';
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createRadialGradient(W / 2, 0, 40, W / 2, 0, 740);
  grad.addColorStop(0, 'rgba(212, 175, 55, 0.13)');
  grad.addColorStop(1, 'rgba(8, 12, 21, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // ==================== 1. COMPACT HEADER ====================
  drawRoundedRect(ctx, PAD, headerY, CW, headerH, 20);
  ctx.fillStyle = '#0F1624';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.42)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const logo = await loadImage('/logo.png');
  if (logo) {
    ctx.save();
    drawRoundedRect(ctx, PAD + 18, headerY + 15, 64, 64, 14);
    ctx.clip();
    ctx.drawImage(logo, PAD + 18, headerY + 15, 64, 64);
    ctx.restore();
  }

  const brandX = PAD + 98;
  ctx.fillStyle = '#EED278';
  setFont(ctx, 28, '700');
  ctx.fillText('SIR HANDICAP', brandX, headerY + 44);

  ctx.fillStyle = '#94A3B8';
  setFont(ctx, 17, '500');
  ctx.fillText(ec.subtitle, brandX, headerY + 72);
  const subtitleRight = brandX + ctx.measureText(ec.subtitle).width;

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
    badgeParts.push(formatExportMoneyUnsigned(stakeNum));
  }
  const badgeText = badgeParts.join(' · ');
  const maxBadgeW = Math.max(200, W - PAD - 18 - (subtitleRight + 22));
  const fittedBadge = fitFontText(ctx, badgeText, maxBadgeW - 28, 16, 12, '700');
  setFont(ctx, fittedBadge.size, '700');
  const bw = ctx.measureText(fittedBadge.text).width + 28;
  const bx = W - PAD - 18 - bw;
  const by = headerY + 26;
  drawRoundedRect(ctx, bx, by, bw, 42, 12);
  ctx.fillStyle = 'rgba(212, 175, 55, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#EED278';
  ctx.fillText(fittedBadge.text, bx + 14, by + 27);

  // ==================== 2. MATCH TITLE & TIME ====================
  const matchTitle =
    lang === 'en' && !isSoccer ? `${awayFull} @ ${homeFull}` : `${homeFull} vs ${awayFull}`;
  const fittedTitle = fitFontText(ctx, matchTitle, CW, 36, 24, '700');
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(fittedTitle.text, PAD + 2, titleY + 32);

  const timeLine = formatExportTimeLine(sportLabel, match.kickoff_at, bm.updated_at, lang);
  const flowPace =
    snapMode === 'PREGAME'
      ? formatMoneyFlowPace(match.kickoff_at, bm.updated_at, bm.sport, lang)
      : null;

  if (flowPace) {
    // Draw timeLine on the left + amber money-flow pace pill right beside it
    const maxTimeW = CW - 340;
    const fittedTime = fitFontText(ctx, timeLine, maxTimeW, 18, 13, '500');
    setFont(ctx, fittedTime.size, '500');
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(fittedTime.text, PAD + 2, titleY + 62);
    const timeW = ctx.measureText(fittedTime.text).width;

    const pillGap = 14;
    const maxPillW = Math.max(160, CW - timeW - pillGap - 4);
    const fittedPace = fitFontText(ctx, flowPace, maxPillW - 22, 15, 11, '700');
    setFont(ctx, fittedPace.size, '700');
    const pw = ctx.measureText(fittedPace.text).width + 22;
    const ph = 28;
    const px = PAD + 2 + timeW + pillGap;
    const py = titleY + 42;
    drawRoundedRect(ctx, px, py, pw, ph, 8);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.fillStyle = '#FDE68A';
    ctx.fillText(fittedPace.text, px + 11, py + 19);
  } else {
    const fittedTime = fitFontText(ctx, timeLine, CW, 18, 14, '500');
    setFont(ctx, fittedTime.size, '500');
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(fittedTime.text, PAD + 2, titleY + 62);
  }

  // ==================== 3. TOP 2-SIDE COMPARISON (HOUSE vs SHARK MONEY) ====================
  if (hasTopCompare) {
    const drawSideCard = (
      x: number,
      w: number,
      title: string,
      sub: string,
      body: string,
      theme: 'gold' | 'sky' | 'muted'
    ) => {
      drawRoundedRect(ctx, x, compareY, w, compareH, 16);
      ctx.fillStyle =
        theme === 'gold' ? '#1C1910' : theme === 'sky' ? '#0E1C2E' : '#141A29';
      ctx.fill();
      ctx.strokeStyle =
        theme === 'gold' ? '#BE9B37' : theme === 'sky' ? '#38BDF8' : '#334155';
      ctx.lineWidth = 1.75;
      ctx.stroke();

      setFont(ctx, 14, '700');
      ctx.fillStyle =
        theme === 'gold' ? '#EED278' : theme === 'sky' ? '#7DD3FC' : '#94A3B8';
      ctx.fillText(title, x + 20, compareY + 30);
      const tw = ctx.measureText(title).width;

      const subMaxW = w - 40 - tw - 10;
      if (subMaxW > 60) {
        const fSub = fitFontText(ctx, sub, subMaxW, 13, 11, '500');
        setFont(ctx, fSub.size, '500');
        ctx.fillStyle = '#94A3B8';
        ctx.fillText(fSub.text, x + 20 + tw + 8, compareY + 30);
      }

      const fBody = fitFontText(ctx, body, w - 40, 23, 15, '700');
      setFont(ctx, fBody.size, '700');
      ctx.fillStyle =
        theme === 'gold' ? '#FEF3C7' : theme === 'sky' ? '#E0F2FE' : '#94A3B8';
      ctx.fillText(fBody.text, x + 20, compareY + 72);
    };

    if (hasHouseBox && hasSharkPick) {
      drawSideCard(PAD, halfW, ec.houseSideTitle, ec.houseSideSub, houseNeedsLine, 'gold');
      drawSideCard(
        PAD + halfW + halfGap,
        halfW,
        ec.sharkSideTitle,
        ec.sharkSideSub,
        sharkLine,
        hasSharkActive ? 'sky' : 'muted'
      );
    } else if (hasHouseBox) {
      drawSideCard(PAD, CW, ec.houseSideTitle, ec.houseSideSub, houseNeedsLine, 'gold');
    } else if (hasSharkPick) {
      drawSideCard(
        PAD,
        CW,
        ec.sharkSideTitle,
        ec.sharkSideSub,
        sharkLine,
        hasSharkActive ? 'sky' : 'muted'
      );
    }
  }

  // ==================== 4. SECTION 1 HEADER + INLINE COLOR LEGEND ====================
  if (hasExtremes || hasMatrix) {
    setFont(ctx, 15, '500');
    const wr = ctx.measureText(ec.legendRed).width;
    const wg = ctx.measureText(ec.legendGreen).width;
    const dotD = 10;
    const legendBlockW = dotD + 7 + wg + 24 + dotD + 7 + wr;

    const maxSec1W = Math.max(240, CW - legendBlockW - 20);
    const fSec1 = fitFontText(ctx, ec.sec1Title, maxSec1W, 16, 13, '700');
    setFont(ctx, fSec1.size, '700');
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(fSec1.text, PAD + 2, sec1HeaderY + 16);

    // Right-aligned inline legend
    setFont(ctx, 15, '500');
    let lx = W - PAD - 2 - legendBlockW;
    ctx.beginPath();
    ctx.arc(lx + dotD / 2, sec1HeaderY + 11, dotD / 2, 0, Math.PI * 2);
    ctx.fillStyle = '#22C55E';
    ctx.fill();
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(ec.legendGreen, lx + dotD + 7, sec1HeaderY + 16);

    lx += dotD + 7 + wg + 24;
    ctx.beginPath();
    ctx.arc(lx + dotD / 2, sec1HeaderY + 11, dotD / 2, 0, Math.PI * 2);
    ctx.fillStyle = '#EF4444';
    ctx.fill();
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(ec.legendRed, lx + dotD + 7, sec1HeaderY + 16);
  }

  // ==================== 5. EXTREME BOXES (HOUSE DREAM / NIGHTMARE) ====================
  if (hasExtremes && dreamVal !== null && nightmareVal !== null) {
    const drawExtremeBox = (x: number, title: string, val: number, desc: string) => {
      const pal = boxPaletteBySign(val);
      drawRoundedRect(ctx, x, extremeY, halfW, extremeH, 14);
      ctx.fillStyle = pal.bg;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1.75;
      ctx.stroke();

      ctx.fillStyle = '#94A3B8';
      setFont(ctx, 15, '600');
      ctx.fillText(title, x + 20, extremeY + 26);

      const numStr = formatExportMoneySigned(val);
      setFont(ctx, 30, '700');
      ctx.fillStyle = pal.numColor;
      ctx.fillText(numStr, x + 20, extremeY + 62);
      const nw = ctx.measureText(numStr).width;

      // Put scenario inline beside money if it fits cleanly; otherwise wrap neatly below
      setFont(ctx, 16, '500');
      const inlineSpace = halfW - 40 - nw - 16;
      if (ctx.measureText(desc).width <= inlineSpace) {
        ctx.fillStyle = '#CBD5E1';
        ctx.fillText(desc, x + 20 + nw + 16, extremeY + 58);
      } else {
        const lines = wrapTwoLines(ctx, desc, halfW - 40, 15, '500');
        ctx.fillStyle = '#CBD5E1';
        setFont(ctx, 15, '500');
        ctx.fillText(lines[0], x + 20, extremeY + 86);
        if (lines[1]) {
          ctx.fillText(lines[1], x + 20, extremeY + 102);
        }
      }
    };

    drawExtremeBox(PAD, ec.dreamTitle, dreamVal, dreamDesc);
    drawExtremeBox(PAD + halfW + halfGap, ec.nightmareTitle, nightmareVal, nightmareDesc);
  }

  // ==================== 6. FRAMED HEATMAP TABLE CARD ====================
  if (hasMatrix) {
    drawRoundedRect(ctx, PAD, tableBoxY, CW, tableBoxH, 18);
    ctx.fillStyle = '#0C121E';
    ctx.fill();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    const gx0 = PAD + inPad;
    const iw = CW - inPad * 2;
    const lblW = 216;
    const gridGapX = 12;
    const gridX = gx0 + lblW + gridGapX;
    const gridW = iw - lblW - gridGapX;
    const colGap = 10;
    const colCount = colRanges.length;
    const colW = (gridW - colGap * (colCount - 1)) / colCount;

    // 6A. Top 2 Total Summary Pills with EXPLICIT House Profit / Loss label
    if (hasTotalBoxes) {
      const tpY = tableBoxY + topPillOffset;
      const tpGap = 10;
      const tpW = (gridW - tpGap) / 2;
      const unitWord = isSoccer ? ec.goalsWord : ec.pointsWord;

      totalBoxes.forEach((tb, idx) => {
        const px = gridX + idx * (tpW + tpGap);
        const pal = boxPaletteBySign(tb.val);
        drawRoundedRect(ctx, px, tpY, tpW, topPillH, 10);
        ctx.fillStyle = pal.bg;
        ctx.fill();
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1.75;
        ctx.stroke();

        const condLine =
          lang === 'zh'
            ? `${ec.ifTotalPrefix}${tb.range}${unitWord}`
            : `${ec.ifTotalPrefix} ${tb.range} ${unitWord}`;
        const fTop = fitFontText(ctx, condLine, tpW - 20, 13, 11, '500');
        setFont(ctx, fTop.size, '500');
        ctx.fillStyle = pal.textColor;
        ctx.fillText(fTop.text, px + (tpW - ctx.measureText(fTop.text).width) / 2, tpY + 20);

        const plPhrase = formatHousePlPhrase(tb.val, lang);
        const fBot = fitFontText(ctx, plPhrase, tpW - 20, 19, 14, '700');
        setFont(ctx, fBot.size, '700');
        ctx.fillStyle = pal.numColor;
        ctx.fillText(fBot.text, px + (tpW - ctx.measureText(fBot.text).width) / 2, tpY + 43);
      });
    }

    // 6B. Column Header Row
    const chY = tableBoxY + colHeaderOffset;
    ctx.fillStyle = '#94A3B8';
    setFont(ctx, 13, '700');
    ctx.fillText(ec.axisResult, gx0 + 10, chY + 18);

    if (hasColHeaders) {
      colRanges.forEach((rangeStr, j) => {
        const cx = gridX + j * (colW + colGap) + colW / 2;
        const fitted = fitFontText(ctx, rangeStr, colW - 8, 20, 15, '700');
        setFont(ctx, fitted.size, '700');
        ctx.fillStyle = '#F1F5F9';
        ctx.fillText(fitted.text, cx - ctx.measureText(fitted.text).width / 2, chY + 20);
      });
    }

    // 6C. Matrix Rows & Cells
    const dreamKeySet = new Set(dreamCells.map((p) => `${p.r}_${p.c}`));
    const nightmareKeySet = new Set(nightmareCells.map((p) => `${p.r}_${p.c}`));
    const startY = tableBoxY + gridRowsOffset;

    rowSpecs.forEach((row, i) => {
      const y = startY + i * (cellH + rowGap);

      drawRoundedRect(ctx, gx0, y, lblW, cellH, 12);
      ctx.fillStyle = '#151F33';
      ctx.fill();

      if (row.line2) {
        const f1 = fitFontText(ctx, row.line1, lblW - 28, 19, 14, '700');
        setFont(ctx, f1.size, '700');
        ctx.fillStyle = '#F1F5F9';
        ctx.fillText(f1.text, gx0 + 16, y + (row.line2Muted ? 42 : 40));

        const f2 = fitFontText(
          ctx,
          row.line2,
          lblW - 28,
          row.line2Muted ? 14 : 18,
          12,
          row.line2Muted ? '500' : '700'
        );
        setFont(ctx, f2.size, row.line2Muted ? '500' : '700');
        ctx.fillStyle = row.line2Muted ? '#94A3B8' : '#E2E8F0';
        ctx.fillText(f2.text, gx0 + 16, y + 66);
      } else {
        const f1 = fitFontText(ctx, row.line1, lblW - 28, 19, 14, '700');
        setFont(ctx, f1.size, '700');
        ctx.fillStyle = '#F1F5F9';
        ctx.fillText(f1.text, gx0 + 16, y + cellH / 2 + 7);
      }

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
            ctx.lineWidth = 3.25;
            ctx.stroke();

            const tag = isDream ? ec.badgeDream : ec.badgeNightmare;
            const fittedTag = fitFontText(ctx, tag, colW - 16, 12, 9, '700');
            setFont(ctx, fittedTag.size, '700');
            const tagW = Math.min(colW - 6, ctx.measureText(fittedTag.text).width + 16);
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

          const fittedNum = fitFontText(ctx, cell.dispText, colW - 14, 26, 19, '700');
          setFont(ctx, fittedNum.size, '700');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(
            fittedNum.text,
            x + (colW - ctx.measureText(fittedNum.text).width) / 2,
            y + cellH / 2 + (isDream || isNightmare ? 11 : 9)
          );
        }
      }
    });

    // 6D. Bottom Margin Summary Bars with EXPLICIT House Profit / Loss label
    if (hasBottomBars) {
      const mbY = tableBoxY + botBarOffset;
      const mbGap = 14;
      const barCount = bottomBars.length;
      const mbW = (iw - mbGap * (barCount - 1)) / barCount;

      bottomBars.forEach((bar, idx) => {
        const px = gx0 + idx * (mbW + mbGap);
        const pal = boxPaletteBySign(bar.val);
        drawRoundedRect(ctx, px, mbY, mbW, botBarH, 12);
        ctx.fillStyle = pal.bg;
        ctx.fill();
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1.75;
        ctx.stroke();

        const colon = lang === 'zh' ? '：' : ':';
        const line1 = `${bar.cond}${colon}`;
        const f1 = fitFontText(ctx, line1, mbW - 24, 15, 12, '500');
        setFont(ctx, f1.size, '500');
        ctx.fillStyle = pal.textColor;
        ctx.fillText(f1.text, px + (mbW - ctx.measureText(f1.text).width) / 2, mbY + 24);

        const line2 = formatHousePlPhrase(bar.val, lang);
        const f2 = fitFontText(ctx, line2, mbW - 24, 20, 15, '700');
        setFont(ctx, f2.size, '700');
        ctx.fillStyle = pal.numColor;
        ctx.fillText(f2.text, px + (mbW - ctx.measureText(f2.text).width) / 2, mbY + 50);
      });
    }
  }

  // ==================== 7. SECTION 2: BETTORS SIDE (CROWD vs MONEY) ====================
  if (hasSplitsSec) {
    const fSec2 = fitFontText(ctx, ec.sec2Title, CW, 16, 13, '700');
    setFont(ctx, fSec2.size, '700');
    ctx.fillStyle = '#7DD3FC';
    ctx.fillText(fSec2.text, PAD + 2, sec2HeaderY + 16);

    drawRoundedRect(ctx, PAD, splitsBoxY, CW, splitsBoxH, 16);
    ctx.fillStyle = '#0E1626';
    ctx.fill();
    ctx.strokeStyle = '#243652';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const spPad = 20;
    const spX = PAD + spPad;
    const spInnerW = CW - spPad * 2;
    const spGap = 30;
    const bothSplits = hasSpdSplit && hasTotSplit;
    const colW = bothSplits ? (spInnerW - spGap) / 2 : spInnerW;

    const drawSplitCol = (
      cx: number,
      cw: number,
      colTitle: string,
      leftLbl: string,
      rightLbl: string,
      betsPct: number | null,
      moneyPct: number | null
    ) => {
      let cy = splitsBoxY + 32;
      const ft = fitFontText(ctx, colTitle, cw, 18, 14, '700');
      setFont(ctx, ft.size, '700');
      ctx.fillStyle = '#F1F5F9';
      ctx.fillText(ft.text, cx, cy);
      cy += 28;

      const drawBarRow = (rowLabel: string, pct: number | null, fillHex: string) => {
        const lp = pct !== null ? Math.round(pct) : null;
        const rp = lp !== null ? 100 - lp : null;
        const leftText = `${rowLabel}: ${leftLbl} ${lp !== null ? `(${lp}%)` : '—'}`;
        const rightText = `${rightLbl} ${rp !== null ? `(${rp}%)` : '—'}`;

        setFont(ctx, 15, '500');
        ctx.fillStyle = '#CBD5E1';
        ctx.fillText(leftText, cx, cy);
        const rw = ctx.measureText(rightText).width;
        ctx.fillText(rightText, cx + cw - rw, cy);

        cy += 10;
        const barH = 10;
        drawRoundedRect(ctx, cx, cy, cw, barH, 5);
        ctx.fillStyle = '#1E293B';
        ctx.fill();

        const ratio = lp !== null ? Math.max(0.02, Math.min(1, lp / 100)) : 0.5;
        drawRoundedRect(ctx, cx, cy, Math.max(10, cw * ratio), barH, 5);
        ctx.fillStyle = fillHex;
        ctx.fill();

        cy += barH + 22;
      };

      drawBarRow(ec.splitsPeople, betsPct, '#38BDF8');
      drawBarRow(ec.splitsMoney, moneyPct, '#EAB308');
    };

    let nextX = spX;
    if (hasSpdSplit) {
      const spdCond = !Number.isNaN(spdNowNum)
        ? formatPlainMarginCondition(lang, homeShort, spdNowNum, true)
        : `${homeShort} vs ${awayShort}`;
      const spdColTitle = `${ec.splitsSpreadTitle} (${spdCond})`;
      drawSplitCol(nextX, colW, spdColTitle, homeShort, awayShort, spdBetsPct, spdMoneyPct);
      nextX += colW + spGap;
    }

    if (hasTotSplit) {
      const hasTotLine = !Number.isNaN(totNowNum);
      const totColTitle = hasTotLine
        ? lang === 'zh'
          ? `${ec.splitsTotalTitle} (${ec.splitsLineWord} ${totNowNum}${ec.pointsWord})`
          : `${ec.splitsTotalTitle} (${ec.splitsLineWord} ${totNowNum} ${ec.pointsWord})`
        : ec.splitsTotalTitle;
      const leftTotLbl = hasTotLine
        ? lang === 'zh'
          ? `${ec.splitsHighWord}${totNowNum}`
          : `${ec.splitsHighWord} ${totNowNum}`
        : ec.splitsHighWord;
      const rightTotLbl = hasTotLine
        ? lang === 'zh'
          ? `${ec.splitsLowWord}${totNowNum}`
          : `${ec.splitsLowWord} ${totNowNum}`
        : ec.splitsLowWord;
      drawSplitCol(nextX, colW, totColTitle, leftTotLbl, rightTotLbl, totBetsPct, totMoneyPct);
    }
  }

  // ==================== 8. FOOTER ====================
  const fDisc = fitFontText(ctx, ec.disclaimer, CW, 14, 12, '500');
  setFont(ctx, fDisc.size, '500');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(fDisc.text, PAD + 2, footerY + 14);

  const brandFooter = `${DOMAIN_TEXT} · ${ec.brandLine}`;
  const fBrand = fitFontText(ctx, brandFooter, CW, 15, 12, '600');
  setFont(ctx, fBrand.size, '600');
  ctx.fillStyle = '#64748B';
  ctx.fillText(fBrand.text, PAD + 2, footerY + 38);

  // Unique timestamped filename so mobile never prompts to overwrite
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
