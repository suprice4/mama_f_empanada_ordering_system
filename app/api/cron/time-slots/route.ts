import { NextRequest } from "next/server";
import { timeSlotService } from "@/services/time-slot.service";
import { notificationService } from "@/services/notification.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError, UnauthorizedError, AuthConfigError } from "@/lib/errors";

/**
 * The rollover job: keeps a rolling two weeks of time slots open.
 *
 * Vercel Cron calls this on a schedule (see vercel.json). It is the only
 * thing standing between the shop and silently going dead — the seed
 * script opened slots once, and when the last one passed, checkout would
 * just say "there are no available times" forever.
 *
 * Why its own auth rather than requireAdmin: cron has no Supabase
 * session, and never will. Vercel sends `Authorization: Bearer
 * $CRON_SECRET`, so the secret IS the identity here. requireAdmin would
 * reject every call.
 *
 * POST, not GET: it creates rows. Vercel Cron sends GET, so GET is
 * exported too and delegates — a cron platform's verb is not a design
 * decision I get to make, but I can keep POST as the honest one.
 */
async function runRollover(request: NextRequest) {
  try {
    assertCronSecret(request);

    const result = await timeSlotService.ensureRollingWindow();

    // Logged as well as returned: cron's response body is only visible in
    // the Vercel dashboard's function logs, and this is the line I want to
    // find when I ask "did it run, and did it do anything".
    console.log("[cron/time-slots]", JSON.stringify(result));

    // Awaited rather than deferred with after(): nothing is waiting on
    // this response, and if the notification fails I want it in the same
    // invocation's log as the run that produced it.
    //
    // A failed notification must NOT fail the job. The slots are already
    // created, and a 500 here would make Vercel show a broken cron for a
    // run that actually worked.
    const notified = await notificationService.notifyRollover(result);
    if (!notified.ok) {
      console.error("[cron/time-slots] notification failed:", notified.error);
    }

    return successResponse({ ...result, notified: notified.ok });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = runRollover;
export const GET = runRollover;

/**
 * Fails closed. With no CRON_SECRET set, nobody can call this — an open
 * endpoint that writes rows is worse than a cron job that does not run,
 * because the broken cron shows up in the logs and the open endpoint does
 * not.
 */
function assertCronSecret(request: NextRequest) {
  const secret = process.env.CRON_SECRET;

  if (!secret) {
    throw new AuthConfigError(
      "CRON_SECRET is not set, so no request can be authorized as the cron job",
    );
  }

  const header = request.headers.get("authorization");

  if (header !== `Bearer ${secret}`) {
    throw new UnauthorizedError("Invalid cron secret");
  }
}
