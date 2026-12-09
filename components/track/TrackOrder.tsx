"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { apiGet } from "@/lib/api-client";
import { formatPeso, formatSlot } from "@/lib/format";
import type { OrderStatus } from "@/lib/generated/prisma/enums";
import {
  CUSTOMER_STATUS,
  customerTimeline,
  isOffTimeline,
  timelinePosition,
} from "@/lib/order-status-display";
import { orderNumberParamSchema } from "@/validations/order.validation";

/**
 * Order tracking: the only way back into an order, since there are no
 * accounts. The order number on the receipt is the whole credential.
 *
 * The shape this renders is the allow-listed public one — no name, phone
 * or address — because order numbers are sequential and this endpoint has
 * to be assumed enumerable. Anyone can walk MFE-000001 upward, so there is
 * nothing here worth walking for.
 */

/**
 * The dates are `string | Date`, and that is not laziness.
 *
 * This component is fed from two directions. The page server-renders it by
 * calling the service, and React's serialization preserves a Date across
 * that boundary as a real Date. The browser's own lookup goes through
 * fetch, where JSON has no date type and the same field arrives as an ISO
 * string. Declaring only one of the two would make the type lie on half
 * the paths, so formatSlot takes both and so does this.
 */
export type TrackedOrder = {
  orderNumber: string;
  status: OrderStatus;
  orderType: "PICKUP" | "DELIVERY";
  paymentMethod: "COD" | "GCASH";
  paymentStatus: "PENDING" | "VERIFIED" | "REJECTED";
  totalAmount: number;
  estimatedReadyAt: string | Date | null;
  createdAt: string | Date;
  timeSlot: { startTime: string | Date; endTime: string | Date } | null;
  items: { name: string; quantity: number; price: number }[];
};

export function TrackOrder({
  initialOrder,
  initialError,
  initialQuery = "",
}: {
  initialOrder: TrackedOrder | null;
  initialError: string | null;
  initialQuery?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [order, setOrder] = useState(initialOrder);
  const [error, setError] = useState(initialError);
  const [loading, setLoading] = useState(false);

  async function lookup(raw: string) {
    setError(null);

    // The same schema the route parses with, which uppercases and checks
    // the MFE-000001 shape. Doing it here means "mfe-72" is corrected or
    // refused before a request goes out, instead of coming back a 400.
    const parsed = orderNumberParamSchema.safeParse({ orderNumber: raw });
    if (!parsed.success) {
      setOrder(null);
      setError(
        "That does not look like an order number. It looks like MFE-000001 and is on your receipt.",
      );
      return;
    }

    const orderNumber = parsed.data.orderNumber;
    setLoading(true);
    const result = await apiGet<TrackedOrder>(`/api/orders/track/${orderNumber}`);
    setLoading(false);

    if (!result.ok) {
      setOrder(null);
      setError(
        result.code === "NOT_FOUND"
          ? `We have no order ${orderNumber}. Please check the number on your receipt.`
          : result.message,
      );
      return;
    }

    setOrder(result.data);

    // Put the number in the URL so the page can be bookmarked and
    // reloaded. replace, not push, so the back button does not walk
    // through every lookup the customer tried.
    router.replace(`/track-order?orderNumber=${orderNumber}`, { scroll: false });
  }

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void lookup(query);
        }}
        className="mt-10 flex max-w-xl flex-wrap gap-3"
      >
        <input
          aria-label="Order number"
          className="min-w-0 flex-1 rounded-xl border border-orange-100 bg-white px-4 py-3 font-mono text-[#3D2418] outline-none focus:border-[#F47C20]"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="MFE-000001"
          autoComplete="off"
        />
        <Button type="submit" disabled={loading} className="disabled:opacity-50">
          {loading ? "Looking…" : "Track order"}
        </Button>
      </form>

      {error && (
        <p role="alert" className="mt-6 max-w-xl rounded-xl bg-red-50 p-4 text-sm leading-6 text-red-700">
          {error}
        </p>
      )}

      {order && <OrderDetail order={order} onRefresh={() => lookup(order.orderNumber)} refreshing={loading} />}
    </>
  );
}

function OrderDetail({
  order,
  onRefresh,
  refreshing,
}: {
  order: TrackedOrder;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const timeline = customerTimeline(order.orderType, order.paymentMethod);
  const position = timelinePosition(order.status, timeline);
  const cancelled = isOffTimeline(order.status);
  const copy = CUSTOMER_STATUS[order.status];

  return (
    <div className="mt-10 grid gap-8 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card className={cancelled ? "border-red-200 bg-red-50" : ""}>
          <p className="text-sm text-gray-600">Order {order.orderNumber}</p>
          <h2
            className={`mt-1 text-2xl font-bold ${
              cancelled ? "text-red-800" : "text-[#3D2418]"
            }`}
          >
            {copy.label}
          </h2>
          <p className={`mt-3 leading-7 ${cancelled ? "text-red-700" : "text-gray-700"}`}>
            {copy.detail}
          </p>

          {!cancelled && (
            <ol className="mt-8 space-y-4">
              {timeline.map((step, index) => {
                const done = position > index;
                const current = position === index;
                return (
                  <li key={step} className="flex items-start gap-3">
                    <span
                      aria-hidden
                      className={`mt-1 h-3 w-3 shrink-0 rounded-full ${
                        done
                          ? "bg-[#F47C20]"
                          : current
                            ? "bg-[#F47C20] ring-4 ring-orange-100"
                            : "bg-orange-100"
                      }`}
                    />
                    <span
                      className={`text-sm ${
                        current
                          ? "font-bold text-[#3D2418]"
                          : done
                            ? "text-gray-600"
                            : "text-gray-400"
                      }`}
                    >
                      {CUSTOMER_STATUS[step].label}
                      {current && <span className="sr-only"> — current step</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}

          <Button
            variant="secondary"
            onClick={onRefresh}
            disabled={refreshing}
            className="mt-8"
          >
            {refreshing ? "Checking…" : "Check again"}
          </Button>
        </Card>

        {order.paymentMethod === "GCASH" && order.paymentStatus === "REJECTED" && (
          <Card className="border-red-200 bg-red-50">
            <h3 className="font-bold text-red-800">Your payment needs attention</h3>
            <p className="mt-2 text-sm leading-6 text-red-700">
              Mama F could not confirm that GCash reference. Open the payment
              link from when you ordered to send it again — the reason is shown
              there.
            </p>
          </Card>
        )}
      </div>

      <div>
        <Card className="lg:sticky lg:top-24">
          <h3 className="text-lg font-bold text-[#3D2418]">Your order</h3>

          <ul className="mt-4 space-y-3">
            {order.items.map((item) => (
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
              {formatPeso(order.totalAmount)}
            </span>
          </div>

          <dl className="mt-6 space-y-3 text-sm">
            <div>
              <dt className="text-gray-600">
                {order.orderType === "PICKUP" ? "Pickup" : "Delivery"}
              </dt>
              <dd className="font-medium text-[#3D2418]">
                {order.timeSlot
                  ? formatSlot(order.timeSlot.startTime, order.timeSlot.endTime)
                  : "Time to be confirmed"}
              </dd>
            </div>
            <div>
              <dt className="text-gray-600">Payment</dt>
              <dd className="font-medium text-[#3D2418]">
                {order.paymentMethod === "COD" ? "Cash on hand" : "GCash"}
              </dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
