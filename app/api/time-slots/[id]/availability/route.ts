import { NextRequest } from "next/server";
import { timeSlotService } from "@/services/time-slot.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";
import {
  timeSlotIdParamSchema,
  setTimeSlotAvailabilitySchema,
} from "@/validations/time-slot.validation";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// PATCH /api/time-slots/[id]/availability
//
// The intended way to retire a slot. Deliberately narrower than
// PATCH /api/time-slots/[id]: this route accepts ONLY isAvailable, so it
// cannot move a window that customers have already booked. The service
// re-parses the body, so a non-route caller gets the same guarantee.
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY.
    await requireAdmin(request);

    const { id } = timeSlotIdParamSchema.parse(await params);
    const body = await request.json();

    setTimeSlotAvailabilitySchema.parse(body);

    const timeSlot = await timeSlotService.setAvailability(id, body);
    return successResponse(timeSlot);
  } catch (error) {
    return handleApiError(error);
  }
}
