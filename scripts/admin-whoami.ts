import "dotenv/config";

/**
 * Explains why a token is being accepted or refused.
 *
 * Usage:
 *   npx tsx scripts/admin-whoami.ts "PASTE_TOKEN"
 *
 * Decoding is local (no network): a Supabase access token is a JWT, so its
 * payload is readable without the secret. This is for DIAGNOSIS ONLY —
 * lib/auth.ts verifies tokens against Supabase rather than trusting a
 * local decode, because anyone can forge an unverified JWT payload.
 */

function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Not a JWT (expected three dot-separated parts)");
  const json = Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  return JSON.parse(json);
}

function main() {
  const token = process.argv[2]?.trim();
  if (!token) {
    console.error('Usage: npx tsx scripts/admin-whoami.ts "PASTE_TOKEN"');
    process.exit(1);
  }

  const payload = decodeJwtPayload(token);
  const tokenEmail = String(payload.email ?? "").trim().toLowerCase();
  const exp = typeof payload.exp === "number" ? new Date(payload.exp * 1000) : null;

  const allowlist = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  console.log("--- token ---");
  console.log("email in token :", tokenEmail || "(none)");
  console.log("role           :", payload.role ?? "(none)");
  console.log("expires        :", exp ? exp.toISOString() : "(unknown)");
  if (exp) {
    const secs = Math.round((exp.getTime() - Date.now()) / 1000);
    console.log("expired        :", secs <= 0 ? `YES, ${-secs}s ago -> re-run admin-login.ts` : `no, ${secs}s left`);
  }

  console.log("\n--- allowlist (ADMIN_EMAILS) ---");
  if (allowlist.length === 0) {
    console.log("(empty) -> every admin route returns 500 AUTH_NOT_CONFIGURED");
  } else {
    allowlist.forEach((e, i) => console.log(`  [${i}] ${e}`));
  }

  console.log("\n--- verdict ---");
  if (!tokenEmail) {
    console.log("403: the account has no email address.");
  } else if (allowlist.includes(tokenEmail)) {
    console.log("200: this email IS on the allowlist. If routes still fail, the token is expired.");
  } else {
    console.log(`403: "${tokenEmail}" is NOT on the allowlist.`);
    console.log("\nFix EITHER side so the two match exactly:");
    console.log(`  a) put this email in .env  ->  ADMIN_EMAILS=${tokenEmail}`);
    console.log("  b) or log in as the account whose email is already listed above");
    console.log("\nThen restart the dev server (.env is read at startup).");
    const near = allowlist.find((e) => e.split("@")[0] === tokenEmail.split("@")[0]);
    if (near) console.log(`\nNote: same mailbox name, different domain -> ${near} vs ${tokenEmail}`);
  }
}

main();
