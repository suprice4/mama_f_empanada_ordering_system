/**
 * Covers steps 19-21 of manual-tests/time-slot-api.md over real HTTP.
 *
 * verify-timeslot-service.ts already proves the delete rules at the service
 * layer. This one adds what that cannot: the route, the auth guard, and the
 * real status codes. DELETE is the one verb the docs never got exercised on
 * end to end.
 *
 * The unauthenticated cases need nothing. The rest need an admin token:
 *
 *   npx tsx scripts/admin-login.ts you@example.com "your-password"
 *   set ADMIN_TOKEN=paste-it-here
 *   npx tsx scripts/verify-timeslot-delete-http.ts
 *
 * It creates the slots it deletes, through Prisma, so it never destroys
 * anything that was already in the database.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";

const BASE = process.env.VERIFY_BASE_URL ?? "http://localhost:3000";
const TOKEN = process.env.ADMIN_TOKEN ?? process.argv[2] ?? "";
const UNKNOWN_ID = "00000000-0000-0000-0000-000000000000";

let passed = 0;
let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${label}${detail ? ` -> ${detail}` : ""}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label}${detail ? ` -> ${detail}` : ""}`);
  }
}

async function del(id: string, token = TOKEN) {
  const res = await fetch(`${BASE}/api/time-slots/${id}`, {
    method: "DELETE",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = await res.json().catch(() => ({}));
  return {
    status: res.status,
    message: body?.error?.message ?? "",
    code: body?.error?.code ?? "",
    data: body?.data,
  };
}

/** A slot far enough out that it cannot collide with real data. */
async function makeSlot(dayOffset: number) {
  const start = new Date(Date.now() + dayOffset * 86_400_000);
  start.setUTCMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 3_600_000);
  return prisma.timeSlot.create({
    data: { startTime: start, endTime: end, maxOrders: 3 },
  });
}

async function main() {
  const created: string[] = [];

  try {
    console.log("\n=== the guard (no token needed to test) ===");
    const spare = await makeSlot(400);
    created.push(spare.id);

    const noToken = await del(spare.id, "");
    check("DELETE with no token is 401", noToken.status === 401, `${noToken.status} ${noToken.code}`);

    const badToken = await del(spare.id, "not-a-real-jwt");
    check(
      "DELETE with a junk token is 401, not 500",
      badToken.status === 401,
      `${badToken.status} ${badToken.code}`,
    );

    const stillThere = await prisma.timeSlot.findUnique({ where: { id: spare.id } });
    check("the refused DELETE changed nothing", stillThere !== null);

    if (!TOKEN) {
      console.log("\n  SKIP  the authenticated cases: set ADMIN_TOKEN to run them");
      console.log("        npx tsx scripts/admin-login.ts you@example.com \"your-password\"");
    } else {
      console.log("\n=== step 20: unknown id ===");
      const unknown = await del(UNKNOWN_ID);
      check("DELETE unknown uuid is 404", unknown.status === 404, `${unknown.status} ${unknown.message}`);

      const malformed = await del("not-a-uuid");
      check(
        "DELETE malformed uuid is 400",
        malformed.status === 400,
        `${malformed.status} ${malformed.message}`,
      );

      console.log("\n=== step 19: a slot with orders ===");
      const booked = await prisma.timeSlot.findFirst({
        where: { orders: { some: {} } },
        include: { _count: { select: { orders: true } } },
      });
      if (!booked) {
        console.log("  SKIP  no slot in the database has orders");
      } else {
        const refused = await del(booked.id);
        check(
          `DELETE a slot with ${booked._count.orders} order(s) is 409`,
          refused.status === 409,
          `${refused.status} ${refused.message}`,
        );
        check(
          "the message points at isAvailable instead",
          refused.message.includes("isAvailable"),
          refused.message,
        );
        const survived = await prisma.timeSlot.findUnique({ where: { id: booked.id } });
        check("the booked slot survived", survived !== null);
      }

      console.log("\n=== step 21: a free slot really is hard-deleted ===");
      const free = await makeSlot(401);
      created.push(free.id);

      const gone = await del(free.id);
      check("DELETE a free slot is 200", gone.status === 200, String(gone.status));
      check("the deleted row is echoed back", gone.data?.id === free.id, String(gone.data?.id));

      const row = await prisma.timeSlot.findUnique({ where: { id: free.id } });
      check("the row is genuinely gone, not archived", row === null);

      const again = await del(free.id);
      check(
        "repeating the DELETE is 404",
        again.status === 404,
        `${again.status} ${again.message}`,
      );
    }
  } finally {
    // Clean up whatever is left, whichever branch ran. deleteMany, not
    // delete, so an already-deleted id is not an error.
    const removed = await prisma.timeSlot.deleteMany({ where: { id: { in: created } } });
    console.log(`\n  cleaned up ${removed.count} slot(s) this script created`);
  }

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
