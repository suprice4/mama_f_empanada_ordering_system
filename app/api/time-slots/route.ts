import { NextRequest } from "next/server";
import { timeSlotService } from "@/services/time-slot.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import {
  timeSlotQuerySchema,
  createTimeSlotSchema,
  type CreateTimeSlotInput,
} from "@/validations/time-slot.validation";

// GET /api/time-slots?includePast=true&includeUnavailable=true&page=1&limit=20
//
// With no flags this is the public/customer list: future, available slots
// only. TODO(task 5): includePast and includeUnavailable must be gated to
// admins once auth exists — today any caller can pass them.
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const query = timeSlotQuerySchema.parse({
      page: searchParams.get("page") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
      includePast: searchParams.get("includePast") ?? undefined,
      includeUnavailable: searchParams.get("includeUnavailable") ?? undefined,
    });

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
