import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

/**
 * Prints an admin access token for testing the protected routes with curl.
 *
 * Usage:
 *   npx tsx scripts/admin-login.ts her-email@example.com "her-password"
 *
 * Or set ADMIN_TEST_EMAIL / ADMIN_TEST_PASSWORD in .env and run it with no
 * arguments.
 *
 * NOTE: a password passed as an argument lands in your shell history. For
 * a throwaway dev account that is usually fine; for her real password,
 * prefer the .env route. Nothing here is written to disk.
 */

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set in .env");
  }

  const email = process.argv[2] ?? process.env.ADMIN_TEST_EMAIL;
  const password = process.argv[3] ?? process.env.ADMIN_TEST_PASSWORD;

  if (!email || !password) {
    throw new Error(
      'Usage: npx tsx scripts/admin-login.ts <email> "<password>"\n' +
        "  (or set ADMIN_TEST_EMAIL and ADMIN_TEST_PASSWORD in .env)",
    );
  }

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    console.error("Login failed:", error.message);
    if (error.message.toLowerCase().includes("invalid login")) {
      console.error(
        "\nCommon causes:\n" +
          "  - wrong password\n" +
          "  - the user was created without 'Auto Confirm User' ticked, so the\n" +
          "    email is unconfirmed and login is refused\n" +
          "  - the email differs from the one in the dashboard",
      );
    }
    process.exit(1);
  }

  const token = data.session?.access_token;
  if (!token) {
    console.error("Logged in but no access token was returned.");
    process.exit(1);
  }

  const allowlist = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const onAllowlist = allowlist.includes((data.user?.email ?? "").toLowerCase());

  const expiresAt = data.session?.expires_at
    ? new Date(data.session.expires_at * 1000).toISOString()
    : "unknown";

  console.log("Logged in as :", data.user?.email);
  console.log("On ADMIN_EMAILS allowlist :", onAllowlist);
  if (!onAllowlist) {
    console.log("  -> this token will authenticate (200) but be REFUSED as admin (403).");
    console.log("  -> add this email to ADMIN_EMAILS in .env to fix.");
  }
  console.log("Token expires :", expiresAt);
  console.log("\n--- access token ---");
  console.log(token);
  console.log("\n--- example (Git Bash) ---");
  console.log(`TOKEN='${token}'`);
  console.log('curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/orders');
  console.log("\n--- example (cmd.exe) ---");
  console.log(`curl -H "Authorization: Bearer ${token}" http://localhost:3000/api/orders`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
