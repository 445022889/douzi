import { NextResponse } from 'next/server';
import { checkAllAccountCookies } from '../../../../lib/accounts.js';
import { ensureScheduler } from '../../../../lib/scheduler.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    ensureScheduler();
    const result = await checkAllAccountCookies();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
}
