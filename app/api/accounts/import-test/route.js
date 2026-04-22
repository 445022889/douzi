import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { importCookies } from '../../../../lib/accounts.js';
import { ensureScheduler } from '../../../../lib/scheduler.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    ensureScheduler();
    const file = path.join(process.cwd(), 'doubao-test.json');
    const text = await fs.readFile(file, 'utf8');
    const result = await importCookies(text, 'doubao-test.json');
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
}
