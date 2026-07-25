import { Button } from "@/components/ui/Button";
import { Container } from "@/components/ui/Container";

export default function HomePage() {
  return (
    <main className="bg-[#FFF8F1]">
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

          <div className="mt-10 flex gap-4">
                <Button>
                    Order Now
                </Button>

                <Button variant="secondary">
                    View Menu
                </Button>
            </div>
        </div>
        </Container>
      </section>
    </main>
  );
}