// app/api/rando/heart/route.js
import { NextResponse } from 'next/server';
import createServerSupabaseClient from '../../../../lib/supabaseClient.server';
import { createRateLimiter } from '../../../../lib/rateLimiter';

// Generous enough for someone hearting as sentences change, tight enough
// to stop a script inflating counts from one IP.
const heartLimiter = createRateLimiter(30);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req) {
  try {
    const ip = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown';

    if (!heartLimiter.allow(ip)) {
      return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
    }

    const body = await req.json().catch(() => null);
    const id = (body?.id || '').toString();
    if (!UUID_RE.test(id)) return NextResponse.json({ error: 'bad_id' }, { status: 400 });

    const supabase = createServerSupabaseClient();
    const { data, error } = await supabase.rpc('increment_sentence_hearts', { sentence_id: id });

    if (error) {
      console.error('supabase heart error', error);
      return NextResponse.json({ error: 'db_error' }, { status: 500 });
    }
    if (data === null) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    return NextResponse.json({ ok: true, hearts: data });
  } catch (err) {
    console.error('unexpected error in /api/rando/heart', err);
    return NextResponse.json({ error: 'server_error' }, { status: 500 });
  }
}
