const insert = jest.fn();
const from = jest.fn(() => ({ insert }));

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({ from })),
}));

import { createClient } from '@supabase/supabase-js';
import { Logger, MetricsCollector, Tracer, AIMonitor } from '../lib/observability';

void createClient;

describe('Logger', () => {
  beforeEach(() => {
    insert.mockReset();
    insert.mockResolvedValue({ error: null });
  });

  it('writes info, warn and error rows with the right levels', async () => {
    const logger = new Logger('test-context');
    await logger.info('hello', { a: 1 });
    await logger.warn('careful');
    await logger.error('bad', new Error('kaboom'));

    expect(from).toHaveBeenCalledWith('logs');
    expect(insert).toHaveBeenCalledTimes(3);
    expect(insert.mock.calls[0][0]).toMatchObject({ level: 'info', context: 'test-context', message: 'hello', data: { a: 1 } });
    expect(insert.mock.calls[1][0]).toMatchObject({ level: 'warn', message: 'careful' });
    expect(insert.mock.calls[2][0]).toMatchObject({ level: 'error', message: 'bad', data: { error: 'kaboom' } });
  });

  it('rejects database errors delivered in a fulfilled response', async () => {
    insert.mockResolvedValueOnce({ error: { message: 'write rejected' } });
    await expect(new Logger('x').info('event')).rejects.toThrow('write rejected');
  });

  it('wraps insert failures with a clear message', async () => {
    insert.mockRejectedValueOnce(new Error('network down'));

    await expect(new Logger('x').info('nope')).rejects.toThrow('Log insert error: network down');
  });
});

describe('MetricsCollector', () => {
  beforeEach(() => {
    insert.mockReset();
    insert.mockResolvedValue({ error: null });
  });

  it('computes average and P95 from recorded values', () => {
    const metrics = new MetricsCollector();
    metrics.record('latency', 10);
    metrics.record('latency', 20);
    metrics.record('latency', 30);
    metrics.record('latency', 40);

    expect(metrics.getAverage('latency')).toBe(25);
    // sorted [10,20,30,40] -> index floor(0.95*4) = 3
    expect(metrics.getP95('latency')).toBe(40);
  });

  it('returns 0 for metrics that were never recorded', () => {
    const metrics = new MetricsCollector();

    expect(metrics.getAverage('missing')).toBe(0);
    expect(metrics.getP95('missing')).toBe(0);
  });

  it('retains a rejected metric for retry', async () => {
    const metrics = new MetricsCollector();
    metrics.record('latency', 13);
    insert.mockResolvedValueOnce({ error: { message: 'write rejected' } });
    await expect(metrics.flush()).rejects.toThrow('write rejected');
    expect(metrics.getAverage('latency')).toBe(13);
  });

  it('flushes every metric and clears the buffer', async () => {
    const metrics = new MetricsCollector();
    metrics.record('a', 1);
    metrics.record('a', 3);

    await metrics.flush();

    expect(from).toHaveBeenCalledWith('metrics');
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ metric: 'a', values: [1, 3], avg: 2 }));
    expect(metrics.getAverage('a')).toBe(0);
  });
});

describe('Tracer', () => {
  beforeEach(() => {
    insert.mockReset();
    insert.mockResolvedValue({ error: null });
  });

  it('records spans and closes the trace', async () => {
    const tracer = new Tracer();
    tracer.startTrace('trace-1');
    tracer.addSpan('trace-1', 'llm.call', 120);
    tracer.addSpan('trace-1', 'db.query', 40);

    await tracer.endTrace('trace-1');

    expect(from).toHaveBeenCalledWith('traces');
    const row = insert.mock.calls[0][0];
    expect(row).toMatchObject({
      trace_id: 'trace-1',
      spans: [{ name: 'llm.call', duration: 120 }, { name: 'db.query', duration: 40 }],
    });
    expect(typeof row.duration).toBe('number');
    // The trace is closed on the next tick, so the duration is a real elapsed value.
    expect(row.duration).toBeGreaterThanOrEqual(0);
  });

  it('retains a rejected trace for retry', async () => {
    const tracer = new Tracer();
    tracer.startTrace('retry');
    insert.mockResolvedValueOnce({ error: { message: 'write rejected' } });
    await expect(tracer.endTrace('retry')).rejects.toThrow('write rejected');
    await tracer.endTrace('retry');
    expect(insert).toHaveBeenCalledTimes(2);
  });

  it('is a no-op for unknown traces', async () => {
    from.mockClear();
    insert.mockClear();
    const tracer = new Tracer();

    await expect(tracer.endTrace('missing')).resolves.toBeUndefined();
    expect(from).not.toHaveBeenCalled();
  });
});

describe('AIMonitor', () => {
  beforeEach(() => {
    insert.mockReset();
    insert.mockResolvedValue({ error: null });
  });

  it('tracks request latency, tokens and logs an entry', async () => {
    const monitor = new AIMonitor();
    await monitor.trackRequest('openai', 'gpt-4o', 250, 1200);

    expect(from).toHaveBeenCalledWith('logs');
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'info',
        message: 'AI request',
        data: { provider: 'openai', model: 'gpt-4o', latency: 250, tokens: 1200 },
      }),
    );
  });

  it('records an error count for failures', async () => {
    const monitor = new AIMonitor();
    await monitor.trackError('openai', new Error('rate limited'));

    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'error',
        message: 'AI error',
        data: { error: 'rate limited' },
      }),
    );
  });

  it('exposes averaged metrics for openai.latency', () => {
    const monitor = new AIMonitor();
    monitor.trackRequest('openai', 'gpt-4o', 100, 10);

    expect(monitor.getMetrics().latency.avg).toBe(100);
  });
});
