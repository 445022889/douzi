import { NextResponse } from 'next/server';
import { ensureScheduler } from '../../../../lib/scheduler.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ ok: true, scheduler: ensureScheduler() });
}
