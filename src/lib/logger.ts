import { formatVnLogStamp } from "./format";

export type LogLevel = "info" | "warn" | "error";

/** Giờ log = giờ Việt Nam (Asia/Ho_Chi_Minh), khớp mọi hiển thị của bot. */
function stamp(): string {
  return formatVnLogStamp(new Date());
}

export function log(scope: string, msg: string): void {
  console.log(`[${stamp()}] [${scope}] ${msg}`);
}

export function warn(scope: string, msg: string): void {
  console.warn(`[${stamp()}] [${scope}] WARN ${msg}`);
}

export function error(scope: string, msg: string, err?: unknown): void {
  const detail = err instanceof Error ? `: ${err.message}` : err ? `: ${String(err)}` : "";
  console.error(`[${stamp()}] [${scope}] ERROR ${msg}${detail}`);
}
