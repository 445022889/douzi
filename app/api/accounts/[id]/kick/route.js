import { NextResponse } from 'next/server';
import { kickAccountDevices } from '../../../../../lib/accounts.js';
import { ensureScheduler } from '../../../../../lib/scheduler.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(_request, context) {
  try {
    ensureScheduler();
    const { id } = await context.params;
    const result = await kickAccountDevices(id, { refreshAfter: true });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
}
