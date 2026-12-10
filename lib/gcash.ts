/**
 * The shop's GCash details, for the payment screen.
 *
 * There is no payment gateway. The customer sends money with their own
 * GCash app and types the reference number back to us, so all this needs
 * to do is show them where to send it.
 *
 * These are read on the server only — this function is called from
 * app/orders/[id]/payment/page.tsx, which is a Server Component, and the
 * values travel to the browser as props. So they do NOT carry the
 * NEXT_PUBLIC_ prefix, and that distinction is worth understanding.
 *
 * NEXT_PUBLIC_ does not mean "this value is allowed to be seen". It means
 * Next inlines the value into the JavaScript bundle at build time, for
 * code that runs in the browser. Anything behind it is published whether
 * or not it is ever rendered.
 *
 * These values do end up visible — a customer has to read the GCash
 * number — but they get there by being rendered, which is a different
 * route with two advantages: nothing unused is shipped, and the value is
 * read from the environment at request time rather than frozen into a
 * bundle at build time.
 *
 * They were NEXT_PUBLIC_ at first. Vercel's own warning about the prefix
 * is what prompted checking, and it was right.
 */
export type GcashDetails = {
  accountName: string | null;
  accountNumber: string | null;
  qrImageUrl: string | null;
  configured: boolean;
};

export function getGcashDetails(): GcashDetails {
  const accountName = process.env.GCASH_NAME?.trim() || null;
  const accountNumber = process.env.GCASH_NUMBER?.trim() || null;
  const qrImageUrl = process.env.GCASH_QR_URL?.trim() || null;

  return {
    accountName,
    accountNumber,
    qrImageUrl,
    // A number is the minimum: someone can pay to a number without a QR,
    // but a QR with no number to fall back on is a dead end if it will
    // not scan.
    configured: !!accountNumber,
  };
}
