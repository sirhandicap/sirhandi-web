import { createClient } from '@supabase/supabase-js';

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
  // NBA / NFL Quant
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
  // Soccer 1X2 / Dixon-Coles / Quant O/U & AH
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
}

export interface ResultData {
  score_ft?: string;
  btts?: string;
  over25?: string;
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
  teaser_data: TeaserData;
  vip_data: VipData | null; // null when stripped by server paywall
  result_data: ResultData;
  updated_at: string;
  book_map_stake?: number;
  book_map_needs?: string;
}

export interface BookMapRow {
  match_key: string;
  sport: Sport;
  total_stake_usd: number;
  venues: Array<Record<string, unknown>>;
  matrix_2d: Record<string, unknown>;
  summary: Record<string, unknown>;
  updated_at: string;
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
  });
}

export function isPaywallEnabled(): boolean {
  return String(process.env.PAYWALL_ENABLED || 'false').toLowerCase() === 'true';
}
