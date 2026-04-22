import { NextResponse } from 'next/server';
import { createPendingLoginAccount, importCookies, listAccounts } from '../../../lib/accounts.js';
import { ensureScheduler } from '../../../lib/scheduler.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function ok(data) {
  return NextResponse.json({ ok: true, ...data });
}

function fail(error, status = 400) {
  return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status });
}

export async function GET() {
  try {
    const scheduler = ensureScheduler();
    return ok({ accounts: listAccounts(), scheduler });
  } catch (error) {
    return fail(error, 500);
  }
}

export async function POST(request) {
  try {
    ensureScheduler();
    const body = await request.json();
    if (body.createPending) {
      const account = createPendingLoginAccount(body.sourceName || '新浏览器登录');
      return ok({ account });
    }
    const sourceName = body.sourceName || '手动导入';
    const input = body.cookies ?? body.cookiesText;
    const result = await importCookies(input, sourceName);
    return ok(result);
  } catch (error) {
    return fail(error);
  }
}
