"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { apiGet, apiPost } from "@/lib/api-client";
import { formatPeso, formatSlot } from "@/lib/format";
import type { GcashDetails } from "@/lib/gcash";
import { submitPaymentReferenceSchema } from "@/validations/order.validation";

/**
 * The customer's GCash screen: show where to pay, take the reference
 * number, and report where the payment stands.
 *
 * Mama F verifies or rejects from Telegram, so this page's job ends at
 * "submitted". After that it reflects state it does not control, which is
 * why Refresh exists and why a rejection has to show its reason — without
 * one the customer resubmits the same wrong number.
 */

export type PaymentState = {
  orderNumber: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  totalAmount: number;
  referenceNumber: string | null;
  rejectionReason: string | null;
  timeSlot: { startTime: string; endTime: string } | null;
  items: { name: string; quantity: number; price: number }[];
};

export function GcashPayment({
  orderId,
  initialState,
  gcash,
}: {
  orderId: string;
  initialState: PaymentState;
  gcash: GcashDetails;
}) {
  const [state, setState] = useState(initialState);
  const [referenceNumber, setReferenceNumber] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    const result = await apiGet<PaymentState>(`/api/orders/${orderId}/payment`);
    setRefreshing(false);
    if (result.ok) setState(result.data);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFieldError(null);
    setFormError(null);

    // The same schema the service parses with. Note it TRANSFORMS —
    // .trim().toUpperCase() — so what is sent is the parsed output, not
    // what was typed. This is the case CLAUDE.md's z.input rule is about.
    const parsed = submitPaymentReferenceSchema.safeParse({ referenceNumber });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Check the reference number.");
      return;
    }

    setSubmitting(true);
    const result = await apiPost(`/api/orders/${orderId}/payment/reference`, parsed.data);
    setSubmitting(false);

    if (!result.ok) {
      // The service's messages are already customer-readable here — "that
      // reference is already being used for another order" is precisely
      // what someone needs to hear — so they are shown as-is, unlike the
      // checkout failures which needed rewriting.
      setFormError(
        result.code === "NETWORK_ERROR" || result.code === "BAD_RESPONSE"
          ? result.message
          : result.message,
      );
      return;
    }

    // The POST returns the whole order. Refetching the allow-listed public
    // shape instead of reading that response keeps this component away
    // from fields it has no business holding.
    setReferenceNumber("");
    await refresh();
  }

  const awaiting = state.status === "AWAITING_PAYMENT_VERIFICATION";
  const verified = state.paymentStatus === "VERIFIED";
  const rejected = state.paymentStatus === "REJECTED";

  return (
    <div className="mt-10 grid gap-8 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {verified ? (
          <Card>
            <h2 className="text-xl font-bold text-[#3D2418]">Payment confirmed</h2>
            <p className="mt-3 text-gray-700">
              Mama F has verified your payment and your order is confirmed.
              Nothing more to do — we will have it ready for you.
            </p>
          </Card>
        ) : awaiting ? (
          <Card>
            <h2 className="text-xl font-bold text-[#3D2418]">
              Waiting for Mama F to confirm
            </h2>
            <p className="mt-3 text-gray-700">
              We received reference{" "}
              <strong className="font-mono">{state.referenceNumber}</strong> and
              Mama F has been notified. She checks it by hand, so this can take
              a little while.
            </p>
            <p className="mt-3 text-sm text-gray-600">
              You can close this page. Your order number is{" "}
              <strong className="font-mono">{state.orderNumber}</strong>.
            </p>
            <Button
              variant="secondary"
              onClick={refresh}
              disabled={refreshing}
              className="mt-6"
            >
              {refreshing ? "Checking…" : "Check again"}
            </Button>
          </Card>
        ) : (
          <>
            {rejected && (
              <Card className="border-red-200 bg-red-50">
                <h2 className="text-lg font-bold text-red-800">
                  That payment could not be confirmed
                </h2>
                <p className="mt-2 text-sm leading-6 text-red-700">
                  {state.rejectionReason ??
                    "Mama F could not match that reference to a payment. Please check it and send it again."}
                </p>
                <p className="mt-2 text-sm leading-6 text-red-700">
                  Your order is still here — submit the correct reference below.
                </p>
              </Card>
            )}

            <Card>
              <h2 className="text-lg font-bold text-[#3D2418]">1. Send the payment</h2>

              {!gcash.configured ? (
                <p className="mt-4 rounded-xl bg-orange-50 p-4 text-sm leading-6 text-[#3D2418]">
                  The shop&apos;s GCash details are not set up yet. Please message
                  us for the number, then enter your reference below.
                </p>
              ) : (
                <>
                  <p className="mt-4 text-gray-700">
                    Send <strong>{formatPeso(state.totalAmount)}</strong> to:
                  </p>
                  <dl className="mt-4 space-y-2 text-[#3D2418]">
                    <div className="flex gap-3">
                      <dt className="w-36 shrink-0 text-sm text-gray-600">Send to</dt>
                      <dd className="font-mono font-semibold">{gcash.accountNumber}</dd>
                    </div>
                    {gcash.accountName && (
                      <div className="flex gap-3">
                        {/* "GCash will show", not "Name". GCash masks the
                            recipient's name - FA***H GE******E C. - so the
                            value here is the masked form, copied exactly,
                            and a customer confirms it matches what their
                            own app shows them. Under a bare "Name" label
                            those asterisks read as corrupted text. */}
                        <dt className="w-36 shrink-0 text-sm text-gray-600">
                          GCash will show
                        </dt>
                        <dd className="font-semibold">{gcash.accountName}</dd>
                      </div>
                    )}
                  </dl>

                  {gcash.accountName && (
                    <p className="mt-3 text-sm leading-6 text-gray-600">
                      Check this matches before you send — it is how you know
                      the number was typed correctly.
                    </p>
                  )}

                  {gcash.qrImageUrl && (
                    <div className="mt-6">
                      {/* Opens the raw image in a new tab, because a QR has
                          to be scannable and the page cannot know how big
                          that needs to be. 224px was too small to scan on
                          a real phone - it only worked after zooming in. */}
                      <a
                        href={gcash.qrImageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block"
                      >
                        {/* A plain img, not next/image: the QR comes from an
                            env var, and next/image needs every remote host
                            declared in next.config.ts at build time. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={gcash.qrImageUrl}
                          alt="GCash QR code for Mama F Empanada"
                          // Bigger, and square-cropped to the shorter side
                          // so a screenshot with surrounding chrome still
                          // fills the box rather than shrinking to fit it.
                          className="h-72 w-72 rounded-xl border border-orange-100 bg-white object-contain p-3 sm:h-80 sm:w-80"
                        />
                      </a>
                      <p className="mt-2 text-xs text-gray-500">
                        Trouble scanning? Tap the code to open it full size.
                      </p>
                    </div>
                  )}
                </>
              )}
            </Card>

            <Card>
              <h2 className="text-lg font-bold text-[#3D2418]">
                2. Enter your reference number
              </h2>
              <p className="mt-2 text-sm leading-6 text-gray-600">
                GCash shows it on the receipt after you send. It is how Mama F
                finds your payment.
              </p>

              <form onSubmit={handleSubmit} className="mt-4">
                <label className="block text-sm font-semibold text-[#3D2418]" htmlFor="referenceNumber">
                  Reference number
                </label>
                <input
                  id="referenceNumber"
                  className="mt-2 w-full rounded-xl border border-orange-100 bg-white px-4 py-3 font-mono text-[#3D2418] outline-none focus:border-[#F47C20]"
                  value={referenceNumber}
                  onChange={(event) => setReferenceNumber(event.target.value)}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0123456789012"
                  aria-invalid={!!fieldError}
                />
                {fieldError && <p className="mt-1 text-sm text-red-600">{fieldError}</p>}

                {formError && (
                  <p
                    role="alert"
                    className="mt-4 rounded-xl bg-red-50 p-3 text-sm leading-6 text-red-700"
                  >
                    {formError}
                  </p>
                )}

                <Button
                  type="submit"
                  disabled={submitting}
                  className="mt-6 w-full disabled:opacity-50"
                >
                  {submitting ? "Submitting…" : "I have paid"}
                </Button>
              </form>

              <p className="mt-4 text-xs leading-5 text-gray-500">
                Sending a screenshot is not supported here yet — message it to us
                if Mama F asks for it.
              </p>
            </Card>
          </>
        )}
      </div>

      <div>
        <Card className="lg:sticky lg:top-24">
          <h2 className="text-lg font-bold text-[#3D2418]">
            Order {state.orderNumber}
          </h2>

          <ul className="mt-4 space-y-3">
            {state.items.map((item) => (
              <li key={item.name} className="flex justify-between gap-4 text-sm">
                <span className="text-gray-700">
                  {item.name} × {item.quantity}
                </span>
                <span className="font-semibold text-[#3D2418]">
                  {formatPeso(item.price * item.quantity)}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex justify-between border-t border-orange-100 pt-4">
            <span className="text-sm text-gray-600">Total</span>
            <span className="text-xl font-extrabold text-[#3D2418]">
              {formatPeso(state.totalAmount)}
            </span>
          </div>

          {state.timeSlot && (
            <p className="mt-4 text-sm text-gray-600">
              {formatSlot(state.timeSlot.startTime, state.timeSlot.endTime)}
            </p>
          )}

          <Link
            href={`/track-order?orderNumber=${state.orderNumber}`}
            className="mt-6 block text-center text-sm font-medium text-gray-500 underline hover:text-[#3D2418]"
          >
            Track this order
          </Link>
        </Card>
      </div>
    </div>
  );
}
