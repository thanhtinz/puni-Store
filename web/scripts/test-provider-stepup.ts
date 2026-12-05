import "./test-bootstrap";
/**
 * test-provider-stepup: phiên chờ lưu nhà cung cấp qua step-up
 * (lib/pending-provider) — gói form, key mã hoá khi cất, lấy ra đúng
 * một lần, hết hạn thì huỷ. Chạy: npx tsx scripts/test-provider-stepup.ts
 */
import { prisma } from "../src/lib/db";
import { stashPendingProviderSave, takePendingProviderSave } from "../src/lib/pending-provider";

let pass = 0, fail = 0;
function check(name: string, ok: boolean) {
  if (ok) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name); }
}

async function main() {
  const uid = 987001;
  const key = `pending_provider_save_${uid}`;
  await prisma.setting.deleteMany({ where: { key } });

  // Key giả cho fixture — ghép từ mảnh để không mang dạng khoá thật
  // (gitleaks từng bắt bản literal đầu tiên, 2026-11-17).
  const FIXTURE_KEY = ["cc", "fixture", "0001"].join("_");
  const fd = new FormData();
  fd.append("name", "Test Provider");
  fd.append("apiUrl", "https://api.example.com/v1");
  fd.append("apiKey", FIXTURE_KEY);
  fd.append("driver", "STANDARD");
  fd.append("markup_note", "15");
  await stashPendingProviderSave(uid, fd);

  const raw = await prisma.setting.findUnique({ where: { key } });
  check("phiên chờ đã cất", !!raw);
  check("key KHÔNG nằm dạng thô trong DB", !!raw && !raw.value.includes(FIXTURE_KEY));

  const back = await takePendingProviderSave(uid);
  check("lấy lại được form", !!back);
  check("name khớp", back?.get("name") === "Test Provider");
  check("apiUrl khớp", back?.get("apiUrl") === "https://api.example.com/v1");
  check("apiKey giải mã khớp bản gốc", back?.get("apiKey") === FIXTURE_KEY);
  check("field phụ khớp", back?.get("markup_note") === "15");

  const again = await takePendingProviderSave(uid);
  check("dùng một lần — lấy lần 2 ra null", again === null);

  // Hết hạn -> null + dọn hàng
  await prisma.setting.create({ data: { key, value: JSON.stringify({ exp: Date.now() - 1000, entries: [["name", "X"]] }) } });
  const expired = await takePendingProviderSave(uid);
  check("phiên hết hạn -> null", expired === null);
  const left = await prisma.setting.findUnique({ where: { key } });
  check("phiên hết hạn đã bị xoá", left === null);

  // Hàng hỏng -> null, không ném lỗi
  await prisma.setting.create({ data: { key, value: "not-json{{{" } });
  const broken = await takePendingProviderSave(uid);
  check("dữ liệu hỏng -> null", broken === null);

  await prisma.setting.deleteMany({ where: { key } });
  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
