/**
 * How to reach the shop.
 *
 * From env vars rather than hardcoded, for the same reason the GCash
 * details are: a phone number in the repository is a phone number in every
 * fork and every screenshot of the source, and this is my mother's real
 * number, not a company switchboard.
 *
 * Read on the server only: app/contact/page.tsx is a Server Component, so
 * these need no NEXT_PUBLIC_ prefix and are not inlined into the browser
 * bundle. They still reach the customer — by being rendered. See the
 * longer note in lib/gcash.ts for why those are not the same thing.
 */
export type ContactDetails = {
  phone: string | null;
  facebookUrl: string | null;
  email: string | null;
  /** Free text, e.g. "Mon-Sat, 8am-6pm". */
  hours: string | null;
  anyConfigured: boolean;
};

export function getContactDetails(): ContactDetails {
  const phone = process.env.CONTACT_PHONE?.trim() || null;
  const facebookUrl = process.env.CONTACT_FACEBOOK?.trim() || null;
  const email = process.env.CONTACT_EMAIL?.trim() || null;
  const hours = process.env.CONTACT_HOURS?.trim() || null;

  return {
    phone,
    facebookUrl,
    email,
    hours,
    anyConfigured: !!(phone || facebookUrl || email),
  };
}

/**
 * A phone number as a tel: link.
 *
 * Strips spaces, dashes and brackets, which people write for readability
 * and which make a tel: URI unreliable on some dialers. Keeps a leading +.
 */
export function telHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, "");
  return `tel:${cleaned}`;
}
