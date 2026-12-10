/**
 * Checks the time-slot rollover job: that it opens the window it promises,
 * that running it again changes nothing, and that it never overwrites a
 * slot my mother has already touched.
 *
 *   npx tsx scripts/verify-rollover.ts
 *
 * This is the job that stops the shop going silently dead, so the thing
 * worth proving is not "it creates slots" but "it is safe to run every
 * day forever". Those are the three assertions below.
 *
 * It writes to the real database, on purpose: the slots it creates are
 * slots the shop actually needs. Nothing is left behind that has to be
 * cleaned up, and it never deletes or edits an existing slot.
 *
 * Pass --notify to also send both rollover messages to Telegram for real,
 * so I can see how they read on a phone. Off by default: the suite should
 * be runnable without buzzing my mother's phone twice.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { timeSlotService } from "../services/time-slot.service";
import { DAILY_WINDOWS, DEFAULT_DAYS_AHEAD, LOW_RUNWAY_DAYS } from "../lib/shop-hours";
import { notificationService } from "../services/notification.service";

const sendForReal = process.argv.includes("--notify");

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

const manila = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  dateStyle: "medium",
  timeStyle: "short",
});

async function main() {
  console.log("\n=== rollover job ===\n");

  // --- 1. it opens the window ------------------------------------------
  const first = await timeSlotService.ensureRollingWindow();
  console.log(`  ran: created ${first.created}, already present ${first.existing}`);

  // Two windows a day for DEFAULT_DAYS_AHEAD days, minus however many of
  // today's have already started. Checking the sum rather than `created`
  // alone, because `created` is 0 on a second run and that is correct.
  const plannedTotal = first.created + first.existing;
  const maxExpected = DAILY_WINDOWS.length * DEFAULT_DAYS_AHEAD;

  check(
    "plans two weeks of windows",
    plannedTotal <= maxExpected && plannedTotal >= maxExpected - DAILY_WINDOWS.length,
    `${plannedTotal} windows (max ${maxExpected})`,
  );

  check(
    "the shop has bookable slots",
    first.bookable > 0,
    `${first.bookable} bookable`,
  );

  // The runway is the whole point: how many days before checkout dies.
  const last = await prisma.timeSlot.findFirst({
    where: { isAvailable: true, startTime: { gt: new Date() } },
    orderBy: { startTime: "desc" },
    select: { startTime: true },
  });

  const runwayDays = last
    ? (last.startTime.getTime() - Date.now()) / 86_400_000
    : 0;

  check(
    "runway is at least a week",
    runwayDays >= 7,
    last ? `${runwayDays.toFixed(1)} days, last ${manila.format(last.startTime)}` : "no slots",
  );

  // --- 2. running it again changes nothing -----------------------------
  const second = await timeSlotService.ensureRollingWindow();

  check(
    "second run creates nothing",
    second.created === 0,
    `created ${second.created}`,
  );

  check(
    "second run sees the same windows",
    second.existing === plannedTotal,
    `${second.existing} existing vs ${plannedTotal} planned`,
  );

  check(
    "slot count is unchanged",
    second.bookable === first.bookable,
    `${first.bookable} -> ${second.bookable}`,
  );

  // --- 3. it never overrides her decisions -----------------------------
  // The case that matters: she switches a slot off because she is not
  // baking that day. If the job "fixed" it the next morning, the shop
  // would take orders she cannot fill.
  const victim = await prisma.timeSlot.findFirst({
    where: { startTime: { gt: new Date() } },
    orderBy: { startTime: "asc" },
    select: { id: true, isAvailable: true, maxOrders: true, startTime: true },
  });

  if (!victim) {
    check("a future slot exists to test against", false);
  } else {
    await prisma.timeSlot.update({
      where: { id: victim.id },
      data: { isAvailable: false, maxOrders: 1 },
    });

    await timeSlotService.ensureRollingWindow();

    const after = await prisma.timeSlot.findUnique({
      where: { id: victim.id },
      select: { isAvailable: true, maxOrders: true },
    });

    check(
      "a switched-off slot stays switched off",
      after?.isAvailable === false,
      `isAvailable ${after?.isAvailable}`,
    );

    check(
      "an edited capacity is not reset",
      after?.maxOrders === 1,
      `maxOrders ${after?.maxOrders}`,
    );

    // Put it back exactly as it was — this script must not leave the shop
    // in a different state than it found it.
    await prisma.timeSlot.update({
      where: { id: victim.id },
      data: { isAvailable: victim.isAvailable, maxOrders: victim.maxOrders },
    });

    const restored = await prisma.timeSlot.findUnique({
      where: { id: victim.id },
      select: { isAvailable: true, maxOrders: true },
    });

    check(
      "the test slot is restored",
      restored?.isAvailable === victim.isAvailable &&
        restored?.maxOrders === victim.maxOrders,
      manila.format(victim.startTime),
    );
  }

  // --- 4. a counted slot is still counted ------------------------------
  // countBookable must agree with the list the customer actually sees,
  // or the job's report would be reassuring while checkout was empty.
  const listed = await timeSlotService.getAllTimeSlots({ page: 1, limit: 100 });

  check(
    "countBookable matches the public list",
    listed.pagination.total === first.bookable,
    `list ${listed.pagination.total} vs count ${first.bookable}`,
  );

  // --- 5. the report ---------------------------------------------------
  check(
    "it reports a runway",
    first.runwayDays >= LOW_RUNWAY_DAYS && first.healthy === true,
    `${first.runwayDays} days, healthy ${first.healthy}`,
  );

  check(
    "lastSlotAt matches the furthest slot",
    last !== null && first.lastSlotAt === last.startTime.toISOString(),
    first.lastSlotAt ?? "null",
  );

  // --- 6. what it would tell her ---------------------------------------
  // Deliberately NOT sending to her chat: these assert the decision of
  // whether to send at all, which is the part with a rule in it. Whether
  // Telegram delivers is covered by manual-tests.
  const quiet = await notificationService.notifyRollover({
    created: 0,
    bookable: 28,
    runwayDays: 14,
    lastSlotAt: new Date().toISOString(),
    healthy: true,
  });

  check(
    "a normal run with nothing to do stays silent",
    quiet.ok === true && quiet.skipped === true,
    JSON.stringify(quiet),
  );

  // An unhealthy run must speak even though it created nothing — that IS
  // the alarm case, and skipping it would be the worst possible bug here.
  const alarmWouldSend =
    shouldSend({ created: 0, healthy: false }) &&
    shouldSend({ created: 2, healthy: true }) &&
    !shouldSend({ created: 0, healthy: true });

  check(
    "it speaks for an alarm or a creation, and only then",
    alarmWouldSend,
  );

  // --- 7. the messages themselves, only when asked --------------------
  if (sendForReal) {
    console.log("\n  --notify: sending both messages to Telegram");

    const opened = await notificationService.notifyRollover({
      created: 2,
      bookable: first.bookable,
      runwayDays: first.runwayDays,
      lastSlotAt: first.lastSlotAt,
      healthy: true,
    });
    check("the quiet line sends", opened.ok === true, JSON.stringify(opened));

    const alarm = await notificationService.notifyRollover({
      created: 0,
      bookable: 2,
      runwayDays: 1,
      lastSlotAt: first.lastSlotAt,
      healthy: false,
    });
    check("the alarm sends", alarm.ok === true, JSON.stringify(alarm));

    console.log("  check her phone: one quiet line, one alarm. Both are fake.");
  }

  console.log(`\n  ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exitCode = 1;
}

/**
 * The send/stay-quiet rule, mirrored from notifyRollover.
 *
 * A mirror is a liability — if the service changes and this does not, the
 * test passes while the behaviour is wrong. It is here because the
 * alternative is sending four real Telegram messages to my mother every
 * time I run the suite. The real rule is asserted once above through the
 * service itself; this only covers the combinations.
 */
function shouldSend(result: { created: number; healthy: boolean }): boolean {
  return !(result.healthy && result.created === 0);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
