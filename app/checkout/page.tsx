import { CheckoutForm } from "@/components/checkout/CheckoutForm";
import { Container } from "@/components/ui/Container";
import { Section } from "@/components/ui/Section";

export const metadata = {
  title: "Checkout | Mama F Empanada",
};

/**
 * A Server Component shell around a client form.
 *
 * There is no server data to fetch: the cart is in localStorage and the
 * time slots are loaded by the form, because the list has to be refetched
 * when a slot fills up mid-checkout and a Server Component cannot refetch
 * itself without a full navigation.
 *
 * It stays a Server Component anyway, so the heading and the metadata are
 * in the HTML rather than waiting on JavaScript. Only the form ships to
 * the browser.
 */
export default function CheckoutPage() {
  return (
    <div className="bg-[#FFF8F1]">
      <Section>
        <Container>
          <h1 className="text-4xl font-extrabold leading-tight text-[#3D2418] md:text-5xl">
            Checkout
          </h1>
          <p className="mt-4 max-w-2xl text-lg leading-8 text-gray-700">
            No account needed. Tell us where to send it and when you want it.
          </p>

          <CheckoutForm />
        </Container>
      </Section>
    </div>
  );
}
