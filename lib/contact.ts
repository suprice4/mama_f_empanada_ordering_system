/**
 * How to reach the shop.
 *
 * From env vars rather than hardcoded, for the same reason the GCash
 * details are: a phone number in the repository is a phone number in every
 * fork and every screenshot of the source, and this is my mother's real
 * number, not a company switchboard.
 *
 * NEXT_PUBLIC_ again publishes rather than configures — see lib/gcash.ts.
 * That is correct here: a shop's contact details are meant to be read.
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
  const phone = process.env.NEXT_PUBLIC_CONTACT_PHONE?.trim() || null;
  const facebookUrl = process.env.NEXT_PUBLIC_CONTACT_FACEBOOK?.trim() || null;
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null;
  const hours = process.env.NEXT_PUBLIC_CONTACT_HOURS?.trim() || null;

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
