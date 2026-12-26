// ============================================================================
// SIR HANDICAP · CHUẨN HÓA & SẮP XẾP GIẢI ĐẤU BÓNG ĐÁ
// Gom các biến thể tên giải (vd: "EPL" & "Premier League") về 1 nhãn duy nhất
// để bộ lọc giải đấu hoạt động đồng bộ từ Admin tới trang VIP.
// ============================================================================

const LEAGUE_ALIAS_MAP: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /^(epl|premier league|english premier league|ngoại hạng anh)$/i, canonical: 'Premier League' },
  { pattern: /^(ucl|uefa champions league|champions league)$/i, canonical: 'Champions League' },
  { pattern: /^(uel|uefa europa league|europa league)$/i, canonical: 'Europa League' },
  { pattern: /^(la liga|spanish la liga|primera division)$/i, canonical: 'La Liga' },
  { pattern: /^(serie a|italian serie a)$/i, canonical: 'Serie A' },
  { pattern: /^(bundesliga|german bundesliga)$/i, canonical: 'Bundesliga' },
  { pattern: /^(ligue 1|french ligue 1)$/i, canonical: 'Ligue 1' },
  { pattern: /^(championship|efl championship|english championship)$/i, canonical: 'Championship' },
  { pattern: /^(league 1|league one|efl league one)$/i, canonical: 'League 1' },
  { pattern: /^(league 2|league two|efl league two)$/i, canonical: 'League 2' },
];

const LEAGUE_PRIORITY: Record<string, number> = {
  'Premier League': 1,
  'Champions League': 2,
  'La Liga': 3,
  'Serie A': 4,
  'Bundesliga': 5,
  'Ligue 1': 6,
  'Europa League': 7,
  'Championship': 8,
  'League 1': 9,
  'League 2': 10,
};

export function normalizeSoccerLeague(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return 'Khác';
  for (const rule of LEAGUE_ALIAS_MAP) {
    if (rule.pattern.test(s)) return rule.canonical;
  }
  return s;
}

export function getSoccerLeaguePriority(league: string): number {
  const norm = normalizeSoccerLeague(league);
  return LEAGUE_PRIORITY[norm] ?? 99;
}

/**
 * Gom danh sách giải đấu kèm số lượng trận, ưu tiên giải lớn đứng trước.
 */
export function buildSoccerLeagueOptions(
  rawLeagues: Array<string | null | undefined>
): Array<{ key: string; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const lg of rawLeagues) {
    const key = normalizeSoccerLeague(lg);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([key, count]) => ({
      key,
      label: key === 'Premier League' ? 'Premier League (EPL)' : key,
      count,
    }))
    .sort((a, b) => {
      const pa = getSoccerLeaguePriority(a.key);
      const pb = getSoccerLeaguePriority(b.key);
      if (pa !== pb) return pa - pb;
      if (b.count !== a.count) return b.count - a.count;
      return a.key.localeCompare(b.key);
    });
}
