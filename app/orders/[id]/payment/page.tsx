import { notFound } from "next/navigation";

import { GcashPayment, type PaymentState } from "@/components/checkout/GcashPayment";
import { Container } from "@/components/ui/Container";
import { Section } from "@/components/ui/Section";
import { getGcashDetails } from "@/lib/gcash";
import { paymentService } from "@/services/payment.service";

export const metadata = {
  title: "Pay with GCash | Mama F Empanada",
  // Keep this page out of search results. The URL is a capability — it
  // carries the order's UUID — so it must not end up in an index.
  robots: { index: false, follow: false },
};

// The payment state changes when Mama F presses a Telegram button, so this
// page must never be cached.
export const dynamic = "force-dynamic";

/**
 * The GCash screen, server-rendered from the service directly — the same
 * peer relationship as the menu page. The client component below takes it
 * from there, because submitting and re-checking are browser actions.
 *
 * Fetching here rather than in the client means the order summary is in
 * the HTML: someone arriving on a slow connection sees what they owe
 * before any JavaScript loads.
 */
export default async function PaymentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let state: PaymentState;
  try {
    state = (await paymentService.getPublicPaymentState(id)) as PaymentState;
  } catch {
    // A bad UUID or an unknown order both become a 404. Deliberately not
    // distinguished: telling a stranger "that order exists but something
    // else went wrong" is more than they need to know.
    notFound();
  }

  if (state.paymentMethod !== "GCASH") {
    // A COD order has nothing to pay here. Not an error page, because the
    // customer did nothing wrong — but not a payment form either.
    return (
      <div className="bg-[#FFF8F1]">
        <Section>
          <Container>
            <h1 className="text-4xl font-extrabold text-[#3D2418]">
              Nothing to pay online
            </h1>
            <p className="mt-4 max-w-xl text-lg leading-8 text-gray-700">
              Order {state.orderNumber} is cash on hand — pay when you collect
              or receive it.
            </p>
          </Container>
        </Section>
      </div>
    );
  }

  return (
    <div className="bg-[#FFF8F1]">
      <Section>
        <Container>
          <h1 className="text-4xl font-extrabold leading-tight text-[#3D2418] md:text-5xl">
            Pay with GCash
          </h1>
          <p className="mt-4 max-w-2xl text-lg leading-8 text-gray-700">
            Send the payment, then give us the reference number so Mama F can
            confirm your order.
          </p>

          <GcashPayment
            orderId={id}
            initialState={state}
            gcash={getGcashDetails()}
          />
        </Container>
      </Section>
    </div>
  );
}
