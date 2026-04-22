import { NextResponse } from 'next/server';
import { clearCreationTasks } from '../../../../lib/creator.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const result = clearCreationTasks({ statuses: body.statuses });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
}
