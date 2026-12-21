import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function getSupaConfig() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return { url, key };
}

export async function GET(req: NextRequest) {
  const { url, key } = getSupaConfig();
  if (!url || !key) {
    return NextResponse.json({ cards: [] }, { status: 200 });
  }

  const sp = req.nextUrl.searchParams;
  const matchKey = (sp.get('match_key') || '').trim();
  const home = (sp.get('home') || '').trim().toUpperCase();
  const away = (sp.get('away') || '').trim().toUpperCase();
  const slateDate = (sp.get('slate_date') || '').trim();

  const qs = new URLSearchParams();
  qs.set('select', 'id,sport,slate_date,home_team,away_team,match_key,kickoff_at,card_data,updated_at');
  qs.set('sport', 'eq.NBA');
  qs.set('order', 'updated_at.desc');
  qs.set('limit', matchKey || (home && away) ? '1' : '30');

  if (matchKey) {
    qs.set('match_key', `eq.${matchKey}`);
  } else if (home && away) {
    qs.set('home_team', `eq.${home}`);
    qs.set('away_team', `eq.${away}`);
  }
  if (slateDate) {
    qs.set('slate_date', `eq.${slateDate}`);
  }

  try {
    const res = await fetch(`${url}/rest/v1/model_cards?${qs.toString()}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return NextResponse.json({ cards: [] }, { status: 200 });
    }
    const rows = await res.json();
    // Return strictly sanitized public card_data only (zero internal job/branch metadata)
    const cards = (Array.isArray(rows) ? rows : []).map((r: Record<string, unknown>) => ({
      id: r.id,
      match_key: r.match_key,
      slate_date: r.slate_date,
      home_team: r.home_team,
      away_team: r.away_team,
      kickoff_at: r.kickoff_at,
      card_data: r.card_data,
      updated_at: r.updated_at,
    }));
    return NextResponse.json({ cards });
  } catch {
    return NextResponse.json({ cards: [] }, { status: 200 });
  }
}
