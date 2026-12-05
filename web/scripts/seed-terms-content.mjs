/**
 * Seed nội dung ĐIỀU KHOẢN vào Setting terms_content (+ terms_title)
 * — nguồn duy nhất mà trang /dieu-khoan (pub, có khung chung),
 * trang điều khoản trong app và cổng xác nhận điều khoản cùng đọc.
 * Admin sửa lại sau này tại /admin/bao-cao (mục Nội dung điều khoản).
 *
 * Chạy trên VPS: cd /opt/smmv2 && set -a && . ./.env && set +a \
 *   && node scripts/seed-terms-content.mjs
 * Idempotent: chạy lại chỉ ghi đè cùng một nội dung.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const here = dirname(fileURLToPath(import.meta.url));
const content = readFileSync(join(here, "terms-content.html"), "utf8").trim();
const title = "Điều khoản sử dụng";
const md5 = (s) => createHash("md5").update(s, "utf8").digest("hex");

const prisma = new PrismaClient();
try {
  const before = await prisma.setting.findUnique({ where: { key: "terms_content" } });
  console.log(`BEFORE terms_content: len=${before?.value.length ?? 0} md5=${before ? md5(before.value) : "-"}`);
  const beforeTitle = await prisma.setting.findUnique({ where: { key: "terms_title" } });
  console.log(`BEFORE terms_title: ${JSON.stringify(beforeTitle?.value ?? null)}`);

  if (!content) throw new Error("terms-content.html rỗng — dừng seed.");

  await prisma.setting.upsert({
    where: { key: "terms_content" },
    create: { key: "terms_content", value: content },
    update: { value: content },
  });
  await prisma.setting.upsert({
    where: { key: "terms_title" },
    create: { key: "terms_title", value: title },
    update: { value: title },
  });

  const after = await prisma.setting.findUnique({ where: { key: "terms_content" } });
  const afterTitle = await prisma.setting.findUnique({ where: { key: "terms_title" } });
  console.log(`AFTER  terms_content: len=${after.value.length} md5=${md5(after.value)}`);
  console.log(`AFTER  terms_title: ${JSON.stringify(afterTitle.value)}`);
  console.log(`EXPECT content md5=${md5(content)} len=${content.length}`);
  console.log(after.value === content ? "VERIFY OK: DB khớp 100% file nguồn" : "VERIFY FAIL: DB khác file nguồn");
  if (after.value !== content) process.exitCode = 2;
} finally {
  await prisma.$disconnect();
}
