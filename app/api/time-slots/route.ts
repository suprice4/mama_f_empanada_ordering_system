import { NextRequest } from "next/server";
import { timeSlotService } from "@/services/time-slot.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";
import {
  timeSlotQuerySchema,
  createTimeSlotSchema,
  type CreateTimeSlotInput,
} from "@/validations/time-slot.validation";

// GET /api/time-slots?includePast=true&includeUnavailable=true&page=1&limit=20
//
// With no flags this is the public/customer list: future, available slots
// only. Passing includePast or includeUnavailable requires admin — see
// the check in the handler.
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const query = timeSlotQuerySchema.parse({
      page: searchParams.get("page") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
      includePast: searchParams.get("includePast") ?? undefined,
      includeUnavailable: searchParams.get("includeUnavailable") ?? undefined,
    });

    // Same rule as the product list: past and switched-off slots are the
    // admin view. Without this check the "public list" was public in name
    // only, since anyone could pass ?includePast=true.
    if (query.includePast || query.includeUnavailable) {
      await requireAdmin(request);
    }

    const timeSlots = await timeSlotService.getAllTimeSlots({
      page: query.page,
      limit: query.limit,
      includePast: query.includePast,
      includeUnavailable: query.includeUnavailable,
    });

    return successResponse(timeSlots);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST /api/time-slots
export async function POST(request: NextRequest) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const body = await request.json();

    // Route-level validation for early 400 feedback, same convention as
    // POST /api/products. We deliberately discard the parsed result: it is
    // the POST-transform output (startTime/endTime as Date), while
    // createTimeSlot expects CreateTimeSlotInput (z.input, ISO strings).
    // The service performs its own authoritative parse.
    createTimeSlotSchema.parse(body);

    const timeSlot = await timeSlotService.createTimeSlot(body as CreateTimeSlotInput);
    return successResponse(timeSlot, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
