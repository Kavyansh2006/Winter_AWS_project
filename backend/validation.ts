import type { Trip } from "../rail.ts";
import type { ProviderFault } from "../providers/types.ts";
import { MAX_BODY_BYTES } from "./http.ts";

export class ValidationError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 422, code = "VALIDATION_ERROR") {
    super(message);
    this.name = "ValidationError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function parseJsonObject(rawBody: string): Record<string, unknown> {
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
    throw new ValidationError(
      `Request body exceeds ${MAX_BODY_BYTES} bytes.`,
      413,
      "PAYLOAD_TOO_LARGE",
    );
  }
  if (!rawBody.trim()) {
    throw new ValidationError("Request body is required.", 400, "INVALID_JSON");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new ValidationError("Request body must be valid JSON.", 400, "INVALID_JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ValidationError("Request body must be a JSON object.", 400, "INVALID_JSON");
  }
  return parsed as Record<string, unknown>;
}

export function parseTripPayload(obj: Record<string, unknown>): Trip {
  const { first, next, date, walk, delay, hold, mode, useDefaultTransfer } = obj;
  if (
    typeof first !== "string" ||
    typeof next !== "string" ||
    typeof date !== "string" ||
    typeof mode !== "string" ||
    typeof walk !== "number" ||
    typeof delay !== "number" ||
    typeof hold !== "number"
  ) {
    throw new ValidationError(
      "Journey requires string first, next, date, mode and numeric walk, delay, hold.",
      422,
    );
  }
  if (
    useDefaultTransfer !== undefined &&
    typeof useDefaultTransfer !== "boolean"
  ) {
    throw new ValidationError(
      "useDefaultTransfer must be a boolean when provided.",
      422,
    );
  }
  return {
    first,
    next,
    date,
    walk,
    delay,
    hold,
    mode,
    ...(useDefaultTransfer !== undefined ? { useDefaultTransfer } : {}),
  };
}

export function parseOptionalInt(
  raw: string | null,
  label: string,
  min: number,
  max: number,
): number | undefined {
  if (raw === null || raw === "") return undefined;
  if (!/^-?\d+$/.test(raw)) {
    throw new ValidationError(`${label} must be an integer.`, 422);
  }
  const n = Number(raw);
  if (n < min || n > max) {
    throw new ValidationError(
      `${label} must be between ${min} and ${max}.`,
      422,
    );
  }
  return n;
}

const VALID_FAULTS = new Set<ProviderFault>([
  "unavailable",
  "rate_limited",
  "malformed",
  "timeout",
]);

export function parseProviderFault(
  raw: string | null,
  allowSimulation: boolean,
): ProviderFault | undefined {
  if (!raw || !allowSimulation) return undefined;
  if (VALID_FAULTS.has(raw as ProviderFault)) {
    return raw as ProviderFault;
  }
  throw new ValidationError(`Unsupported fault simulation mode '${raw}'.`, 422);
}
