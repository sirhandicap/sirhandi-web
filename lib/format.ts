const VN_TZ = 'Asia/Ho_Chi_Minh';

export function formatKickoffVN(iso: string | null): string {
  if (!iso) return 'Chưa rõ giờ';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Chưa rõ giờ';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: VN_TZ,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function formatUpdatedVN(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: VN_TZ,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function getDateKeyVN(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VN_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function addDaysVN(baseIso: string, days: number): string {
  const base = new Date(baseIso);
  base.setTime(base.getTime() + days * 86400000);
  return getDateKeyVN(base.toISOString());
}

export function formatUsd(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  const n = Math.abs(Number(v));
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}K`;
  return `$${Math.round(n)}`;
}

export function formatSignedUsd(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  const n = Number(v);
  const sign = n >= 0 ? '+' : '−';
  const abs = Math.abs(n);
  if (abs >= 999_500) {
    return `${sign}$${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (abs >= 1_000) {
    return `${sign}$${Math.round(abs / 1_000)}K`;
  }
  if (abs >= 100) {
    return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  }
  return `${sign}$${Math.round(abs)}`;
}

export function formatDecimal(v: number | string | null | undefined, digits = 2): string {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  return n.toFixed(digits);
}

export function formatPct(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  const s = String(v).trim();
  if (s.endsWith('%')) return s;
  const n = Number(s);
  if (Number.isNaN(n)) return s;
  if (n > 0 && n <= 1) return `${(n * 100).toFixed(1)}%`;
  return `${n.toFixed(1)}%`;
}

export function parsePctNumber(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return null;
    return v > 0 && v <= 1 ? Math.round(v * 1000) / 10 : Math.round(v * 10) / 10;
  }
  const cleaned = String(v).replace(/%/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (Number.isNaN(n)) return null;
  return n > 0 && n <= 1 ? Math.round(n * 1000) / 10 : Math.round(n * 10) / 10;
}

export function formatProbBadge(probPct: number | null | undefined): string {
  if (probPct === null || probPct === undefined || Number.isNaN(Number(probPct))) return '—';
  const n = Number(probPct);
  if (n > 0 && n < 0.1) return '<0.1%';
  if (n < 10) return `${n.toFixed(1)}%`;
  return `${Math.round(n)}%`;
}

export function formatSigned(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  if (n === 0) return '0';
  return `${n > 0 ? '+' : ''}${n}`;
}

export function tierRank(tier: string): number {
  const t = String(tier || 'NONE').toUpperCase();
  if (t === 'SHARP') return 3;
  if (t === 'GOOD') return 2;
  if (t === 'WATCH') return 1;
  return 0;
}

export function tierMeta(tier: string): { label: string; cls: string } {
  const t = String(tier || 'NONE').toUpperCase();
  if (t === 'SHARP') {
    return {
      label: 'SHARP / ĐỒNG THUẬN',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    };
  }
  if (t === 'GOOD') {
    return {
      label: 'TÍN HIỆU TỐT',
      cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    };
  }
  if (t === 'WATCH') {
    return {
      label: 'THEO DÕI / LỆCH',
      cls: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
    };
  }
  return {
    label: 'CƠ BẢN',
    cls: 'bg-slate-700/40 text-slate-300 border-slate-600/50',
  };
}
