export type PillarStatus = 'GREEN' | 'YELLOW' | 'RED';

export interface SoccerFormulaInput {
  h_gs: number;
  h_xg: number;
  h_xga: number;
  h_cs: number;
  h_fts: number;
  a_gs: number;
  a_xg: number;
  a_xga: number;
  a_cs: number;
  a_fts: number;
  ah_line?: number | null;
  filter_note?: string;
}

export interface SoccerEvalPublic {
  o25_verdict: 'PASS' | 'PASS LỎNG' | 'SKIP';
  o25_label: string;
  tong_xg?: number;
  tong_xga?: number;
  tong_cs?: number;
  tong_fts?: number;
  sum_cs_fts?: number;
  pillars?: {
    xg: PillarStatus;
    xga: PillarStatus;
    cs: PillarStatus;
    fts: PillarStatus;
  };
  soft_pillars?: string[];
  ah_delta?: number;
  fair_ah?: string;
  ah_line: number | null;
  ah_edge?: number | null;
  ah_verdict: string;
  deep_trap: boolean;
  filter_note?: string;
  approved_at?: string;
}

export interface SoccerEvalInternal {
  h_conversion: number;
  h_conv_flag: 'OK' | 'Chân Gỗ' | 'Overperform' | string;
  a_conversion: number;
  a_conv_flag: 'OK' | 'Chân Gỗ' | 'Overperform' | string;
  ngoi_no: number;
  ngoi_no_src: string;
  monster_carry: boolean;
  high_variance: boolean;
  ah_risk_flags: string[];
  inputs: SoccerFormulaInput;
}

export interface SoccerEvalResult {
  public_eval: SoccerEvalPublic;
  internal_eval: SoccerEvalInternal;
}
