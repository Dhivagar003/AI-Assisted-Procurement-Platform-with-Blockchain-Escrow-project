import { createFileRoute } from '@tanstack/react-router';

/**
 * Pine Labs webhook (payment.captured / payment.failed). The X-VERIFY header must match
 * HMAC-SHA256(secret, base64(body)); unsigned or altered calls are rejected without changing anything.
 * Processing is idempotent, so Pine Labs retries are safe.
 */
export const Route = createFileRoute('/api/public/payments/plural/webhook')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        if (raw.length > 64_000) return new Response('Payload too large', { status: 413 });
        const server = await import('@/lib/api/payment.server');
        if (!server.pluralConfig()) return new Response('Payments are not configured', { status: 503 });
        const signature = request.headers.get('x-verify') ?? '';
        if (!(await server.verifyPluralWebhook(raw, signature))) return new Response('Invalid signature', { status: 401 });
        let body: { event_name?: string; merchant_response?: Record<string, unknown> };
        try { body = JSON.parse(raw) as typeof body; } catch { return new Response('Invalid JSON', { status: 400 }); }
        const fields = Object.fromEntries(Object.entries(body.merchant_response ?? {}).map(([k, v]) => [k, v == null ? '' : String(v)]));
        const result = server.interpretPluralResult(fields);
        if (body.event_name === 'payment.failed' && result.outcome === 'pending') result.outcome = 'failed';
        try {
          const settled = await server.settlePluralResult(result, `webhook:${signature}`);
          return Response.json({ ok: true, status: settled.status });
        } catch (e) {
          console.error('Pine Labs webhook failed', e instanceof Error ? e.message : e);
          return new Response('Could not process the event', { status: 500 });
        }
      },
    },
  },
});
