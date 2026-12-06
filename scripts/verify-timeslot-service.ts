import "dotenv/config";
import { timeSlotService } from "@/services/time-slot.service";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";

/** Runs fn and reports either its result or the AppError it threw. */
async function expect(label: string, fn: () => Promise<unknown>) {
  try {
    const result = await fn();
    console.log(`  OK    ${label}`);
    return result;
  } catch (error) {
    if (error instanceof AppError) {
      console.log(`  THREW ${label} -> ${error.code} ${error.status}: ${error.message}`);
    } else if (error && typeof error === "object" && "issues" in error) {
      const issues = (error as { issues: { path: unknown[]; message: string }[] }).issues;
      console.log(`  THREW ${label} -> ZOD: ${issues.map((i) => `${i.path.join(".") || "value"}: ${i.message}`).join("; ")}`);
    } else {
      console.log(`  THREW ${label} -> UNEXPECTED:`, error);
    }
    return undefined;
  }
}

async function main() {
  console.log("=== verify-timeslot-service ===\n");

  // Unique windows far in the future so reruns don't collide with real data.
  const stamp = Date.now();
  const startA = new Date(stamp + 7 * 24 * 3600_000).toISOString();
  const endA = new Date(stamp + 7 * 24 * 3600_000 + 3600_000).toISOString();
  const endAEarlier = new Date(stamp + 7 * 24 * 3600_000 - 3600_000).toISOString();
  const startB = new Date(stamp + 8 * 24 * 3600_000).toISOString();
  const endB = new Date(stamp + 8 * 24 * 3600_000 + 3600_000).toISOString();

  console.log("--- create ---");
  const created = (await expect("valid slot", () =>
    timeSlotService.createTimeSlot({ startTime: startA, endTime: endA, maxOrders: 5 }),
  )) as { id: string; maxOrders: number; isAvailable: boolean } | undefined;

  if (!created) throw new Error("base slot was not created; cannot continue");
  console.log(`        id=${created.id} maxOrders=${created.maxOrders} isAvailable=${created.isAvailable}`);

  await expect("duplicate window (expect CONFLICT 409)", () =>
    timeSlotService.createTimeSlot({ startTime: startA, endTime: endA, maxOrders: 9 }),
  );
  await expect("endTime before startTime (expect ZOD)", () =>
    timeSlotService.createTimeSlot({ startTime: startA, endTime: endAEarlier, maxOrders: 5 }),
  );
  await expect("maxOrders 0 (expect ZOD)", () =>
    timeSlotService.createTimeSlot({ startTime: startB, endTime: endB, maxOrders: 0 }),
  );
  await expect("datetime without offset (expect ZOD)", () =>
    timeSlotService.createTimeSlot({ startTime: "2026-12-20T14:00:00", endTime: "2026-12-20T15:00:00", maxOrders: 5 }),
  );

  console.log("\n--- read ---");
  await expect("getTimeSlotById on real id", () => timeSlotService.getTimeSlotById(created.id));
  await expect("getTimeSlotById on unknown id (expect NOT_FOUND 404)", () =>
    timeSlotService.getTimeSlotById("00000000-0000-0000-0000-000000000000"),
  );

  const publicList = await timeSlotService.getAllTimeSlots({});
  const adminList = await timeSlotService.getAllTimeSlots({ includePast: true, includeUnavailable: true });
  console.log(`        public (future+available): total=${publicList.pagination.total}`);
  console.log(`        admin  (all):              total=${adminList.pagination.total}`);
  console.log(`        new slot visible publicly: ${publicList.data.some((s) => s.id === created.id)}`);

  console.log("\n--- partial update (the case the schema cannot catch) ---");
  await expect("PATCH endTime alone, before stored startTime (expect VALIDATION_ERROR 400)", () =>
    timeSlotService.updateTimeSlot(created.id, { endTime: endAEarlier }),
  );
  await expect("PATCH maxOrders alone (window unchanged, must NOT self-conflict)", () =>
    timeSlotService.updateTimeSlot(created.id, { maxOrders: 12 }),
  );
  await expect("PATCH empty body (expect ZOD)", () => timeSlotService.updateTimeSlot(created.id, {}));

  console.log("\n--- update into another slot's window ---");
  const other = (await expect("create second slot", () =>
    timeSlotService.createTimeSlot({ startTime: startB, endTime: endB, maxOrders: 3 }),
  )) as { id: string } | undefined;

  if (other) {
    await expect("move slot A onto slot B's window (expect CONFLICT 409)", () =>
      timeSlotService.updateTimeSlot(created.id, { startTime: startB, endTime: endB }),
    );
  }

  console.log("\n--- availability switch ---");
  await expect("set isAvailable false", () => timeSlotService.setAvailability(created.id, { isAvailable: false }));
  const afterOff = await timeSlotService.getAllTimeSlots({});
  console.log(`        hidden from public list after turning off: ${!afterOff.data.some((s) => s.id === created.id)}`);
  await expect("set isAvailable false again (idempotent)", () =>
    timeSlotService.setAvailability(created.id, { isAvailable: false }),
  );
  await expect("set isAvailable 'nope' (expect ZOD)", () =>
    timeSlotService.setAvailability(created.id, { isAvailable: "nope" }),
  );

  console.log("\n--- delete ---");
  const booked = await prisma.timeSlot.findFirst({ where: { orders: { some: {} } } });
  if (booked) {
    await expect(`delete slot that has orders (expect CONFLICT 409)`, () =>
      timeSlotService.deleteTimeSlot(booked.id),
    );
  } else {
    console.log("  SKIP  no slot with orders in the DB to test against");
  }
  await expect("delete unknown id (expect NOT_FOUND 404)", () =>
    timeSlotService.deleteTimeSlot("00000000-0000-0000-0000-000000000000"),
  );

  console.log("\n--- cleanup ---");
  await expect("delete slot A (no orders)", () => timeSlotService.deleteTimeSlot(created.id));
  if (other) await expect("delete slot B (no orders)", () => timeSlotService.deleteTimeSlot(other.id));

  console.log("\n=== done ===");
}

main()
  .catch((error) => {
    console.error("verify-timeslot-service failed:", error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
