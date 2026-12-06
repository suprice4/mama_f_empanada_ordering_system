import { createClient } from "@supabase/supabase-js";
import {
  UnauthorizedError,
  ForbiddenError,
  AuthConfigError,
} from "@/lib/errors";

/**
 * Admin authentication for the API routes.
 *
 * There are no customer accounts in this system — the only account is the
 * shop owner's. So "authenticated" and "admin" are nearly the same thing,
 * but NOT identical: a valid Supabase session is not enough, the session's
 * email must also appear in ADMIN_EMAILS. Two independent barriers, so
 * that a signup toggle flipped in the dashboard, or a customer-account
 * feature added later, cannot silently mint admins.
 *
 * SCOPE: this validates a Bearer token only. Cookie-based sessions are not
 * read yet, because there is no admin UI to produce one — see
 * readAccessToken below for where that slots in.
 */

function getAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Builds a Supabase client for token validation.
 *
 * The anon/publishable key is correct here: it carries no authority of its
 * own, and the token being checked is what grants access. The service_role
 * key must NEVER be used for this — it bypasses row-level security
 * entirely, so a leak would be catastrophic rather than merely annoying.
 */
function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new AuthConfigError(
      "Supabase is not configured: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required",
    );
  }

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Pulls the access token off the request.
 *
 * Today: the Authorization header only. When the admin dashboard arrives,
 * this is the single place to also read the Supabase session cookie (via
 * @supabase/ssr) — every caller below goes through here, so nothing else
 * needs to change.
 */
function readAccessToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;

  const [scheme, token] = header.split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== "bearer" || !token) return null;

  return token.trim() || null;
}

export type AdminIdentity = {
  userId: string;
  email: string;
};

/**
 * Throws unless the request carries a valid token for an allowlisted
 * admin. Returns who it is, for logging or audit use.
 *
 * Call it as the FIRST statement of a protected handler, inside the
 * existing try/catch — handleApiError already maps these to 401/403/500.
 */
export async function requireAdmin(request: Request): Promise<AdminIdentity> {
  const adminEmails = getAdminEmails();

  // Fail closed: with no allowlist configured there is no way to identify
  // an admin, so nobody is one. Returning "everyone" here would be the
  // worst possible default.
  if (adminEmails.length === 0) {
    throw new AuthConfigError(
      "Supabase is not configured: ADMIN_EMAILS is empty, so no request can be authorized as admin",
    );
  }

  const token = readAccessToken(request);
  if (!token) {
    throw new UnauthorizedError(
      "Missing bearer token. Send 'Authorization: Bearer <access_token>'.",
    );
  }

  const supabase = getSupabase();
  const { data, error } = await supabase.auth.getUser(token);

  // getUser() verifies the token against Supabase rather than merely
  // decoding it, so an expired or forged JWT is rejected here.
  if (error || !data.user) {
    throw new UnauthorizedError("Invalid or expired access token");
  }

  const email = data.user.email?.trim().toLowerCase();
  if (!email) {
    throw new ForbiddenError("This account has no email address");
  }

  if (!adminEmails.includes(email)) {
    // Deliberately does not echo the email back, and does not say whether
    // the account exists — an authenticated non-admin learns only that
    // they are not an admin.
    throw new ForbiddenError("Admin access required");
  }

  return { userId: data.user.id, email };
}

/**
 * True when the caller is an allowlisted admin, false otherwise — never
 * throws for an auth failure.
 *
 * For routes that are public but expose MORE to an admin: the public
 * time-slot list hides past and unavailable slots, but an admin passing
 * ?includePast=true should see them. A plain requireAdmin would turn the
 * public case into a 401.
 *
 * Configuration errors still propagate: a misconfigured server must not
 * quietly downgrade every admin to an anonymous caller.
 */
export async function isAdminRequest(request: Request): Promise<boolean> {
  try {
    await requireAdmin(request);
    return true;
  } catch (error) {
    if (error instanceof AuthConfigError) throw error;
    return false;
  }
}
