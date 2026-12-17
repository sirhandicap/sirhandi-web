import type { Sport } from './supabase';

const NBA_TEAMS: Record<string, { full: string; short: string }> = {
  ATL: { full: 'Atlanta Hawks', short: 'Hawks' },
  BOS: { full: 'Boston Celtics', short: 'Celtics' },
  BKN: { full: 'Brooklyn Nets', short: 'Nets' },
  BRO: { full: 'Brooklyn Nets', short: 'Nets' },
  CHA: { full: 'Charlotte Hornets', short: 'Hornets' },
  CHI: { full: 'Chicago Bulls', short: 'Bulls' },
  CLE: { full: 'Cleveland Cavaliers', short: 'Cavaliers' },
  DAL: { full: 'Dallas Mavericks', short: 'Mavericks' },
  DEN: { full: 'Denver Nuggets', short: 'Nuggets' },
  DET: { full: 'Detroit Pistons', short: 'Pistons' },
  GSW: { full: 'Golden State Warriors', short: 'Warriors' },
  GOL: { full: 'Golden State Warriors', short: 'Warriors' },
  GS: { full: 'Golden State Warriors', short: 'Warriors' },
  HOU: { full: 'Houston Rockets', short: 'Rockets' },
  IND: { full: 'Indiana Pacers', short: 'Pacers' },
  LAC: { full: 'LA Clippers', short: 'Clippers' },
  LAL: { full: 'Los Angeles Lakers', short: 'Lakers' },
  MEM: { full: 'Memphis Grizzlies', short: 'Grizzlies' },
  MIA: { full: 'Miami Heat', short: 'Heat' },
  MIL: { full: 'Milwaukee Bucks', short: 'Bucks' },
  MIN: { full: 'Minnesota Timberwolves', short: 'Timberwolves' },
  NOP: { full: 'New Orleans Pelicans', short: 'Pelicans' },
  NOR: { full: 'New Orleans Pelicans', short: 'Pelicans' },
  NO: { full: 'New Orleans Pelicans', short: 'Pelicans' },
  NYK: { full: 'New York Knicks', short: 'Knicks' },
  NY: { full: 'New York Knicks', short: 'Knicks' },
  OKC: { full: 'Oklahoma City Thunder', short: 'Thunder' },
  ORL: { full: 'Orlando Magic', short: 'Magic' },
  PHI: { full: 'Philadelphia 76ers', short: '76ers' },
  PHX: { full: 'Phoenix Suns', short: 'Suns' },
  PHO: { full: 'Phoenix Suns', short: 'Suns' },
  POR: { full: 'Portland Trail Blazers', short: 'Trail Blazers' },
  SAC: { full: 'Sacramento Kings', short: 'Kings' },
  SAS: { full: 'San Antonio Spurs', short: 'Spurs' },
  SAN: { full: 'San Antonio Spurs', short: 'Spurs' },
  SA: { full: 'San Antonio Spurs', short: 'Spurs' },
  TOR: { full: 'Toronto Raptors', short: 'Raptors' },
  UTA: { full: 'Utah Jazz', short: 'Jazz' },
  WAS: { full: 'Washington Wizards', short: 'Wizards' },
  WSH: { full: 'Washington Wizards', short: 'Wizards' },
};

const NFL_TEAMS: Record<string, { full: string; short: string }> = {
  ARI: { full: 'Arizona Cardinals', short: 'Cardinals' },
  ATL: { full: 'Atlanta Falcons', short: 'Falcons' },
  BAL: { full: 'Baltimore Ravens', short: 'Ravens' },
  BUF: { full: 'Buffalo Bills', short: 'Bills' },
  CAR: { full: 'Carolina Panthers', short: 'Panthers' },
  CHI: { full: 'Chicago Bears', short: 'Bears' },
  CIN: { full: 'Cincinnati Bengals', short: 'Bengals' },
  CLE: { full: 'Cleveland Browns', short: 'Browns' },
  DAL: { full: 'Dallas Cowboys', short: 'Cowboys' },
  DEN: { full: 'Denver Broncos', short: 'Broncos' },
  DET: { full: 'Detroit Lions', short: 'Lions' },
  GB: { full: 'Green Bay Packers', short: 'Packers' },
  HOU: { full: 'Houston Texans', short: 'Texans' },
  IND: { full: 'Indianapolis Colts', short: 'Colts' },
  JAX: { full: 'Jacksonville Jaguars', short: 'Jaguars' },
  JAC: { full: 'Jacksonville Jaguars', short: 'Jaguars' },
  KC: { full: 'Kansas City Chiefs', short: 'Chiefs' },
  LV: { full: 'Las Vegas Raiders', short: 'Raiders' },
  LAC: { full: 'Los Angeles Chargers', short: 'Chargers' },
  LAR: { full: 'Los Angeles Rams', short: 'Rams' },
  LA: { full: 'Los Angeles Rams', short: 'Rams' },
  MIA: { full: 'Miami Dolphins', short: 'Dolphins' },
  MIN: { full: 'Minnesota Vikings', short: 'Vikings' },
  NE: { full: 'New England Patriots', short: 'Patriots' },
  NO: { full: 'New Orleans Saints', short: 'Saints' },
  NYG: { full: 'New York Giants', short: 'Giants' },
  NYJ: { full: 'New York Jets', short: 'Jets' },
  PHI: { full: 'Philadelphia Eagles', short: 'Eagles' },
  PIT: { full: 'Pittsburgh Steelers', short: 'Steelers' },
  SF: { full: 'San Francisco 49ers', short: '49ers' },
  SEA: { full: 'Seattle Seahawks', short: 'Seahawks' },
  TB: { full: 'Tampa Bay Buccaneers', short: 'Buccaneers' },
  TEN: { full: 'Tennessee Titans', short: 'Titans' },
  WAS: { full: 'Washington Commanders', short: 'Commanders' },
  WSH: { full: 'Washington Commanders', short: 'Commanders' },
};

export function formatTeamFull(sport: Sport, raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const up = s.toUpperCase();
  if (sport === 'NBA' && NBA_TEAMS[up]) return NBA_TEAMS[up].full;
  if (sport === 'NFL' && NFL_TEAMS[up]) return NFL_TEAMS[up].full;
  return s;
}

export function formatTeamShort(sport: Sport, raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const up = s.toUpperCase();
  if (sport === 'NBA' && NBA_TEAMS[up]) return NBA_TEAMS[up].short;
  if (sport === 'NFL' && NFL_TEAMS[up]) return NFL_TEAMS[up].short;
  return s;
}

/**
 * Chuẩn hóa chuỗi Vegas Needs / Outcome từ Apps Script:
 * - Spd: -> Spread: | Tot: -> Total:
 * - U xa / U sát / O sát / O xa -> Under sâu / Under sát / Over sát / Over sâu
 * - Thay mã đội 2-3 ký tự thành tên đội rõ ràng
 */
export function expandBettingText(
  text: string | null | undefined,
  sport: Sport,
  homeCode?: string,
  awayCode?: string
): string {
  if (!text) return '';
  let s = String(text)
    .replace(/\bSpd\b/g, 'Spread')
    .replace(/\bTot\b/g, 'Total')
    .replace(/\bU xa\b/g, 'Under sâu')
    .replace(/\bU sát\b/g, 'Under sát')
    .replace(/\bO sát\b/g, 'Over sát')
    .replace(/\bO xa\b/g, 'Over sâu');

  if (sport === 'NBA' || sport === 'NFL') {
    const codes = [homeCode, awayCode].filter((x): x is string => Boolean(x && x.length <= 4));
    for (const c of codes) {
      const full = formatTeamFull(sport, c);
      if (full && full !== c) {
        const escaped = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const rx = new RegExp('\\b' + escaped + '\\b', 'g');
        s = s.replace(rx, full);
      }
    }
  }
  return s;
}
