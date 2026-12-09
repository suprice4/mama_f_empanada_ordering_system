import { TrackOrder, type TrackedOrder } from "@/components/track/TrackOrder";
import { Container } from "@/components/ui/Container";
import { Section } from "@/components/ui/Section";
import { orderService } from "@/services/order.service";
import { orderNumberParamSchema } from "@/validations/order.validation";

export const metadata = {
  title: "Track your order | Mama F Empanada",
};

// The status changes when Mama F presses a Telegram button, so a cached
// copy of this page would show a customer a stale answer confidently.
export const dynamic = "force-dynamic";

/**
 * Tracking, with the lookup done on the server when the URL already names
 * an order.
 *
 * That is what makes the links from checkout and the GCash screen work:
 * they arrive at /track-order?orderNumber=MFE-000072 and the status is in
 * the HTML, with no spinner and no round trip after the page loads. Typing
 * a number into the form is handled in the browser instead, because that
 * is a second lookup and a navigation would be heavier than a fetch.
 *
 * Calling the service directly rather than our own API: same reasoning as
 * the menu page. The page and the Route Handler are peers.
 */
export default async function TrackOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ orderNumber?: string }>;
}) {
  const { orderNumber: raw } = await searchParams;

  let order: TrackedOrder | null = null;
  let error: string | null = null;

  if (raw) {
    // Parsed with the same schema the route uses, so a hand-edited URL is
    // refused here instead of becoming a database lookup.
    const parsed = orderNumberParamSchema.safeParse({ orderNumber: raw });

    if (!parsed.success) {
      error =
        "That does not look like an order number. It looks like MFE-000001 and is on your receipt.";
    } else {
      try {
        order = await orderService.getPublicOrderByOrderNumber(
          parsed.data.orderNumber,
        );
      } catch {
        error = `We have no order ${parsed.data.orderNumber}. Please check the number on your receipt.`;
      }
    }
  }

  return (
    <div className="bg-[#FFF8F1]">
      <Section>
        <Container>
          <h1 className="text-4xl font-extrabold leading-tight text-[#3D2418] md:text-5xl">
            Track your order
          </h1>
          <p className="mt-4 max-w-2xl text-lg leading-8 text-gray-700">
            Enter the order number from your receipt. It looks like MFE-000001.
          </p>

          <TrackOrder
            initialOrder={order}
            initialError={error}
            initialQuery={raw ?? ""}
          />
        </Container>
      </Section>
    </div>
  );
}
