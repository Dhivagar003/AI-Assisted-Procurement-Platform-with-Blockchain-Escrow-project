import { createFileRoute } from '@tanstack/react-router';

/**
 * Pine Labs posts the checkout result here (browser form post). The signature (`dia_secret`) is
 * verified before anything changes; a captured payment locks the escrow, then the buyer is sent back
 * to their invoices where the screen confirms the result.
 */
export const Route = createFileRoute('/api/public/payments/plural/return')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const origin = new URL(request.url).origin;
        const back = (q: Record<string, string>) => Response.redirect(`${origin}/manager/invoices?${new URLSearchParams(q).toString()}`, 303);
        let fields: Record<string, string> = {};
        try {
          const type = request.headers.get('content-type') ?? '';
          if (type.includes('application/json')) {
            const body = (await request.json()) as Record<string, unknown>;
            fields = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v == null ? '' : String(v)]));
          } else {
            const form = await request.formData();
            form.forEach((v, k) => { if (typeof v === 'string') fields[k] = v; });
          }
        } catch {
          return back({ payment_error: 'unreadable' });
        }
        const server = await import('@/lib/api/payment.server');
        const sigKey = Object.keys(fields).find(k => k.toLowerCase() === 'dia_secret' || k.toLowerCase() === 'ppc_dia_secret');
        const signature = sigKey ? fields[sigKey] ?? '' : '';
        if (!(await server.verifyPluralSignature(fields, signature))) {
          console.error('Pine Labs return: signature check failed');
          return back({ payment_error: 'signature' });
        }
        try {
          const result = server.interpretPluralResult(fields);
          const settled = await server.settlePluralResult(result, `return:${signature}`);
          return settled.payment_id ? back({ payment: settled.payment_id }) : back({ payment_error: 'unknown' });
        } catch (e) {
          console.error('Pine Labs return failed', e instanceof Error ? e.message : e);
          return back({ payment_error: 'server' });
        }
      },
    },
  },
});
