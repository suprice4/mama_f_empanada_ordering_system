/**
 * The shop's GCash details, for the payment screen.
 *
 * There is no payment gateway. The customer sends money with their own
 * GCash app and types the reference number back to us, so all this needs
 * to do is show them where to send it.
 *
 * NEXT_PUBLIC_ because these are read in the browser. That prefix is the
 * part worth understanding: it means Next inlines the value into the
 * JavaScript bundle at build time, so anything behind it is **published**,
 * not configured. That is fine here — an account name, a mobile number
 * and a QR image are exactly what a shop prints on a poster. It would be
 * catastrophic for a secret, and the prefix is the only thing standing
 * between the two.
 */
export type GcashDetails = {
  accountName: string | null;
  accountNumber: string | null;
  qrImageUrl: string | null;
  configured: boolean;
};

export function getGcashDetails(): GcashDetails {
  const accountName = process.env.NEXT_PUBLIC_GCASH_NAME?.trim() || null;
  const accountNumber = process.env.NEXT_PUBLIC_GCASH_NUMBER?.trim() || null;
  const qrImageUrl = process.env.NEXT_PUBLIC_GCASH_QR_URL?.trim() || null;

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
