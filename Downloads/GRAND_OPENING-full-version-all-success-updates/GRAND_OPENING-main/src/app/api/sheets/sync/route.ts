import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  const webhook = process.env.GOOGLE_SHEETS_WEBHOOK_URL;
  const secret = process.env.GOOGLE_SHEETS_WEBHOOK_SECRET;
  if (!webhook) return NextResponse.json({ ok: false, message: 'GOOGLE_SHEETS_WEBHOOK_URL is not configured.' }, { status: 200 });

  const payload = await request.json();
  const response = await fetch(webhook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret, payload })
  });

  if (!response.ok) {
    return NextResponse.json({ ok: false, status: response.status, message: 'Spreadsheet webhook failed.' }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
