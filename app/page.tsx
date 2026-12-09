import Link from "next/link";

import { Button } from "@/components/ui/Button";
import { Container } from "@/components/ui/Container";

export default function HomePage() {
  return (
    <div className="bg-[#FFF8F1]">
      <section className="min-h-[calc(100vh-80px)] bg-[#FFF8F1]">
        <Container className="flex min-h-[calc(100vh-80px)] items-center">
        <div className="max-w-2xl">
          <p className="mb-3 font-semibold uppercase tracking-widest text-[#F47C20]">
            Fresh • Homemade • Daily
          </p>

          <h1 className="text-5xl font-extrabold leading-tight text-[#3D2418] md:text-6xl">
            Delicious Homemade Empanadas
            <span className="block text-[#F47C20]">
              Made with Love.
            </span>
          </h1>

          <p className="mt-6 text-lg leading-8 text-gray-700">
            Freshly baked empanadas for pickup or delivery.
            Perfect for merienda, parties, and family gatherings.
          </p>

          {/* Both of these were bare <Button>s - they looked like calls to
              action and did nothing at all, which is worse than not having
              them. A button that navigates is a link. */}
          <div className="mt-10 flex flex-wrap gap-4">
            <Link href="/menu">
              <Button>Order Now</Button>
            </Link>

            <Link href="/track-order">
              <Button variant="secondary">Track an Order</Button>
            </Link>
          </div>
        </div>
        </Container>
      </section>
    </div>
  );
}