import { NextResponse } from 'next/server';
import { runCreationQueue } from '../../../../lib/creator.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const result = await runCreationQueue({
      batchId: body.batchId || null,
      limit: body.limit || null,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
}
