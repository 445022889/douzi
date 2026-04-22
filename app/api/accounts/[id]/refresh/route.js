import { NextResponse } from 'next/server';
import { refreshAccount } from '../../../../../lib/accounts.js';
import { ensureScheduler } from '../../../../../lib/scheduler.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(_request, context) {
  try {
    ensureScheduler();
    const { id } = await context.params;
    const account = await refreshAccount(id);
    return NextResponse.json({ ok: true, account });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
}
