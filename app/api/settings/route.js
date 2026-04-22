import { NextResponse } from 'next/server';
import { getDesktopSettings, updateDesktopSettings } from '../../../lib/settings.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return NextResponse.json({ ok: true, settings: getDesktopSettings() });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(request) {
  try {
    const body = await request.json();
    return NextResponse.json({ ok: true, settings: updateDesktopSettings(body || {}) });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
}
