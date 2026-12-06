import { NextRequest } from "next/server";
import { timeSlotService } from "@/services/time-slot.service";
import { successResponse } from "@/lib/api-response";
import { handleApiError } from "@/lib/errors";
import { requireAdmin } from "@/lib/auth";
import {
  timeSlotIdParamSchema,
  updateTimeSlotSchema,
  type UpdateTimeSlotInput,
} from "@/validations/time-slot.validation";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/time-slots/[id]
//
// Returns the slot whatever its state. Unlike Product/Category there is no
// isArchived to 404 on: a past or unavailable slot is still a real record.
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY. Even the read: this returns past and unavailable slots,
  // which the public list deliberately hides.
    await requireAdmin(request);

    const { id } = timeSlotIdParamSchema.parse(await params);
    const timeSlot = await timeSlotService.getTimeSlotById(id);
    return successResponse(timeSlot);
  } catch (error) {
    return handleApiError(error);
  }
}

// PATCH /api/time-slots/[id]
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY. Even the read: this returns past and unavailable slots,
  // which the public list deliberately hides.
    await requireAdmin(request);

    const { id } = timeSlotIdParamSchema.parse(await params);
    const body = await request.json();

    // Validate here for an early 400, but hand the service the raw
    // pre-transform body: UpdateTimeSlotInput is z.input (ISO strings),
    // and the service re-parses authoritatively.
    updateTimeSlotSchema.parse(body);

    const timeSlot = await timeSlotService.updateTimeSlot(
      id,
      body as UpdateTimeSlotInput,
    );
    return successResponse(timeSlot);
  } catch (error) {
    return handleApiError(error);
  }
}

// DELETE /api/time-slots/[id]
//
// A real hard delete, unlike Product/Category's archive. Only permitted
// when no order references the slot — otherwise 409, pointing the caller
// at the availability switch.
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    // ADMIN ONLY. Even the read: this returns past and unavailable slots,
  // which the public list deliberately hides.
    await requireAdmin(request);

    const { id } = timeSlotIdParamSchema.parse(await params);
    const timeSlot = await timeSlotService.deleteTimeSlot(id);
    return successResponse(timeSlot);
  } catch (error) {
    return handleApiError(error);
  }
}
