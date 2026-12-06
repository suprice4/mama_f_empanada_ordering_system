import { NextResponse } from "next/server";

export interface ApiSuccess<T> {
  success: true;
  data: T;
}

export interface ApiErrorBody {
  success: false;
  error: {
    message: string;
    code: string;
  };
}

/**
 * Standard success envelope: { success: true, data }
 */
export function successResponse<T>(data: T, status = 200) {
  return NextResponse.json<ApiSuccess<T>>({ success: true, data }, { status });
}

/**
 * Standard error envelope: { success: false, error: { message, code } }
 * Prefer calling this via handleApiError() in lib/errors.ts rather than
 * constructing error responses by hand in route handlers.
 */
export function errorResponse(
  message: string,
  code: string,
  status: number,
  headers?: Record<string, string>,
) {
  return NextResponse.json<ApiErrorBody>(
    { success: false, error: { message, code } },
    { status, headers },
  );
}