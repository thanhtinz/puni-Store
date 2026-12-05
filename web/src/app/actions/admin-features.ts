"use server";
import { prisma } from "@/lib/db";
import { parseVnd } from "@/lib/format";
import { ADMIN_IMAGE_BASE64_MAX, NEW_CUSTOMER_DAYS } from "@/lib/limits";
import { requireAdmin, assertStepUp, currentIp } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { setSetting, getSettings } from "@/lib/settings";
import { sendMail, smtpConfigured } from "@/lib/mailer";
import { redirect } from "next/navigation";

function back(path: string, key: "msg" | "err", text: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(text)}`);
}
const done = (path: string, text = "Đã lưu") => back(path, "msg", text);
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const int = (fd: FormData, k: string) => parseInt(str(fd, k) || "0") || 0;
const dtOrNull = (fd: FormData, k: string) => {
  const v = str(fd, k);
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};

function slugify(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 200) || "bai-viet";
}

/* ---------- Mã giảm giá ---------- */
export async function saveDiscountCodeAction(formData: FormData) {
  await requireAdmin();
  const id = int(formData, "id");
  const code = str(formData, "code").toUpperCase().replace(/\s+/g, "");
  if (!code) back("/admin/khuyen-mai?tab=ma-giam-gia", "err", "Chưa nhập mã");
  const dcType = str(formData, "type") === "FIXED" ? "FIXED" : "PERCENT";
  // Admin web CHỈ quản kho mã WEB (luật tách kênh 2026-11-20): mã của
  // bot Discord/Telegram tạo/sửa/xoá ngay trên bot, admin không sửa hộ.
  if (id) {
    const existing = await prisma.discountCode.findUnique({ where: { id }, select: { channel: true } });
    if (existing && existing.channel !== "WEB") back("/admin/khuyen-mai?tab=ma-giam-gia", "err", "Mã này thuộc kho của bot — sửa ngay trên bot của kênh đó");
  }
  const data = {
    channel: "WEB",
    code,
    type: dcType,
    value: dcType === "FIXED" ? Math.max(1, parseVnd(formData.get("value"))) : Math.max(1, int(formData, "value")),
    minOrder: Math.max(0, parseVnd(formData.get("minOrder"))),
    maxDiscount: Math.max(0, parseVnd(formData.get("maxDiscount"))),
    usageLimit: Math.max(0, int(formData, "usageLimit")),
    scope: ["ALL", "PREMIUM", "BOOST", "DECOR"].includes(str(formData, "scope")) ? str(formData, "scope") : "ALL",
    startsAt: dtOrNull(formData, "startsAt"),
    endsAt: dtOrNull(formData, "endsAt"),
    active: formData.get("active") === "on",
    isPublic: formData.get("isPublic") === "on",
  };
  try {
    if (id) await prisma.discountCode.update({ where: { id }, data });
    else await prisma.discountCode.create({ data });
  } catch {
    back("/admin/khuyen-mai?tab=ma-giam-gia", "err", `Mã "${code}" đã tồn tại`);
  }
  done("/admin/khuyen-mai?tab=ma-giam-gia", id ? "Đã cập nhật mã giảm giá" : "Đã tạo mã giảm giá");
}

export async function deleteDiscountCodeAction(formData: FormData) {
  await requireAdmin();
  const id = int(formData, "id");
  const existing = await prisma.discountCode.findUnique({ where: { id }, select: { channel: true } });
  if (existing && existing.channel !== "WEB") back("/admin/khuyen-mai?tab=ma-giam-gia", "err", "Mã này thuộc kho của bot — xoá ngay trên bot của kênh đó");
  await prisma.discountCode.delete({ where: { id } });
  done("/admin/khuyen-mai?tab=ma-giam-gia", "Đã xoá mã giảm giá");
}

/* ---------- Bài viết ---------- */
export async function savePostCategoryAction(formData: FormData) {
  await requireAdmin();
  const id = int(formData, "id");
  const name = str(formData, "name");
  if (!name) back("/admin/bai-viet/danh-muc", "err", "Chưa nhập tên danh mục");
  const data = { name, slug: str(formData, "slug") || slugify(name), description: str(formData, "description") || null, active: formData.get("active") === "on" };
  try {
    if (id) await prisma.postCategory.update({ where: { id }, data });
    else await prisma.postCategory.create({ data });
  } catch {
    back("/admin/bai-viet/danh-muc", "err", "Slug danh mục đã tồn tại");
  }
  done("/admin/bai-viet/danh-muc");
}

export async function deletePostCategoryAction(formData: FormData) {
  await requireAdmin();
  await prisma.postCategory.delete({ where: { id: int(formData, "id") } });
  done("/admin/bai-viet/danh-muc", "Đã xoá danh mục");
}

export async function savePostAction(formData: FormData) {
  await requireAdmin();
  const id = int(formData, "id");
  const title = str(formData, "title");
  if (!title) back("/admin/bai-viet", "err", "Chưa nhập tiêu đề");
  const content = str(formData, "content");
  if (!content) back("/admin/bai-viet", "err", "Chưa nhập nội dung");
  const data = {
    title,
    slug: str(formData, "slug") || slugify(title),
    excerpt: str(formData, "excerpt") || null,
    content,
    coverUrl: str(formData, "coverUrl") || null,
    categoryId: int(formData, "categoryId") || null,
    published: formData.get("published") === "on",
    pinned: formData.get("pinned") === "on",
  };
  try {
    if (id) await prisma.post.update({ where: { id }, data });
    else await prisma.post.create({ data });
  } catch {
    back("/admin/bai-viet", "err", "Slug bài viết đã tồn tại");
  }
  done("/admin/bai-viet", id ? "Đã cập nhật bài viết" : "Đã tạo bài viết");
}

export async function deletePostAction(formData: FormData) {
  await requireAdmin();
  await prisma.post.delete({ where: { id: int(formData, "id") } });
  done("/admin/bai-viet", "Đã xoá bài viết");
}

/* ---------- Bảo mật: chặn IP ---------- */
export async function saveIpBanAction(formData: FormData) {
  await requireAdmin();
  const ip = str(formData, "ip");
  if (!ip) back("/admin/bao-mat?tab=chinh-sach", "err", "Chưa nhập IP");
  try {
    await prisma.ipBan.create({ data: { ip, reason: str(formData, "reason") || null } });
  } catch {
    back("/admin/bao-mat?tab=chinh-sach", "err", "IP này đã có trong danh sách chặn");
  }
  done("/admin/bao-mat?tab=chinh-sach", `Đã chặn IP ${ip}`);
}

export async function deleteIpBanAction(formData: FormData) {
  await requireAdmin();
  await prisma.ipBan.delete({ where: { id: int(formData, "id") } });
  done("/admin/bao-mat?tab=chinh-sach", "Đã bỏ chặn IP");
}

/* ---------- Chính sách mật khẩu + bảo mật đăng ký (trang Bảo mật nâng cao) ---------- */
export async function saveSecurityPolicyAction(formData: FormData) {
  const actor = await requireAdmin();
  // GĐ2: ĐỔI THẬT danh sách IP được phép hoặc bắt buộc 2FA mới là thao
  // tác nhạy cảm phải xác thực lại. Trước đây chốt chặn kích hoạt chỉ
  // vì form CÓ hai field đó (kể cả không đổi gì) — bấm Lưu thẻ "Bảo
  // mật khu quản trị" là bị hỏi mật khẩu ngay, Tín báo 2026-11-17.
  const current = await getSettings();
  const wlChanged = formData.get("admin_ip_whitelist") !== null
    && String(formData.get("admin_ip_whitelist")).trim() !== String(current.admin_ip_whitelist || "").trim();
  const faChanged = formData.get("admin_2fa_required") !== null
    && String(formData.get("admin_2fa_required")) !== (current.admin_2fa_required === "0" ? "0" : "1");
  if (wlChanged || faChanged) {
    await assertStepUp(actor.id, "/admin/bao-mat");
  }
  const { setSetting } = await import("@/lib/settings");
  const keys = [
    "password_min_length", "pw_require_upper", "pw_require_number", "pw_require_special",
    "reg_honeypot", "reg_block_disposable", "reg_max_per_ip_hour", "reg_banned_domains",
    "bf_enabled", "bf_max_attempts", "bf_lock_seconds",
    "admin_2fa_required", "admin_ip_whitelist",
  ];
  const saved: string[] = [];
  for (const k of keys) {
    const v = formData.get(k);
    if (v !== null) { await setSetting(k, String(v).trim()); saved.push(k); }
  }
  await writeAudit({ actorId: actor.id, actorName: actor.username, role: actor.role, action: "security.policy", targetType: "setting", targetId: "saveSecurityPolicy", detail: `Lưu chính sách bảo mật: ${saved.join(", ")}`, ip: await currentIp() });
  done("/admin/bao-mat?tab=chinh-sach", "Đã lưu cấu hình bảo mật");
}

/** Công tắc tổng step-up (lệnh Tín 2026-11-17): lưu công tắc KHÔNG tự
 *  nó đòi step-up — đây là cần gạt của chính cơ chế đó, admin đang
 *  đăng nhập phiên quản trị là đủ; mọi lần gạt đều ghi audit. */
export async function saveStepupPolicyAction(formData: FormData) {
  const actor = await requireAdmin();
  const v = str(formData, "stepup_required") === "0" ? "0" : "1";
  await setSetting("stepup_required", v);
  await writeAudit({ actorId: actor.id, actorName: actor.username, role: actor.role, action: "security.stepup_toggle", targetType: "setting", targetId: "stepup_required", detail: v === "1" ? "Bật yêu cầu xác thực lại (step-up) cho thao tác nhạy cảm" : "Tắt yêu cầu xác thực lại (step-up) cho thao tác nhạy cảm", ip: await currentIp() });
  done("/admin/bao-mat?tab=chinh-sach", v === "1" ? "Đã bật xác thực lại cho thao tác nhạy cảm" : "Đã tắt xác thực lại cho thao tác nhạy cảm");
}

/* ---------- Cấp bậc: % giảm giá ---------- */
/* ---------- Hệ thống: dọn dẹp ---------- */
export async function cleanupSystemAction(formData: FormData) {
  await requireAdmin();
  const kind = str(formData, "kind");
  const keepDays = Math.max(1, parseInt((await getSettings()).cleanup_retention_days || "") || 30);
  const d30 = new Date(Date.now() - keepDays * 86400000);
  let n = 0;
  if (kind === "apilog") n = (await prisma.apiLog.deleteMany({ where: { createdAt: { lt: d30 } } })).count;
  else if (kind === "notifications") n = (await prisma.notification.deleteMany({ where: { read: true, createdAt: { lt: d30 } } })).count;
  else if (kind === "events") n = (await prisma.orderEvent.deleteMany({ where: { createdAt: { lt: d30 } } })).count;
  else back(str(formData, "from") || "/admin/he-thong?tab=don-dep", "err", "Loại dọn dẹp không hợp lệ");
  done(str(formData, "from") || "/admin/he-thong?tab=don-dep", `Đã dọn ${n} bản ghi cũ`);
}

/* ---------- Liên hệ: kênh hỗ trợ + widget nổi + AI tư vấn ---------- */
export async function saveContactAction(formData: FormData) {
  await requireAdmin();
  await setSetting("support_widget_enabled", formData.get("support_widget_enabled") === "on" ? "1" : "0");
  await setSetting("livechat_enabled", formData.get("livechat_enabled") === "on" ? "1" : "0");
  done("/admin/lien-he", "Đã lưu công tắc widget");
}

/* ---------- Widget Liên hệ: danh sách kênh hiển thị trên website ---------- */
function widgetData(formData: FormData) {
  const name = str(formData, "name").slice(0, 120);
  const link = str(formData, "link").slice(0, 500);
  const imageRaw = String(formData.get("image") || "");
  const image = imageRaw.startsWith("data:image/") && imageRaw.length < ADMIN_IMAGE_BASE64_MAX ? imageRaw : null;
  return { name, link, image, active: formData.get("active") === "on" };
}
export async function saveContactWidgetAction(formData: FormData) {
  await requireAdmin();
  const id = int(formData, "id");
  const d = widgetData(formData);
  if (!d.name) back("/admin/lien-he", "err", "Tên hiển thị không được trống");
  if (id) {
    const old = await prisma.contactWidget.findFirst({ where: { id } });
    if (!old) back("/admin/lien-he", "err", "Không tìm thấy liên hệ");
    await prisma.contactWidget.update({ where: { id }, data: { ...d, image: formData.get("image") === "" ? null : d.image ?? old!.image } });
  } else {
    const last = await prisma.contactWidget.findFirst({ where: {}, orderBy: { sort: "desc" } });
    await prisma.contactWidget.create({ data: { ...d, sort: (last?.sort ?? 0) + 1 } });
  }
  done("/admin/lien-he", id ? "Đã sửa liên hệ" : "Đã thêm liên hệ");
}
export async function deleteContactWidgetAction(formData: FormData) {
  await requireAdmin();
  await prisma.contactWidget.deleteMany({ where: { id: int(formData, "id") } });
  done("/admin/lien-he", "Đã xoá liên hệ");
}
export async function toggleContactWidgetAction(formData: FormData) {
  await requireAdmin();
  const w = await prisma.contactWidget.findFirst({ where: { id: int(formData, "id") } });
  if (w) await prisma.contactWidget.update({ where: { id: w.id }, data: { active: !w.active } });
  done("/admin/lien-he", w ? `Đã ${w.active ? "ẩn" : "hiện"} liên hệ ${w.name}` : "Đã lưu");
}
export async function seedContactWidgetsAction() {
  await requireAdmin();
  const { getSettings } = await import("@/lib/settings");
  const s = await getSettings();
  const legacy: [string, string][] = [["Zalo", s.support_zalo], ["Telegram", s.support_telegram], ["Facebook", s.support_facebook], ["Hotline", s.support_hotline]];
  let n = 0;
  for (const [name, value] of legacy) {
    if (value && value.trim()) { await prisma.contactWidget.create({ data: { name, link: value.trim(), sort: ++n } }); }
  }
  done("/admin/lien-he", n ? `Đã đưa ${n} kênh cũ vào danh sách widget` : "Không có kênh cũ nào để đưa vào");
}

/* ---------- Dọn dẹp: xoá cache (trang / route / số dư nguồn đệm) ---------- */
export async function clearCacheAction(formData: FormData) {
  await requireAdmin();
  const { revalidatePath } = await import("next/cache");
  const kind = str(formData, "kind");
  const from = str(formData, "from") || "/admin/he-thong?tab=don-dep";
  if (kind === "pages" || kind === "all") {
    for (const p of ["/", "/dich-vu", "/premium", "/bai-viet", "/api/display-config"]) revalidatePath(p);
  }
  if (kind === "routes" || kind === "all") revalidatePath("/", "layout");
  if (kind === "providers" || kind === "all") await prisma.provider.updateMany({ data: { balanceCache: 0 } });
  if (!["pages", "routes", "providers", "all"].includes(kind)) back(from, "err", "Loại cache không hợp lệ");
  done(from, kind === "all" ? "Đã xoá toàn bộ cache" : "Đã xoá cache");
}

/* ---------- Dọn dẹp: chạy tất cả việc dọn dữ liệu cũ một lượt ---------- */
export async function cleanupAllAction(formData: FormData) {
  await requireAdmin();
  const from = str(formData, "from") || "/admin/he-thong?tab=don-dep";
  const keepDays = Math.max(1, parseInt((await getSettings()).cleanup_retention_days || "") || 30);
  const d30 = new Date(Date.now() - keepDays * 86400000);
  const a = (await prisma.apiLog.deleteMany({ where: { createdAt: { lt: d30 } } })).count;
  const b = (await prisma.notification.deleteMany({ where: { read: true, createdAt: { lt: d30 } } })).count;
  const c = (await prisma.orderEvent.deleteMany({ where: { createdAt: { lt: d30 } } })).count;
  done(from, `Đã dọn dẹp hệ thống: ${a + b + c} bản ghi cũ (nhật ký API ${a} · thông báo ${b} · dòng thời gian đơn ${c})`);
}

/* ---------- Email Marketing ---------- */
export async function sendMarketingEmailAction(formData: FormData) {
  await requireAdmin();
  const segment = str(formData, "segment");
  const subject = str(formData, "subject");
  const body = str(formData, "body");
  if (!subject || !body) back("/admin/email-marketing", "err", "Thiếu tiêu đề hoặc nội dung");
  if (!(await smtpConfigured())) back("/admin/email-marketing", "err", "Chưa cấu hình SMTP — vào Cấu hình → tab Email để điền trước");
  const where: any = { email: { not: null }, status: "ACTIVE" }; // email marketing gửi mọi khách của web mẹ (child panel đã bỏ — panelId không còn ý nghĩa)
  if (segment === "new") where.createdAt = { gte: new Date(Date.now() - NEW_CUSTOMER_DAYS * 86400000) };
  if (segment === "deposited") where.totalDeposited = { gt: 0 };
  const users = await prisma.user.findMany({ where, select: { email: true } });
  const emails = users.map((u) => u.email!).filter(Boolean);
  if (!emails.length) back("/admin/email-marketing", "err", "Không có người nhận nào trong nhóm đã chọn");
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#1e293b">${body.replace(/\n/g, "<br/>")}</div>`;
  try {
    const sent = await sendMail(emails, subject, html);
    await prisma.apiLog.create({ data: { kind: "email_marketing", ok: true, ref: subject.slice(0, 80), detail: `Gửi ${sent} email — nhóm ${segment}` } });
    done("/admin/email-marketing", `Đã gửi email tới ${sent} người dùng`);
  } catch (e: any) {
    if (String((e as any)?.digest || "").startsWith("NEXT_REDIRECT")) throw e; // back()/done() ném redirect — không được nuốt thành thông báo lỗi
    back("/admin/email-marketing", "err", "Gửi thất bại: " + (e?.message || "lỗi SMTP"));
  }
}

/* ---------- Giá thông minh: chỉnh giá bán hàng loạt ---------- */
/* ---------- Mô-đun bật/tắt ---------- */
export async function saveModulesAction(formData: FormData) {
  await requireAdmin();
  for (const k of [
    "module_premium", "module_affiliate", "module_register",
    "module_promo", "module_tickets",
    "module_api", "module_blog", "livechat_enabled", "support_widget_enabled",
    // Công tắc mục Telegram nằm cùng trang Mô-đun từ 2026-11-08 —
    // trang Cài đặt Telegram riêng đã bỏ. (Khu Telegram đã gỡ hẳn
    // 2026-11-24 — khoá này nay là công tắc trơ.)
    "telegram_enabled",
    // Đợt 126 (luật module 2026-11-13): gom nốt các công tắc từng nằm rải
    // rác về đây — Pass (trước ở tab Pass của Cấu hình), Trang trí mùa
    // (trước ở Cấu hình) — và các công tắc mới: Banner trang chủ, Flash
    // Sale và các công tắc khu riêng. Từ nay MỌI công tắc module chỉ lưu ở
    // action này (một công tắc một chỗ).
    "pass_enabled", "seasonal_decor_enabled",
    "hero_banner_enabled", "module_flashsale",
    "area_steam_enabled", "area_gamekey_enabled", "area_giftcard_enabled",
    "area_topup_enabled", "area_manual_enabled",
    // Bot Discord bán hàng (2026-11-16): công tắc module lưu cùng chỗ này;
    // cấu hình chi tiết ở /admin/discord.
    "discord_bot_enabled",
    "tgbot_enabled",
  ]) {
    await setSetting(k, formData.get(k) === "on" ? "1" : "0");
  }
  done("/admin/mo-dun", "Đã lưu trạng thái mô-đun");
}

/* ---------- Gửi thử email để kiểm tra cấu hình SMTP ---------- */
export async function testSmtpAction(formData: FormData) {
  await requireAdmin();
  const to = str(formData, "to");
  if (!/^\S+@\S+\.\S+$/.test(to)) back("/admin/email-marketing", "err", "Địa chỉ email nhận thử chưa hợp lệ");
  const { smtpConfigured, sendMail } = await import("@/lib/mailer");
  if (!(await smtpConfigured())) back("/admin/email-marketing", "err", "SMTP chưa được cấu hình — vào Cấu hình → tab Email trước");
  try {
    await sendMail([to], "Email thử từ hệ thống", "<p>Đây là email thử. Nếu bạn nhận được thư này, cấu hình SMTP đã hoạt động đúng.</p>");
    done("/admin/email-marketing", `Đã gửi email thử tới ${to}`);
  } catch (e: any) {
    if (String((e as any)?.digest || "").startsWith("NEXT_REDIRECT")) throw e; // back()/done() ném redirect — không được nuốt thành thông báo lỗi
    back("/admin/email-marketing", "err", `Gửi thử thất bại: ${String(e?.message || e).slice(0, 180)}`);
  }
}

/* ---------- Ngân hàng (khôi phục 2026-11-15 cùng đợt SePay quay lại) ---------- */
export async function saveBankAction(formData: FormData) {
  await requireAdmin();
  const id = int(formData, "id");
  const data = {
    bankName: str(formData, "bankName"),
    accountNumber: str(formData, "accountNumber"),
    holder: str(formData, "holder"),
    branch: str(formData, "branch") || null,
    qrImage: str(formData, "qrImage") || null,
    note: str(formData, "note") || null,
    sort: int(formData, "sort"),
    active: formData.get("active") === "on",
  };
  if (!data.bankName || !data.accountNumber || !data.holder) back("/admin/ngan-hang", "err", "Thiếu tên ngân hàng / số tài khoản / chủ tài khoản");
  if (id) await prisma.bankAccount.update({ where: { id }, data });
  else await prisma.bankAccount.create({ data });
  done("/admin/ngan-hang", id ? "Đã cập nhật ngân hàng" : "Đã thêm ngân hàng");
}

export async function deleteBankAction(formData: FormData) {
  await requireAdmin();
  await prisma.bankAccount.delete({ where: { id: int(formData, "id") } });
  done("/admin/ngan-hang", "Đã xoá ngân hàng");
}


/* ---------- Quản lý tiền tệ (Admin → Quản lý tiền tệ — nhà DUY NHẤT sửa
 * tỉ giá, khôi phục 2026-11-22): lưu form tỉ giá đầy đủ của lib/rates.ts.
 * Lỗi định dạng (parseVndRateInput) -> báo ngay tại form, KHÔNG lưu gì. */
export async function saveRatesAction(formData: FormData) {
  const actor = await requireAdmin();
  const dest = str(formData, "back") || "/admin/tien-te";
  const { saveFxSettingsForm, syncAllEffectiveRates, parseVndRateInput, FX_BASE_CODES } = await import("@/lib/rates");
  let errMsg = "";
  try {
    if (formData.get("rates_form_full") === "1") {
      await saveFxSettingsForm(formData);
    } else {
      // Nhánh đơn giản (tương thích bề mặt cũ chỉ gửi fx_manual_<code>).
      for (const code of FX_BASE_CODES) {
        const raw = formData.get(`fx_manual_${code}`);
        if (raw === null) continue;
        const t = String(raw).trim();
        if (!t) {
          if (code === "USDT") await setSetting("fx_manual_usdt", "");
          continue;
        }
        const v = parseVndRateInput(t);
        if (v === null) throw new Error(`Tỉ giá ${code} không đúng định dạng — nhập kiểu 25974 hoặc 25.974 (chấm = phân cách nghìn).`);
        await setSetting(`fx_manual_${code.toLowerCase()}`, String(v));
      }
      await syncAllEffectiveRates();
    }
  } catch (e: any) {
    errMsg = String(e?.message || e).slice(0, 200);
  }
  if (errMsg) back(dest, "err", errMsg);
  await writeAudit({ actorId: actor.id, actorName: actor.username, role: actor.role, action: "rates.save", targetType: "setting", targetId: "fx", detail: "Cập nhật tỉ giá ở Quản lý tiền tệ", ip: await currentIp() });
  done(dest, "Đã lưu tỉ giá");
}

/** "Cập nhật ngay": lưu form hiện tại trước, rồi kéo tỉ giá thị trường về
 * ngay (force) — bản gốc ở actions/admin.ts, chuyển về cạnh saveRatesAction. */
export async function adminFetchRatesNowAction(formData: FormData) {
  const actor = await requireAdmin();
  const dest = str(formData, "back") || "/admin/tien-te";
  const { saveFxSettingsForm, applyMarketRates } = await import("@/lib/rates");
  let msg = "";
  let errMsg = "";
  try {
    await saveFxSettingsForm(formData);
    const r = await applyMarketRates({ force: true });
    msg = r.source ? `Đã cập nhật tỉ giá thị trường — nguồn: ${r.source}` : "Đã cập nhật tỉ giá thị trường";
  } catch (e: any) {
    errMsg = String(e?.message || e).slice(0, 200);
  }
  if (errMsg) back(dest, "err", errMsg);
  await writeAudit({ actorId: actor.id, actorName: actor.username, role: actor.role, action: "rates.fetch_now", targetType: "setting", targetId: "fx", detail: msg, ip: await currentIp() });
  done(dest, msg);
}
