/**
 * Escrow payments: Pine Labs (Plural) checkout, the manual UPI fallback and gateway refunds.
 * Every function runs as the signed-in user, so the database rules decide who may pay which invoice;
 * the amount is always computed in the database (whole paise) from the stored invoice lines.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const plain = (m: string) =>
  m.replace(/^.*?ERROR:\s*/i, "").trim() || "Something went wrong. Please try again.";

/** Which payment methods are switched on (no secrets are returned). */
export const paymentOptionsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { pluralConfig, upiEscrowAccount } = await import("./payment.server");
    const c = pluralConfig();
    const { canDemo } = await import("./test-payment.server");
    return {
      demo: canDemo(getRequest()),
      gateway: !!c,
      env: c?.env ?? null,
      upi: upiEscrowAccount(),
    };
  });

function appOrigin() {
  const fixed = process.env["APP_BASE_URL"]?.trim();
  if (fixed) return fixed.replace(/\/+$/, "");
  const req = getRequest();
  const origin = req.headers.get("origin");
  if (origin && /^https?:\/\//.test(origin)) return origin;
  const u = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? u.host;
  return `${proto}://${host}`;
}

/** Start a Pine Labs checkout for one pending invoice: returns the order token, access code and hosted checkout URL. */
export const createPaymentSessionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ invoice_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const server = await import("./payment.server");
    if (!server.pluralConfig())
      throw new Error(
        "Card, UPI and net banking checkout is not switched on yet. Use a UPI transfer or cash on delivery.",
      );
    const { data: started, error } = await context.supabase.rpc("start_invoice_payment", {
      p_invoice: data.invoice_id,
      p_provider: "plural",
    });
    if (error) throw new Error(plain(error.message));
    const s = started as { payment_id: string; merchant_txn_id: string; amount_paise: number };
    const { data: me } = await context.supabase
      .from("profiles")
      .select("phone")
      .eq("id", context.userId)
      .maybeSingle();
    const email = typeof context.claims?.email === "string" ? context.claims.email : null;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    try {
      const order = await server.createPluralOrderPayload(
        Number(s.amount_paise),
        data.invoice_id,
        email,
        me?.phone ?? null,
        {
          merchantTxnId: s.merchant_txn_id,
          returnUrl: `${appOrigin()}/api/public/payments/plural/return`,
        },
      );
      await supabaseAdmin.rpc("set_payment_token", {
        p_payment: s.payment_id,
        p_token: order.token,
      });
      return {
        payment_id: s.payment_id,
        amount_paise: Number(s.amount_paise),
        order_token: order.token,
        access_code: order.accessCode,
        redirect_url: order.redirectUrl,
        env: order.env,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("Pine Labs order failed", msg);
      await supabaseAdmin.rpc("record_payment_failure", {
        p_payment: s.payment_id,
        p_reason: `Checkout could not start: ${msg}`.slice(0, 300),
      });
      throw new Error(`Pine Labs could not start the checkout. ${msg}`);
    }
  });

/**
 * Confirm a payment after the customer returns from checkout (or while waiting): asks Pine Labs for the
 * signed status of the transaction, verifies the signature and, when captured, locks the escrow through
 * lock_escrow_payment. Safe to call repeatedly.
 */
export const confirmPaymentWebhookFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ payment_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    // Reading through the user's own client proves the caller may see this payment.
    const { data: p, error } = await context.supabase
      .from("payments")
      .select("id, invoice_id, provider, status, merchant_txn_id, amount_paise, failure_reason")
      .eq("id", data.payment_id)
      .maybeSingle();
    if (error || !p) throw new Error("Payment not found.");
    if (p.provider === "plural" && p.status === "created") {
      const server = await import("./payment.server");
      if (server.pluralConfig()) {
        try {
          const r = await server.inquirePluralPayment(p.merchant_txn_id);
          await server.settlePluralResult(r, `inquiry:${r.raw["ppc_DIA_SECRET"] ?? ""}`, {
            fromInquiry: true,
          });
        } catch (e) {
          console.error("Pine Labs inquiry failed", e instanceof Error ? e.message : e);
        }
      }
    }
    const { data: now } = await context.supabase
      .from("payments")
      .select("status, failure_reason, refund_status")
      .eq("id", p.id)
      .maybeSingle();
    return {
      payment_id: p.id,
      invoice_id: p.invoice_id,
      status: (now?.status ?? p.status) as
        "created" | "pending_verification" | "captured" | "failed" | "cancelled",
      failure_reason: now?.failure_reason ?? null,
      refund_status: now?.refund_status ?? null,
    };
  });

/** Decide disputes whose review ended, then start Pine Labs refunds for escrow decided in the buyer's favour. */
export const settleDisputesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: decided } = await context.supabase.rpc("settle_due_disputes");
    const { data: due } = await context.supabase
      .from("payments")
      .select("id, gateway_txn_id, amount_paise, merchant_txn_id, refund_reason")
      .eq("provider", "plural")
      .eq("status", "captured")
      .eq("refund_status", "pending")
      .limit(20);
    if (!due?.length) return { decided: Number(decided ?? 0), refunds: 0 };
    const server = await import("./payment.server");
    if (!server.pluralConfig()) return { decided: Number(decided ?? 0), refunds: 0 };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let refunds = 0;
    for (const p of due) {
      const { data: claimed } = await supabaseAdmin.rpc("claim_refund", { p_payment: p.id });
      if (!claimed) continue; // another device is already refunding this payment
      try {
        const r = await server.processPluralRefund(
          p.gateway_txn_id ?? "",
          Number(p.amount_paise),
          p.refund_reason ?? "Escrow refund",
          `RF${p.merchant_txn_id}`.slice(0, 40),
        );
        await supabaseAdmin.rpc("record_refund", {
          p_payment: p.id,
          p_status: r.status,
          p_txn: r.refundTxnId,
          p_reference: r.message,
        });
        refunds++;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("Pine Labs refund failed", msg);
        await supabaseAdmin.rpc("record_refund", {
          p_payment: p.id,
          p_status: "failed",
          p_reference: msg.slice(0, 100),
        });
      }
    }
    return { decided: Number(decided ?? 0), refunds };
  });

export const testPaymentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        invoice: z.string().uuid(),
        expected: z.number().int().positive(),
        action: z.enum(["view", "lock", "release", "dispute"]),
        code: z.string().max(6).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { canDemo, execute } = await import("./test-payment.server");
    if (!canDemo(getRequest())) throw Error("off");
    try {
      return { ok: true as const, snapshot: await execute(data, context.supabase, context.userId) };
    } catch (err) {
      const reason = err instanceof Error ? err.message : "";
      const issue =
        reason === "Drop pin required"
          ? "missingPin"
          : reason === "access"
            ? "access"
            : reason === "changed" || reason === "Invoice changed"
              ? "changed"
              : reason === "Insufficient test balance"
                ? "low"
                : reason === "Invalid practice code"
                  ? "wrong"
                  : reason === "Invalid transition"
                    ? "stale"
                    : "offline";
      return { ok: false as const, issue };
    }
  });

export const testWalletFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const server = await import("./test-payment.server");
    if (!server.canDemo(getRequest())) return null;
    return server.wallet(context.supabase, context.userId);
  });

export const testDispatchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ invoice: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const server = await import("./test-payment.server");
    if (!server.canDemo(getRequest())) throw Error("off");
    return server.dispatch(context.supabase, context.userId, data.invoice);
  });

export const testDeliverFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        ticket: z.string().regex(/^[0-9a-f]{16}$/),
        code: z
          .string()
          .regex(/^\d{6}$/)
          .optional(),
        preview: z.boolean().default(false),
        location: z
          .object({
            latitude: z.number().min(-90).max(90),
            longitude: z.number().min(-180).max(180),
            accuracy: z.number().min(0).finite(),
            at: z.number().finite(),
          })
          .optional(),
      })
      .refine((d) => (d.preview ? d.code === undefined && !!d.location : !!d.code))
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const server = await import("./test-payment.server");
    if (!server.canDemo(getRequest())) throw Error("off");
    try {
      const receipt = await server.deliver(
        context.supabase,
        context.userId,
        data.ticket,
        data.code ?? "",
        data.location,
        data.preview,
      );
      return { ok: true as const, ...receipt };
    } catch (error) {
      const e = error as { issue?: string; value?: number; message?: string };
      const issue =
        e.issue &&
        ["expired", "assigned", "collect", "locked", "gps", "stale", "wrong"].includes(e.issue)
          ? e.issue
          : e.message === "access"
            ? "access"
            : ["Invalid transition", "No test deposit", "Invoice changed"].includes(e.message ?? "")
              ? "state"
              : "node";
      return { ok: false as const, issue, value: Number.isFinite(e.value) ? (e.value ?? 0) : 0 };
    }
  });

export const testReviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        decision: z
          .object({ key: z.string().regex(/^0x[0-9a-f]{64}$/), toVendor: z.boolean() })
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const server = await import("./test-payment.server");
    if (!server.canDemo(getRequest())) return null;
    return server.reviewCases(context.supabase, context.userId, context.claims.aal, data.decision);
  });

export const testJobsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        fix: z
          .object({
            latitude: z.number().min(-90).max(90),
            longitude: z.number().min(-180).max(180),
            accuracy: z.number().finite().min(0),
            at: z.number().finite(),
          })
          .nullable()
          .optional(),
        change: z
          .object({
            ticket: z.string().regex(/^[0-9a-f]{16}$/),
            action: z.enum(["accept", "reject", "pickup", "position"]),
            code: z
              .string()
              .regex(/^\d{6}$/)
              .optional(),
            latitude: z.number().min(-90).max(90).optional(),
            longitude: z.number().min(-180).max(180).optional(),
          })
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const server = await import("./test-payment.server");
    if (!server.canDemo(getRequest())) return [];
    return server.riderQueue(context.supabase, context.userId, data.change, data.fix);
  });

export const testTripsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        ticket: z
          .string()
          .regex(/^[0-9a-f]{16}$/)
          .optional(),
        action: z.enum(["cancel", "reassign", "rate", "proof", "approve"]).optional(),
        scan: z.string().max(100).optional(),
        quantityOK: z.boolean().optional(),
        conditionOK: z.boolean().optional(),
        rating: z.number().int().min(1).max(5).optional(),
        note: z.string().trim().max(300).optional(),
        photo: z
          .string()
          .max(350000)
          .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/)
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const server = await import("./test-payment.server");
    if (!server.canDemo(getRequest())) return [];
    return server.trips(context.supabase, context.userId, data);
  });

export const walletAccountFn = createServerFn({ method:"POST" })
  .middleware([requireSupabaseAuth])
  .handler(async({context})=>{
    const server=await import("./test-payment.server");
    if(!server.canDemo(getRequest()))return null;
    return server.myWallet(context.supabase,context.userId);
  });
