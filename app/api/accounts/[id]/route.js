import { NextResponse } from 'next/server';
import { deleteAccount, getPublicAccount, setAutoKickEnabled } from '../../../../lib/accounts.js';
import { ensureScheduler } from '../../../../lib/scheduler.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request, context) {
  try {
    ensureScheduler();
    const { id } = await context.params;
    const account = getPublicAccount(id);
    if (!account) return NextResponse.json({ ok: false, error: '账号不存在' }, { status: 404 });
    return NextResponse.json({ ok: true, account });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(request, context) {
  try {
    ensureScheduler();
    const { id } = await context.params;
    const body = await request.json();
    const account = setAutoKickEnabled(id, Boolean(body.autoKickEnabled));
    return NextResponse.json({ ok: true, account });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
}

export async function DELETE(_request, context) {
  try {
    ensureScheduler();
    const { id } = await context.params;
    const deleted = deleteAccount(id);
    return NextResponse.json({ ok: true, deleted });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
}
