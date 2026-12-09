import { AddToCartButton } from "@/components/cart/AddToCartButton";
import { Card } from "@/components/ui/Card";
import { Container } from "@/components/ui/Container";
import { Section } from "@/components/ui/Section";
import { productService } from "@/services/product.service";

export const metadata = {
  title: "Menu | Mama F Empanada",
  description: "Freshly baked empanadas by the box, for pickup or delivery.",
};

// The menu changes whenever my mother toggles isAvailable or archives a
// product, so this page must not be captured at build time. Next would
// otherwise prerender it once and serve a stale menu forever.
export const dynamic = "force-dynamic";

const peso = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 0,
});

export default async function MenuPage() {
  // Called directly, not through fetch("/api/products"). This component and
  // the Route Handler are peers: both run on the server and both go
  // Service -> Repository -> Prisma. Going out over HTTP to our own app
  // would serialize, open a socket back to ourselves, and parse again, for
  // nothing. The API routes still exist for the browser and the Telegram bot.
  const sections = await productService.getMenu();

  return (
    <div className="bg-[#FFF8F1]">
      <Section>
        <Container>
          <header className="max-w-2xl">
            <p className="mb-3 font-semibold uppercase tracking-widest text-[#F47C20]">
              Made to order
            </p>
            <h1 className="text-4xl font-extrabold leading-tight text-[#3D2418] md:text-5xl">
              Our Menu
            </h1>
            <p className="mt-4 text-lg leading-8 text-gray-700">
              Sold by the box. Choose a size, pick a time slot at checkout, and
              we bake it fresh for pickup or delivery.
            </p>
          </header>

          {sections.length === 0 ? (
            <p className="mt-16 text-lg text-gray-600">
              Nothing is available right now. Please check back soon.
            </p>
          ) : (
            sections.map((section) => (
              <div key={section.category.slug} className="mt-16">
                <h2 className="text-2xl font-bold text-[#3D2418]">
                  {section.category.name}
                </h2>

                <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {section.products.map((product) => (
                    <li key={product.id}>
                      <Card className="flex h-full flex-col">
                        <h3 className="text-lg font-bold text-[#3D2418]">
                          {product.name}
                        </h3>

                        {product.description && (
                          <p className="mt-2 text-sm leading-6 text-gray-600">
                            {product.description}
                          </p>
                        )}

                        <div className="mt-auto flex items-center justify-between pt-6">
                          <span className="text-xl font-extrabold text-[#F47C20]">
                            {peso.format(product.price)}
                          </span>

                          {/* The one client component on this page. The
                              page itself stays a Server Component. */}
                          <AddToCartButton
                            product={{
                              productId: product.id,
                              slug: product.slug,
                              name: product.name,
                              price: product.price,
                            }}
                          />
                        </div>
                      </Card>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </Container>
      </Section>
    </div>
  );
}
