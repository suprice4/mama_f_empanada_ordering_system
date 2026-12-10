"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  apiGet,
  apiPost,
  checkoutErrorMessage,
} from "@/lib/api-client";
import { cartTotal, toOrderItems } from "@/lib/cart";
import { useCartStore } from "@/lib/cart.store";
import { formatPeso, formatSlot } from "@/lib/format";
import { createOrderSchema } from "@/validations/order.validation";

/**
 * Checkout.
 *
 * The same `createOrderSchema` the service uses validates this form. That
 * is the point of putting Zod schemas in `validations/` rather than inside
 * the service: the browser and the server cannot drift, because there is
 * only one set of rules. The server still re-parses it — a client check is
 * a courtesy to the customer, never a security boundary, and anyone can
 * POST straight at the route.
 *
 * Safe to import here despite reaching into the generated Prisma enums:
 * that module is 1 KB of string constants and nothing else.
 */

type TimeSlot = {
  id: string;
  startTime: string;
  endTime: string;
  maxOrders: number;
};

type FieldErrors = Partial<
  Record<
    "customerName" | "customerPhone" | "deliveryAddress" | "timeSlotId" | "items",
    string
  >
>;

type Placed = {
  id: string;
  orderNumber: string;
  totalAmount: number;
  paymentMethod: "COD" | "GCASH";
};

export function CheckoutForm() {
  const lines = useCartStore((state) => state.lines);
  const hydrated = useCartStore((state) => state.hydrated);
  const clear = useCartStore((state) => state.clear);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [orderType, setOrderType] = useState<"PICKUP" | "DELIVERY">("PICKUP");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [timeSlotId, setTimeSlotId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"COD" | "GCASH">("COD");

  const [slots, setSlots] = useState<TimeSlot[] | null>(null);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [placed, setPlaced] = useState<Placed | null>(null);

  const total = useMemo(() => cartTotal(lines), [lines]);

  /**
   * Fetches the bookable slots.
   *
   * With no query flags this route returns future, available slots only —
   * the past and switched-off ones are the admin view and need a token. So
   * there is nothing to filter here; whatever comes back is offerable.
   *
   * Split from the state-setting below because an effect must not call
   * setState synchronously: React 19's lint rule catches it, and the
   * reason behind the rule is that a synchronous set during mount can
   * render twice before the browser paints.
   */
  function fetchSlots() {
    return apiGet<{ data: TimeSlot[] }>("/api/time-slots");
  }

  function applySlots(
    result: Awaited<ReturnType<typeof fetchSlots>>,
    { keepSelection = false } = {},
  ) {
    if (!result.ok) {
      setSlots([]);
      setSlotsError(
        "We could not load the available times. Please refresh the page.",
      );
      return;
    }

    const fresh = result.data.data;
    setSlotsError(null);
    setSlots(fresh);

    // After a "slot filled up" error the selection is deliberately dropped
    // unless it is still on offer, so the customer cannot resubmit the
    // same dead slot by pressing the button again.
    setTimeSlotId((current) =>
      keepSelection && fresh.some((slot) => slot.id === current) ? current : "",
    );
  }

  useEffect(() => {
    // StrictMode mounts effects twice in development, and a slow response
    // from the first mount could otherwise land after the second.
    let cancelled = false;

    void (async () => {
      const result = await fetchSlots();
      if (!cancelled) applySlots(result);
    })();

    return () => {
      cancelled = true;
    };
    // Once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const payload = {
      customerName,
      customerPhone,
      orderType,
      // Sent only for DELIVERY. An address typed, then switched to pickup,
      // must not be stored against a pickup order — the schema allows it
      // through, so dropping it is this form's job.
      ...(orderType === "DELIVERY" ? { deliveryAddress } : {}),
      timeSlotId,
      paymentMethod,
      items: toOrderItems(lines),
    };

    const parsed = createOrderSchema.safeParse(payload);
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof FieldErrors | undefined;
        // First issue per field wins: a list of five complaints about one
        // input is noise, and the first is the one to fix.
        if (field && !errors[field]) errors[field] = issue.message;
      }
      setFieldErrors(errors);
      setFormError("Please check the highlighted fields.");
      return;
    }

    setSubmitting(true);
    const result = await apiPost<Placed>("/api/orders", parsed.data);
    setSubmitting(false);

    if (!result.ok) {
      const mapped = checkoutErrorMessage(result);
      setFormError(mapped.message);
      setCanRetry(mapped.recoverable);
      if (mapped.refetchSlots) {
        // The slot that just failed is dropped by hand, and this is the
        // part I got wrong first time round.
        //
        // GET /api/time-slots returns future, available slots; it does NOT
        // exclude slots that are already at capacity, because capacity is
        // a count of live orders and not a field on the slot. So refetching
        // brought the full slot straight back, it stayed selected, and
        // pressing the button again failed in exactly the same way. The
        // refetch was real and the list was fresh — it just could not know
        // which slot had rejected us. Only this function knows that.
        const deadSlotId = timeSlotId;
        applySlots(await fetchSlots(), { keepSelection: true });
        setSlots((current) =>
          current ? current.filter((slot) => slot.id !== deadSlotId) : current,
        );
        setTimeSlotId((current) => (current === deadSlotId ? "" : current));
      }
      return;
    }

    // Order placed. Clear the cart only now — clearing it before the
    // response would lose the order if the request failed.
    setPlaced(result.data);
    clear();
  }

  if (placed) {
    return (
      <Card className="mt-10 max-w-xl">
        <h2 className="text-2xl font-bold text-[#3D2418]">Order placed</h2>
        <p className="mt-4 text-gray-700">
          Your order number is{" "}
          <strong className="font-mono text-[#3D2418]">{placed.orderNumber}</strong>.
          Keep it — it is how you track your order.
        </p>
        <p className="mt-2 text-gray-700">
          Total: <strong>{formatPeso(placed.totalAmount)}</strong>
        </p>

        {placed.paymentMethod === "GCASH" ? (
          <>
            <p className="mt-4 rounded-xl bg-orange-50 p-4 text-sm leading-6 text-[#3D2418]">
              Your order is not confirmed until the GCash payment is verified.
              Pay now and give us the reference number — it only takes a minute.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link href={`/orders/${placed.id}/payment`}>
                <Button>Pay with GCash</Button>
              </Link>
              <Link href={`/track-order?orderNumber=${placed.orderNumber}`}>
                <Button variant="secondary">Track this order</Button>
              </Link>
            </div>
            <p className="mt-4 text-xs leading-5 text-gray-500">
              Keep this page open or save the payment link — it is the only way
              back to the payment screen, because there are no accounts.
            </p>
          </>
        ) : (
          <>
            <p className="mt-4 text-gray-700">
              Pay with cash when you collect your order.
            </p>
            <div className="mt-8 flex gap-4">
              <Link href={`/track-order?orderNumber=${placed.orderNumber}`}>
                <Button>Track this order</Button>
              </Link>
              <Link href="/menu">
                <Button variant="secondary">Order again</Button>
              </Link>
            </div>
          </>
        )}
      </Card>
    );
  }

  // Before the saved cart is read back the server and the browser must
  // agree, and the server always sees an empty cart.
  if (!hydrated) {
    return <p className="mt-10 text-gray-600">Loading your cart…</p>;
  }

  if (lines.length === 0) {
    return (
      <div className="mt-10">
        <p className="text-lg text-gray-700">
          Your cart is empty, so there is nothing to check out.
        </p>
        <Link href="/menu" className="mt-6 inline-block">
          <Button>Browse the menu</Button>
        </Link>
      </div>
    );
  }

  const inputClass =
    "mt-2 w-full rounded-xl border border-orange-100 bg-white px-4 py-3 text-[#3D2418] outline-none focus:border-[#F47C20]";
  const labelClass = "block text-sm font-semibold text-[#3D2418]";
  const errorClass = "mt-1 text-sm text-red-600";

  return (
    <form onSubmit={handleSubmit} className="mt-10 grid gap-8 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <h2 className="text-lg font-bold text-[#3D2418]">Your details</h2>

          <div className="mt-4">
            <label className={labelClass} htmlFor="customerName">
              Name
            </label>
            <input
              id="customerName"
              className={inputClass}
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              autoComplete="name"
              aria-invalid={!!fieldErrors.customerName}
            />
            {fieldErrors.customerName && (
              <p className={errorClass}>{fieldErrors.customerName}</p>
            )}
          </div>

          <div className="mt-4">
            <label className={labelClass} htmlFor="customerPhone">
              Phone
            </label>
            <input
              id="customerPhone"
              className={inputClass}
              value={customerPhone}
              onChange={(event) => setCustomerPhone(event.target.value)}
              // A numeric keypad on a phone, but still a text input: a
              // number input would strip a leading 0 and mangle +63.
              inputMode="tel"
              autoComplete="tel"
              placeholder="09XX XXX XXXX"
              aria-invalid={!!fieldErrors.customerPhone}
            />
            {fieldErrors.customerPhone && (
              <p className={errorClass}>{fieldErrors.customerPhone}</p>
            )}
          </div>
        </Card>

        <Card>
          <h2 className="text-lg font-bold text-[#3D2418]">Pickup or delivery</h2>

          <div className="mt-4 flex gap-3">
            {(["PICKUP", "DELIVERY"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setOrderType(option)}
                aria-pressed={orderType === option}
                className={`rounded-xl px-5 py-3 font-semibold transition-colors ${
                  orderType === option
                    ? "bg-[#F47C20] text-white"
                    : "border border-[#F47C20] bg-white text-[#F47C20] hover:bg-orange-50"
                }`}
              >
                {option === "PICKUP" ? "Pickup" : "Delivery"}
              </button>
            ))}
          </div>

          {orderType === "DELIVERY" && (
            <div className="mt-4">
              <label className={labelClass} htmlFor="deliveryAddress">
                Delivery address
              </label>
              <textarea
                id="deliveryAddress"
                className={inputClass}
                rows={3}
                value={deliveryAddress}
                onChange={(event) => setDeliveryAddress(event.target.value)}
                autoComplete="street-address"
                aria-invalid={!!fieldErrors.deliveryAddress}
              />
              {fieldErrors.deliveryAddress && (
                <p className={errorClass}>{fieldErrors.deliveryAddress}</p>
              )}
            </div>
          )}
        </Card>

        <Card>
          <h2 className="text-lg font-bold text-[#3D2418]">
            {orderType === "PICKUP" ? "Pickup time" : "Delivery time"}
          </h2>

          {slots === null ? (
            <p className="mt-4 text-gray-600">Loading available times…</p>
          ) : slotsError ? (
            <p className="mt-4 text-red-600">{slotsError}</p>
          ) : slots.length === 0 ? (
            <p className="mt-4 text-gray-700">
              There are no available times right now. Please message us to order
              directly.
            </p>
          ) : (
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {slots.map((slot) => (
                <label
                  key={slot.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors ${
                    timeSlotId === slot.id
                      ? "border-[#F47C20] bg-orange-50"
                      : "border-orange-100 hover:bg-orange-50"
                  }`}
                >
                  <input
                    type="radio"
                    name="timeSlotId"
                    value={slot.id}
                    checked={timeSlotId === slot.id}
                    onChange={() => setTimeSlotId(slot.id)}
                    className="accent-[#F47C20]"
                  />
                  <span className="text-sm font-medium text-[#3D2418]">
                    {formatSlot(slot.startTime, slot.endTime)}
                  </span>
                </label>
              ))}
            </div>
          )}

          {fieldErrors.timeSlotId && (
            <p className={errorClass}>Please choose a time.</p>
          )}
        </Card>

        <Card>
          <h2 className="text-lg font-bold text-[#3D2418]">Payment</h2>

          <div className="mt-4 flex gap-3">
            {(["COD", "GCASH"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setPaymentMethod(option)}
                aria-pressed={paymentMethod === option}
                className={`rounded-xl px-5 py-3 font-semibold transition-colors ${
                  paymentMethod === option
                    ? "bg-[#F47C20] text-white"
                    : "border border-[#F47C20] bg-white text-[#F47C20] hover:bg-orange-50"
                }`}
              >
                {option === "COD" ? "Cash on hand" : "GCash"}
              </button>
            ))}
          </div>

          <p className="mt-3 text-sm text-gray-600">
            {paymentMethod === "COD"
              ? "Pay when you collect or receive your order."
              : "You will send your GCash reference number after placing the order. Mama F confirms the order once the payment is verified."}
          </p>
        </Card>
      </div>

      <div>
        <Card className="lg:sticky lg:top-24">
          <h2 className="text-lg font-bold text-[#3D2418]">Your order</h2>

          <ul className="mt-4 space-y-3">
            {lines.map((line) => (
              <li key={line.productId} className="flex justify-between gap-4 text-sm">
                <span className="text-gray-700">
                  {line.name} × {line.quantity}
                </span>
                <span className="font-semibold text-[#3D2418]">
                  {formatPeso(line.price * line.quantity)}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-4 border-t border-orange-100 pt-4">
            <div className="flex justify-between">
              <span className="text-sm text-gray-600">Estimated total</span>
              <span className="text-xl font-extrabold text-[#3D2418]">
                {formatPeso(total)}
              </span>
            </div>
            <p className="mt-2 text-xs leading-5 text-gray-500">
              Mama F confirms the final amount. Prices are checked again when
              the order is placed.
            </p>
          </div>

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
            // Disabled while in flight, so a double tap cannot book two
            // orders against the same slot.
            disabled={submitting || !canRetry}
            className="mt-6 w-full disabled:opacity-50"
          >
            {submitting ? "Placing your order…" : "Place order"}
          </Button>

          <Link
            href="/cart"
            className="mt-4 block text-center text-sm font-medium text-gray-500 underline hover:text-[#3D2418]"
          >
            Back to cart
          </Link>
        </Card>
      </div>
    </form>
  );
}
