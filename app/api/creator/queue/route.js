import { NextResponse } from 'next/server';
import { queueCreationTasks } from '../../../../lib/creator.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const result = queueCreationTasks(body.promptText, {
      accountIds: body.accountIds,
      ratio: body.ratio,
      mode: body.mode,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
}
