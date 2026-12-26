import { createClient } from '@supabase/supabase-js';
import type { SoccerEvalInternal, SoccerEvalPublic } from './soccerTypes';

export type Sport = 'SOCCER' | 'NBA' | 'NFL';

export interface TeaserData {
  source?: string;
  signal_label?: string;
  agreement?: string;
  splits_flag?: string;
  line_move?: string;
  spd_open?: number | string | null;
  spd_now?: number | string | null;
  tot_open?: number | string | null;
  tot_now?: number | string | null;
  poly_vol60?: number | null;
  poly_wallets?: number | null;
  poly_score?: string | number | null;
  poly_side?: string;
  poly_move?: string;
  poly_max_order?: number | null;
  poly_odds_dec?: number | null;
  draw_vs_dog?: string;
  odds_1x?: { h: number; d: number; a: number } | null;
  odds_pin?: { h: number; d: number; a: number } | null;
  book_stake_usd?: number | null;
  top2_summary?: string;
  venue_weather?: string;
  lineup_status?: string;
}

export interface VipData {
  model_spread?: number | string | null;
  model_total?: number | string | null;
  proj_away?: number | string | null;
  proj_home?: number | string | null;
  home_win_prob?: number | string | null;
  edge_spd?: number | string | null;
  edge_tot?: number | string | null;
  spd_bets_home?: string | number | null;
  spd_money_home?: string | number | null;
  tot_bets_over?: string | number | null;
  tot_money_over?: string | number | null;
  sim_id?: string;
  rest_note?: string;
  note_tay?: string;
  inactives_t90?: string;
  delta_note?: string;
  o25_implied_1x?: number | null;
  o25_implied_pin?: number | null;
  labels_1x?: string;
  labels_pin?: string;
  detail?: string;
  fav_1x?: string;
  fav_odds_1x?: number | null;
  gap_1x?: number | null;
  fav_pin?: string;
  fav_odds_pin?: number | null;
  gap_pin?: number | null;
  quant_ou?: string;
  quant_ah?: string;
  note_sbobet?: string;
  top2_detail?: string;
  soccer_eval?: SoccerEvalPublic | null;
  soccer_eval_internal?: SoccerEvalInternal | null;
  nfl_t90?: NflT90Summary | null;
}

export interface NflT90Summary {
  model_total?: number | null;
  total_lean?: 'OVER' | 'UNDER' | 'EVEN' | null;
  total_note?: string | null;
  spread_note?: string | null;
  weather?: string | null;
  qb_matchup?: string | null;
  updated_at?: string | null;
}

export interface ResultData {
  score_ft?: string;
  btts?: string;
  over25?: string;
}

export interface MatrixCell {
  prob: number;
  ev_pl: number | null;
  min_pl?: number | null;
  max_pl?: number | null;
  valid: boolean;
}

export interface MarginalStat {
  prob: number;
  ev_pl: number | null;
}

export interface Grid4x4Matrix {
  fav_team: string;
  dog_team: string;
  fav_spread: number | null;
  total_line: number;
  has_ml: boolean;
  is_spread_mode: boolean;
  rows: Array<{
    key: string;
    team_side: 'FAV' | 'DOG';
    cover_side: 'FAV_COVER' | 'DOG_COVER';
    range: string;
    prob: number;
  }>;
  cols: Array<{
    key: string;
    side: 'UNDER' | 'OVER';
    range: string;
    prob: number;
  }>;
  cells: MatrixCell[][];
  marginals: {
    under: MarginalStat;
    over: MarginalStat;
    fav_cover: MarginalStat;
    dog_cover: MarginalStat;
    row_totals: MarginalStat[];
    col_totals: MarginalStat[];
  };
  best_cell?: { r: number; c: number; ev_pl: number; prob: number } | null;
  worst_cell?: { r: number; c: number; ev_pl: number; prob: number } | null;
}

export interface DynamicUsMatrix {
  type?: string;
  fav_team?: string;
  dog_team?: string;
  fav_spread?: number | null;
  total_line?: number | null;
  has_ml?: boolean;
  rows: Array<{ key: string; label: string; short: string }>;
  cols: Array<{ key: string; label: string; range: string }>;
  cells: MatrixCell[][];
  worst?: { label: string; ev_pl: number; prob: number } | null;
  best?: { label: string; ev_pl: number; prob: number } | null;
}

export interface StaticGridMatrix {
  rows: Array<{ label: string; prob: number }>;
  cols: Array<{ label: string; prob: number }>;
  cells: MatrixCell[][];
  best?: { label: string; ev_pl: number; prob: number } | null;
  worst?: { label: string; ev_pl: number; prob: number } | null;
}

export interface SoccerDcGrid {
  line?: number;
  rows: Array<{ key?: string; label: string; prob: number }>;
  cols: Array<{ key?: string; label: string; range?: string; prob: number }>;
  cells: Array<Array<{ prob: number; valid: boolean }>>;
  o25_pct?: number | null;
}

export interface VenueItem {
  name: string;
  stake_usd: number;
  pl?: { H: number; X: number; A: number };
  ou?: { O: number; U: number } | null;
  odds?: string;
  note?: string;
}

export interface BookMapSummary {
  vegas_needs?: string;
  spread_needs?: string;
  total_needs?: string;
  expected_pl?: number | null;
  book_win_pct?: number | null;
  book_loss_pct?: number | null;
  swing?: number | null;
  spd_money_home_pct?: number | null;
  tot_money_over_pct?: number | null;
  spd_bets_home_pct?: number | null;
  tot_bets_over_pct?: number | null;
  best_label?: string;
  best_pl?: number | null;
  best_prob?: number | null;
  worst_label?: string;
  worst_pl?: number | null;
  worst_prob?: number | null;
  pin_h?: number | null;
  pin_x?: number | null;
  pin_a?: number | null;
  prob_h?: number | null;
  prob_x?: number | null;
  prob_a?: number | null;
  prob_o?: number | null;
  pin_ah_line?: number | null;
  pin_ah_home?: number | null;
  pin_ah_away?: number | null;
  pin_tot_line?: number | null;
  pin_tot_over?: number | null;
  pin_tot_under?: number | null;
  diag_status?: 'AGREE' | 'CONFLICT' | 'DEEP' | 'SINGLE' | string;
  diag_note?: string;
  // Snapshot freeze metadata (set by /api/sync)
  snapshot_status?: 'PREGAME_LIVE' | 'FROZEN_WITH_INGAME' | string;
  pregame_frozen_at?: string | null;
  ingame_updated_at?: string | null;
  ingame_stake_delta?: number | null;
  money_changed_at?: string | null;
  splits_direction?: SplitsDirectionSummary | null;
}

export type FlowStrength = 'STRONG' | 'LEAN' | 'CONFLICT' | 'NEUTRAL';

export interface SplitsDirectionSummary {
  spread_side: 'HOME' | 'AWAY' | null;
  spread_strength: FlowStrength;
  total_side: 'OVER' | 'UNDER' | null;
  total_strength: FlowStrength;
  admin_rules?: string[];
}

export interface BookMapSnapshot {
  captured_at: string;
  total_stake_usd: number;
  venues: VenueItem[];
  grid_4x4?: Grid4x4Matrix | null;
  dynamic?: DynamicUsMatrix | null;
  static_grid?: StaticGridMatrix | null;
  line?: number | null;
  pl?: { H: number; X: number; A: number } | null;
  ou?: { O: number; U: number } | null;
  dc_grid?: SoccerDcGrid | null;
  soccer_v2?: Record<string, unknown> | null;
  summary: BookMapSummary;
}

export interface BookMapMatrix2D {
  type?: string;
  fav_team?: string;
  dog_team?: string;
  fav_spread?: number | null;
  total_line?: number | null;
  has_ml?: boolean;
  rows?: Array<{ key: string; label: string; short: string }>;
  cols?: Array<{ key: string; label: string; range: string }>;
  cells?: MatrixCell[][];
  worst?: { label: string; ev_pl: number; prob: number } | null;
  best?: { label: string; ev_pl: number; prob: number } | null;
  grid_4x4?: Grid4x4Matrix | null;
  dynamic?: DynamicUsMatrix | null;
  static_grid?: StaticGridMatrix | null;
  line?: number | null;
  pl?: { H: number; X: number; A: number } | null;
  ou?: { O: number; U: number } | null;
  dc_grid?: SoccerDcGrid | null;
  soccer_v2?: Record<string, unknown> | null;
  // Snapshot layers (frozen at kickoff + live in-game cumulative)
  pregame_snapshot?: BookMapSnapshot | null;
  ingame_current?: BookMapSnapshot | null;
}

export interface BookMapRow {
  match_key: string;
  sport: Sport;
  total_stake_usd: number;
  venues: VenueItem[];
  matrix_2d: BookMapMatrix2D;
  summary: BookMapSummary;
  updated_at: string;
  is_locked?: boolean;
  is_public?: boolean;
}

export interface MatchRow {
  match_key: string;
  sport: Sport;
  league: string | null;
  home_team: string;
  away_team: string;
  kickoff_at: string | null;
  status: string;
  signal_tier: string;
  is_public?: boolean;
  is_locked?: boolean;
  teaser_data: TeaserData;
  vip_data: VipData | null;
  result_data: ResultData;
  updated_at: string;
  book_map_stake?: number;
  book_map_needs?: string;
}

export function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !secretKey) {
    return null;
  }

  return createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
    },
  });
}

export function isPaywallEnabled(): boolean {
  return String(process.env.PAYWALL_ENABLED || 'false').toLowerCase() === 'true';
}

export function getSupabasePublic() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const pubKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !pubKey) {
    return null;
  }

  return createClient(url, pubKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
    },
  });
}
