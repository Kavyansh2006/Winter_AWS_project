export type LogLevel = "info" | "warn" | "error";

export type LogEntry = {
  level: LogLevel;
  event: string;
  timestamp: string;
  [key: string]: unknown;
};

export type Logger = {
  info: (event: string, fields?: Record<string, unknown>) => void;
  warn: (event: string, fields?: Record<string, unknown>) => void;
  error: (event: string, fields?: Record<string, unknown>) => void;
};

const SENSITIVE_KEY_RE =
  /authorization|token|secret|password|passwd|email|api[-_]?key|cookie|credential/i;
const EMAIL_IN_TEXT_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function redactValue(value: unknown, key = "", depth = 0): unknown {
  if (key && SENSITIVE_KEY_RE.test(key)) {
    return "[REDACTED]";
  }
  if (depth > 4) {
    return "[TRUNCATED]";
  }
  if (typeof value === "string") {
    return value.replace(EMAIL_IN_TEXT_RE, "[EMAIL_REDACTED]");
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactValue(item, "", depth + 1));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactValue(v, k, depth + 1);
    }
    return out;
  }
  return value;
}

export function createLogger(
  sink?: (entry: LogEntry) => void,
): Logger {
  function emit(
    level: LogLevel,
    event: string,
    fields: Record<string, unknown> = {},
  ) {
    const cleanFields = redactValue(fields) as Record<string, unknown>;
    const entry: LogEntry = {
      level,
      event,
      timestamp: new Date().toISOString(),
      ...cleanFields,
    };
    if (sink) {
      sink(entry);
      return;
    }
    const line = JSON.stringify(entry);
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  }

  return {
    info: (event, fields) => emit("info", event, fields),
    warn: (event, fields) => emit("warn", event, fields),
    error: (event, fields) => emit("error", event, fields),
  };
}
