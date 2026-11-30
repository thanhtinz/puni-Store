import { PrismaClient } from "@prisma/client";
import { getConfig } from "./env";

// PrismaClient dùng DATABASE_URL RIÊNG của Puni Store.
// Thiếu DATABASE_URL -> prisma = null, các module phải tự báo rõ thay vì crash khó hiểu.
const cfg = getConfig();

export const prisma: PrismaClient | null = cfg.databaseUrl
  ? new PrismaClient({ log: cfg.nodeEnv === "development" ? ["warn", "error"] : ["error"] })
  : null;

export function requirePrisma(): PrismaClient {
  if (!prisma) {
    throw new Error("DATABASE_URL chưa được cấu hình — Puni Store cần database riêng trong .env");
  }
  return prisma;
}

/** Kiểu client DB cho các hàm nhận db qua tham số (test truyền DB giả). */
export type DbClient = PrismaClient;

export async function disconnectPrisma(): Promise<void> {
  if (prisma) await prisma.$disconnect();
}
