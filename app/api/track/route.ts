import { NextRequest, NextResponse } from 'next/server';
import { Logger, MetricsCollector } from '../../../lib/observability';

const logger = new Logger('track');
const metrics = new MetricsCollector();

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const event = typeof body?.event === 'string' ? body.event : 'unknown';
    const value = typeof body?.value === 'number' ? body.value : 1;
    await logger.info('tracked', { event, value });
    metrics.record(event, value);
    return NextResponse.json({ ok: true, event, value });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message ?? 'unknown' }, { status: 500 });
  }
}
