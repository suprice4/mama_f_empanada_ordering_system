import Link from "next/link";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Container } from "@/components/ui/Container";
import { Section } from "@/components/ui/Section";
import { getContactDetails, telHref } from "@/lib/contact";

export const metadata = {
  title: "Contact | Mama F Empanada",
  description: "How to reach Mama F Empanada.",
};

/**
 * Contact.
 *
 * A Server Component with no client JavaScript at all — it renders env
 * values and links, and nothing on it reacts to anything. Worth noticing
 * as the contrast to the cart and checkout: a page is only a client
 * component when it needs to be.
 *
 * It exists because other pages depend on it. The GCash screen tells
 * customers to "message us" when the payment details are not configured,
 * and the tracking page says to message us with an order number — both
 * were pointing at a 404 until now.
 */
export default function ContactPage() {
  const contact = getContactDetails();

  return (
    <div className="bg-[#FFF8F1]">
      <Section>
        <Container>
          <h1 className="text-4xl font-extrabold leading-tight text-[#3D2418] md:text-5xl">
            Contact us
          </h1>
          <p className="mt-4 max-w-2xl text-lg leading-8 text-gray-700">
            Message us about an order, a large batch, or anything the website
            cannot answer. Have your order number ready if it is about an
            existing order.
          </p>

          <div className="mt-10 grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="text-lg font-bold text-[#3D2418]">Reach us</h2>

              {!contact.anyConfigured ? (
                // Said out loud rather than rendering an empty card. A
                // contact page with nothing on it looks broken, and a
                // customer cannot tell a missing setting from a dead shop.
                <p className="mt-4 rounded-xl bg-orange-50 p-4 text-sm leading-6 text-[#3D2418]">
                  Our contact details are not set up on the website yet. Please
                  reach us the way you usually do, and we will get this fixed.
                </p>
              ) : (
                <dl className="mt-4 space-y-4">
                  {contact.phone && (
                    <div>
                      <dt className="text-sm text-gray-600">Phone</dt>
                      <dd className="mt-1">
                        <a
                          href={telHref(contact.phone)}
                          className="font-mono text-lg font-semibold text-[#F47C20] hover:underline"
                        >
                          {contact.phone}
                        </a>
                      </dd>
                    </div>
                  )}

                  {contact.facebookUrl && (
                    <div>
                      <dt className="text-sm text-gray-600">Facebook</dt>
                      <dd className="mt-1">
                        <a
                          href={contact.facebookUrl}
                          // noreferrer as well as noopener: an outbound
                          // link should not tell Facebook which page of
                          // ours a customer came from.
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[#F47C20] hover:underline"
                        >
                          Message us on Facebook
                        </a>
                      </dd>
                    </div>
                  )}

                  {contact.email && (
                    <div>
                      <dt className="text-sm text-gray-600">Email</dt>
                      <dd className="mt-1">
                        <a
                          href={`mailto:${contact.email}`}
                          className="font-semibold text-[#F47C20] hover:underline"
                        >
                          {contact.email}
                        </a>
                      </dd>
                    </div>
                  )}

                  {contact.hours && (
                    <div>
                      <dt className="text-sm text-gray-600">Hours</dt>
                      <dd className="mt-1 font-medium text-[#3D2418]">
                        {contact.hours}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </Card>

            <Card>
              <h2 className="text-lg font-bold text-[#3D2418]">
                Before you message
              </h2>
              <p className="mt-4 text-sm leading-6 text-gray-700">
                Most questions are answered faster on the website:
              </p>
              <ul className="mt-4 space-y-3 text-sm leading-6 text-gray-700">
                <li>
                  <strong className="text-[#3D2418]">
                    Where is my order?
                  </strong>{" "}
                  Track it with your order number.
                </li>
                <li>
                  <strong className="text-[#3D2418]">
                    What is available today?
                  </strong>{" "}
                  The menu only shows what we are actually making.
                </li>
                <li>
                  <strong className="text-[#3D2418]">
                    My GCash payment was rejected.
                  </strong>{" "}
                  Open the payment link from when you ordered — the reason is
                  shown there, and you can send a corrected reference.
                </li>
              </ul>

              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/track-order">
                  <Button>Track an order</Button>
                </Link>
                <Link href="/menu">
                  <Button variant="secondary">See the menu</Button>
                </Link>
              </div>
            </Card>
          </div>
        </Container>
      </Section>
    </div>
  );
}
