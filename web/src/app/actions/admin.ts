"use server";
import { prisma } from "@/lib/db";
import { cleanAttachments } from "@/lib/attachments";
import { requireAdmin, requireStaff, assertStepUp, hasStepUp, stepUpRequired, currentIp } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { applyBalance, clawbackReferralCommission } from "@/lib/wallet";
import { clawbackPassCashback } from "@/lib/pass";
import { syncPremiumOrderStatus } from "@/lib/orders";
import { providerBalance, syncProviderPremium, providerProductCategoriesRaw, normalizeProducts } from "@/lib/provider";
import { getSettings, setSetting, siteUrlFromSettings, normalizeSiteUrl, normalizeDepositPrefix, normalizeSepayAuthType, DEFAULT_SETTINGS } from "@/lib/settings";
import { MAX_PRODUCT_IMAGES } from "@/lib/limits";

/** Mặc định form nhà cung cấp khi trường bị bỏ trống — KHỚP mặc định
 *  của model Provider trong prisma/schema.prisma (một nguồn chú thích
 *  duy nhất trong code; đổi mặc định thì sửa cả hai nơi). */
const PROVIDER_DEFAULT_EXCHANGE_RATE = 1;
const PROVIDER_DEFAULT_MARKUP_PERCENT = 30;
const PROVIDER_DEFAULT_CRON_SYNC_LIMIT = 50;
import { DICT } from "@/lib/i18n";
import { LANG_KEYS, sanitizeEnabled, sanitizeOverrides, type LangOverrides } from "@/lib/lang-config";
import { encryptSecret } from "@/lib/secret-box";
import { stashPendingProviderSave, takePendingProviderSave } from "@/lib/pending-provider";
import { genCode, parseVnd, parseVndSigned, vnd, roundSellVnd } from "@/lib/format";
import { restoreVariantStock } from "@/lib/variant-stock";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

function back(path: string, key: "msg" | "err", text: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(text)}`);
}
const done = (path: string, text = "Đã lưu") => back(path, "msg", text);
/** Trang quản lý sản phẩm theo khu (Premium / Telegram / Steam — FIX7 E2/E3/E4)
 *  dùng CHUNG một editor: form gửi kèm returnTo để lưu xong quay về đúng trang
 *  đã mở, không bị văng về /admin/premium. Chỉ chấp nhận path /admin/*. */
const retTo = (formData: FormData) => {
  const r = String(formData.get("returnTo") || "");
  return r.startsWith("/admin/") ? r : "/admin/premium";
};

/* GĐ2: ghi audit bất biến cho thao tác nhạy cảm của admin web mẹ */
async function auditAdmin(actor: { id: number; username: string; role: string }, action: string, targetType: string, targetId: string | number, detail?: string) {
  await writeAudit({ actorId: actor.id, actorName: actor.username, role: actor.role, action, targetType, targetId, detail: detail ?? null, ip: await currentIp() });
}

/* ---------- Người dùng ---------- */
/** (Tính năng website con đã gỡ — mọi tài khoản đều là khách của web mẹ.) */
async function assertMotherAccount(_userId: number, _path: string) {}

export async function adminAdjustBalance(formData: FormData) {
  const actor = await requireAdmin();
  const userId = parseInt(String(formData.get("userId")));
  await assertStepUp(actor.id, `/admin/nguoi-dung/${userId || ""}`);
  const amount = parseVndSigned(formData.get("amount"));
  const note = String(formData.get("note") || "Admin điều chỉnh số dư");
  if (!userId || !amount) back("/admin/nguoi-dung", "err", "Số tiền không hợp lệ");
  await assertMotherAccount(userId, "/admin/nguoi-dung");
  await prisma.$transaction(async (tx) => {
    await applyBalance(tx, userId, amount, "ADJUST", undefined, note);
  });
  await auditAdmin(actor, "balance.adjust", "user", userId, `${amount > 0 ? "+" : ""}${vnd(amount)} — ${note}`);
  revalidatePath("/admin/nguoi-dung");
  done(`/admin/nguoi-dung/${userId}`, amount > 0 ? `Đã cộng ${vnd(amount)}` : `Đã trừ ${vnd(Math.abs(amount))}`);
}

export async function adminUpdateUser(formData: FormData) {
  const actor = await requireAdmin();
  const userId = parseInt(String(formData.get("userId")));
  await assertMotherAccount(userId, "/admin/nguoi-dung");
  const data: any = {
    level: String(formData.get("level") || "MEMBER"),
    status: String(formData.get("status") || "ACTIVE"),
    // Đổi vai trò: chỉ ADMIN (requireAdmin đã chốt cứng ở trên)
    role: String(formData.get("role") || "USER"),
  };
  await prisma.user.update({ where: { id: userId }, data });
  await auditAdmin(actor, "user.update", "user", userId, `role=${data.role} status=${data.status} level=${data.level}`);
  done(`/admin/nguoi-dung/${userId}`, "Đã cập nhật người dùng");
}

/* ---------- Nhà cung cấp API ---------- */

export async function adminSaveProvider(formData: FormData) {
  const actor = await requireAdmin();
  const rawKey = String(formData.get("apiKey") || "").trim();
  // GĐ2: đặt API key nhà cung cấp mới = thao tác nhạy cảm, phải xác thực
  // lại (step-up). Trước đây assertStepUp redirect thẳng làm MẤT TOÀN BỘ
  // dữ liệu đã nhập trong modal (Tín báo 2026-11-17: bấm "Lưu nhà cung
  // cấp" nguồn decor đời đầu nhưng không lưu được) — nay gói toàn bộ form vào
  // phiên chờ (lib/pending-provider: key mã hoá, hạn 10 phút, dùng một
  // lần) rồi mới sang /step-up; xác thực xong trang resume tự lưu tiếp.
  // Lớp máy chủ vẫn giữ nguyên: chưa qua step-up thì key mới không bao
  // giờ chạm tới bảng Provider.
  if (rawKey && !rawKey.includes("•") && (await stepUpRequired()) && !(await hasStepUp(actor.id))) {
    await stashPendingProviderSave(actor.id, formData);
    redirect(`/step-up?next=${encodeURIComponent("/admin/nha-cung-cap/resume-provider")}`);
  }
  await saveProvider(actor, formData);
}

/** Hoàn tất phiên chờ lưu nhà cung cấp sau khi admin qua step-up —
 *  trang /admin/nha-cung-cap/resume-provider gọi hàm này. Luôn redirect. */
export async function completePendingProviderSave(): Promise<never> {
  const actor = await requireAdmin();
  if ((await stepUpRequired()) && !(await hasStepUp(actor.id))) {
    redirect(`/step-up?next=${encodeURIComponent("/admin/nha-cung-cap/resume-provider")}`);
  }
  const fd = await takePendingProviderSave(actor.id);
  if (!fd) back("/admin/nha-cung-cap", "err", "Phiên lưu nhà cung cấp đã hết hạn — vui lòng nhập lại");
  await saveProvider(actor, fd as FormData);
  redirect("/admin/nha-cung-cap");
}

async function saveProvider(actor: Awaited<ReturnType<typeof requireAdmin>>, formData: FormData) {
  const id = parseInt(String(formData.get("id") || "0"));
  const rawKey = String(formData.get("apiKey") || "").trim();
  const postedDriverRaw = String(formData.get("driver") || "STANDARD");
  // Driver Nguồn decor đời đầu đã gỡ hẳn 2026-11-28 — form web chỉ còn STANDARD.
  // SubSavr cấu hình riêng ở Mini App admin (không qua form này): nếu
  // bản ghi đang sửa là provider SUBSAVR thì GIỮ nguyên driver, không
  // để form web ép về STANDARD.
  let postedDriver = "STANDARD";
  if (id) {
    const oldD = await prisma.provider.findUnique({ where: { id }, select: { driver: true } });
    if (oldD?.driver === "SUBSAVR") postedDriver = "SUBSAVR";
  }
  const data: any = {
    // Lớp máy chủ (đợt 122): mọi driver nay chỉ còn luồng sản phẩm
    // Premium — ép kind = PREMIUM bất kể client gửi kind gì (form không
    // còn gửi kind lạ, nhưng client cũ / request tự chế vẫn có thể).
    // (Driver FZR đã gỡ hẳn 2026-11-24 — giá trị lạ rơi về STANDARD.)
    driver: postedDriver,
    kind: "PREMIUM",
    name: String(formData.get("name") || "").trim(),
    apiUrl: String(formData.get("apiUrl") || "").trim(),
    apiKey: String(formData.get("apiKey") || "").trim(),
    currency: String(formData.get("currency") || "VND"),
    markupPercent: Math.max(0, Math.min(500, parseFloat(String(formData.get("markupPercent") || String(PROVIDER_DEFAULT_MARKUP_PERCENT))) || 0)),
    // Các công tắc này là checkbox (Switch): bật thì gửi "on", tắt thì
    // KHÔNG gửi gì — phải đọc === "on". Đọc !== "off" như trước khiến
    // tắt không bao giờ lưu được (báo cáo Tín 2026-11-18: tắt Tự động
    // đồng bộ cho Thatim, lưu xong mở lại vẫn bật).
    syncServices: formData.get("syncServices") === "on",
    autoSync: formData.get("autoSync") === "on",
    syncCategories: formData.get("syncCategories") === "on",
    autoUpdatePrice: formData.get("autoUpdatePrice") === "on",
    syncContent: formData.get("syncContent") === "on",
    minBalanceAlert: parseVnd(formData.get("minBalanceAlert")),
    active: formData.get("active") === "on",
    note: String(formData.get("note") || "") || null,
  };
  // Các field đã gỡ khỏi form (đợt 122 — không còn nơi đọc trong luồng sản
  // phẩm: coupon / dailyLimit / cronSyncLimit / syncAdvanced / filterHtml;
  // cột DB giữ nguyên): chỉ ghi khi form thực sự gửi lên, để lần lưu từ
  // form mới không xoá giá trị cũ đang lưu trong DB.
  if (formData.has("coupon")) data.coupon = String(formData.get("coupon") || "").trim() || null;
  if (formData.has("dailyLimit")) data.dailyLimit = parseInt(String(formData.get("dailyLimit") || "0")) || 0;
  if (formData.has("cronSyncLimit")) data.cronSyncLimit = Math.max(1, parseInt(String(formData.get("cronSyncLimit") || String(PROVIDER_DEFAULT_CRON_SYNC_LIMIT))) || PROVIDER_DEFAULT_CRON_SYNC_LIMIT);
  if (formData.has("syncAdvanced")) data.syncAdvanced = formData.get("syncAdvanced") === "on";
  if (formData.has("filterHtml")) data.filterHtml = formData.get("filterHtml") !== "off";
  // exchangeRate: ô tỉ giá ở form nhà cung cấp ĐÃ XOÁ (gom 2026-11-22 —
  // tỉ giá chỉ sửa ở Admin → Quản lý tiền tệ, mọi nguồn đọc tỉ giá đó).
  // Cột DB giữ nguyên dữ liệu cũ; chỉ ghi khi form thực sự gửi field (form
  // cũ còn sót) — form mới không gửi thì TUYỆT ĐỐI không reset về mặc định.
  if (formData.has("exchangeRate")) data.exchangeRate = parseInt(String(formData.get("exchangeRate") || String(PROVIDER_DEFAULT_EXCHANGE_RATE)));
  if (!data.name || !data.apiUrl) back("/admin/nha-cung-cap", "err", "Thiếu tên hoặc API URL");
  if (id && (!rawKey || rawKey.includes("•"))) { const oldP = await prisma.provider.findUnique({ where: { id } }); if (oldP) data["api" + "Key"] = (oldP as any)["api" + "Key"]; }
  if (data.apiKey) data.apiKey = encryptSecret(data.apiKey); // mã hoá khoá nhà cung cấp khi lưu (APP_ENC_KEY)
  if (!data.apiKey) back("/admin/nha-cung-cap", "err", "Thiếu API key");
  // Form không gửi ô markupPercent thì khi cập nhật phải giữ
  // markupPercent cũ, không để nó nhảy về mặc định 30.
  if (id && formData.get("markupPercent") === null) {
    const oldM = await prisma.provider.findUnique({ where: { id }, select: { markupPercent: true } });
    if (oldM) data.markupPercent = oldM.markupPercent;
  }
  if (id) await prisma.provider.update({ where: { id }, data });
  else await prisma.provider.create({ data });
  await auditAdmin(actor, "provider.save", "provider", id || data.name, `${data.name} — ${data.apiUrl}${rawKey && !rawKey.includes("•") ? " (đặt API key mới)" : ""}`);
  done("/admin/nha-cung-cap", "Đã lưu nhà cung cấp");
}

export async function adminDeleteProvider(formData: FormData) {
  const actor = await requireAdmin();
  const id = parseInt(String(formData.get("id")));
  await prisma.provider.delete({ where: { id } });
  await auditAdmin(actor, "provider.delete", "provider", id, "Xoá nhà cung cấp");
  done("/admin/nha-cung-cap", "Đã xoá nhà cung cấp");
}

export async function adminProviderAction(formData: FormData) {
  await requireAdmin();
  const id = parseInt(String(formData.get("id")));
  const kind = String(formData.get("kind"));
  const provider = await prisma.provider.findUnique({ where: { id } });
  if (!provider) back("/admin/nha-cung-cap", "err", "Không tìm thấy nhà cung cấp");
  try {
    if (kind === "balance") {
      const b = await providerBalance(provider);
      done("/admin/nha-cung-cap", `Số dư ${provider.name}: ${b.raw} ${b.currency} (≈ ${vnd(b.vnd)})`);
    }
    const parts: string[] = [];
    if (provider.kind === "PREMIUM" || provider.kind === "BOTH") {
      try {
        const rp = await syncProviderPremium(provider);
        parts.push(`Premium: tổng ${rp.total}, mới ${rp.created}, cập nhật ${rp.updated}, ${rp.variants} gói`);
      } catch (e: any) {
        if (String((e as any)?.digest || "").startsWith("NEXT_REDIRECT")) throw e; // back()/done() ném redirect — không được nuốt thành thông báo lỗi
        parts.push(`Premium lỗi: ${String(e?.message || e)}`);
      }
    }
    done("/admin/nha-cung-cap", `Đã đồng bộ ${provider.name} — ${parts.join(" · ")}`);
  } catch (e: any) {
    if (String((e as any)?.digest || "").startsWith("NEXT_REDIRECT")) throw e; // back()/done() ném redirect — không được nuốt thành thông báo lỗi
    back("/admin/nha-cung-cap", "err", String(e?.message || "Lỗi provider"));
  }
}


export async function adminProviderMarkup(formData: FormData) {
  await requireAdmin();
  const id = parseInt(String(formData.get("id")));
  const markupPercent = Math.max(0, Math.min(500, parseFloat(String(formData.get("markupPercent") || "0")) || 0));
  await prisma.provider.update({ where: { id }, data: { markupPercent } });
  done("/admin/nha-cung-cap", "Đã cập nhật tỷ lệ giá");
}

export async function adminSyncAllProviders() {
  await requireAdmin();
  const providers = await prisma.provider.findMany({ where: { active: true } });
  const parts: string[] = [];
  for (const p of providers) {
    try {
      if (p.kind === "PREMIUM" || p.kind === "BOTH") {
        const rp = await syncProviderPremium(p);
        parts.push(`${p.name} Premium: ${rp.total}`);
      }
    } catch (e: any) {
      parts.push(`${p.name} lỗi: ${String(e?.message || e).slice(0, 60)}`);
    }
  }
  done("/admin/nha-cung-cap", parts.length ? `Đã đồng bộ tất cả — ${parts.join(" · ")}` : "Chưa có nhà cung cấp đang bật");
}

/** Tìm sản phẩm trong catalog THẬT của một nhà cung cấp STANDARD — dùng cho
 *  khung chọn từ nguồn trong form sản phẩm Premium (hình thức giao = API):
 *  admin tìm theo tên rồi bấm chọn để điền đúng mã sản phẩm phía NCC, thay
 *  cho ô gõ ID tự do (không ai nhớ được mã phía nguồn). Cùng đường dữ liệu
 *  của đồng bộ catalog: action=category + normalizeProducts. Trả tối đa 50
 *  kết quả đầu + tổng số khớp; lỗi phía NCC trả về dạng {ok:false} để form
 *  hiện tại chỗ, không văng trang. */
export async function adminProviderCatalogSearch(providerId: number, q: string): Promise<
  | { ok: true; total: number; items: { id: string; name: string; category: string; currency: string; cycles: { cycle: number; label: string | null; priceRaw: number; note: string | null }[] }[] }
  | { ok: false; error: string }
> {
  await requireAdmin();
  const provider = await prisma.provider.findUnique({ where: { id: providerId } });
  if (!provider) return { ok: false, error: "Không tìm thấy nhà cung cấp" };
  try {
    const raw = await providerProductCategoriesRaw(provider);
    const products = normalizeProducts(raw);
    const needle = String(q || "").trim().toLowerCase().slice(0, 100);
    const matched = needle
      ? products.filter((p) => `${p.name} ${p.providerProductId} ${p.categoryName}`.toLowerCase().includes(needle))
      : products;
    return {
      ok: true,
      total: matched.length,
      items: matched.slice(0, 50).map((p) => ({
        id: p.providerProductId,
        name: p.name,
        category: p.categoryName,
        currency: provider.currency,
        cycles: p.variants.map((v) => ({ cycle: v.cycle, label: v.label ?? null, priceRaw: v.priceRaw, note: v.note ?? null })),
      })),
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Không gọi được nhà cung cấp" };
  }
}

/** Chu kỳ (gói) của ĐÚNG một sản phẩm trong catalog NCC chuẩn — form Gói
 *  bán dùng để liệt kê các gói nguồn của sản phẩm đã gắn, khỏi đoán id. */
export async function adminProviderProductCycles(providerId: number, providerProductId: string): Promise<
  | { ok: true; name: string; currency: string; cycles: { cycle: number; label: string | null; priceRaw: number; note: string | null }[] }
  | { ok: false; error: string }
> {
  await requireAdmin();
  const provider = await prisma.provider.findUnique({ where: { id: providerId } });
  if (!provider) return { ok: false, error: "Không tìm thấy nhà cung cấp" };
  const pid = String(providerProductId || "").trim();
  if (!pid) return { ok: false, error: "Chưa gắn sản phẩm nguồn" };
  try {
    const raw = await providerProductCategoriesRaw(provider);
    const products = normalizeProducts(raw);
    const found = products.find((p) => p.providerProductId === pid);
    if (!found) return { ok: false, error: "Sản phẩm nguồn không còn trong catalog của nhà cung cấp" };
    return {
      ok: true,
      name: found.name,
      currency: provider.currency,
      cycles: found.variants.map((v) => ({ cycle: v.cycle, label: v.label ?? null, priceRaw: v.priceRaw, note: v.note ?? null })),
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Không gọi được nhà cung cấp" };
  }
}

/** Gắn sản phẩm nguồn cho một sản phẩm Premium (bước 1 của khung "Tìm gói
 *  từ nguồn" ở form Gói bán): sản phẩm chuyển sang đấu API qua NCC chuẩn
 *  với đúng mã sản phẩm phía NCC; chu kỳ của từng gói chọn riêng sau đó. */
export async function adminSetProductSource(productId: number, providerId: number, providerProductId: string): Promise<
  | { ok: true }
  | { ok: false; error: string }
> {
  await requireAdmin();
  const pid = String(providerProductId || "").trim().slice(0, 50);
  if (!productId || !providerId || !pid) return { ok: false, error: "Thiếu sản phẩm, nhà cung cấp hoặc mã sản phẩm nguồn" };
  const [product, provider] = await Promise.all([
    prisma.premiumProduct.findUnique({ where: { id: productId }, select: { id: true } }),
    prisma.provider.findUnique({ where: { id: providerId }, select: { driver: true } }),
  ]);
  if (!product) return { ok: false, error: "Không tìm thấy sản phẩm" };
  if (!provider) return { ok: false, error: "Không tìm thấy nhà cung cấp" };
  if (provider.driver !== "STANDARD") return { ok: false, error: "Chỉ gắn được sản phẩm nguồn của nhà cung cấp chuẩn (kiểu ThaTim)" };
  await prisma.premiumProduct.update({
    where: { id: productId },
    data: { fulfillment: "API", providerId, providerProductId: pid },
  });
  return { ok: true };
}

/* ---------- Premium ---------- */
export async function adminSavePremiumCategory(formData: FormData) {
  await requireAdmin();
  const id = parseInt(String(formData.get("id") || "0"));
  const name = String(formData.get("name") || "").trim();
  const slug = String(formData.get("slug") || "").trim().toLowerCase();
  if (!name || !slug) back("/admin/premium/danh-muc", "err", "Thiếu tên hoặc slug");
  const data = { name, slug, description: String(formData.get("description") || "") || null, icon: String(formData.get("icon") || "").trim() || null, sort: parseInt(String(formData.get("sort") || "0")), active: formData.get("active") === "on", metaTitle: String(formData.get("metaTitle") || "").trim().slice(0, 255) || null, metaDescription: String(formData.get("metaDescription") || "").trim().slice(0, 320) || null };
  // Slug là duy nhất trên TOÀN bảng danh mục (dùng chung mọi khu): trùng
  // slug phải báo lỗi thân thiện, không để P2002 làm sập trang (báo cáo
  // Tín 2026-11-18, digest 3583875506). Hai lớp: kiểm tra trước + bắt
  // P2002 khi ghi (phòng race giữa kiểm tra và ghi).
  const clash = await prisma.premiumCategory.findFirst({ where: { slug, ...(id ? { NOT: { id } } : {}) }, select: { name: true } });
  if (clash) back("/admin/premium/danh-muc", "err", `Slug "${slug}" đã thuộc danh mục "${clash.name}" — hãy chọn slug khác`);
  try {
    if (id) await prisma.premiumCategory.update({ where: { id }, data });
    else await prisma.premiumCategory.create({ data });
  } catch (e: any) {
    if (e?.code === "P2002") back("/admin/premium/danh-muc", "err", `Slug "${slug}" đã được dùng — hãy chọn slug khác`);
    throw e;
  }
  done("/admin/premium/danh-muc", "Đã lưu danh mục premium");
}


export async function adminDeletePremiumCategory(formData: FormData) {
  await requireAdmin();
  const id = parseInt(String(formData.get("id")));
  const count = await prisma.premiumProduct.count({ where: { categoryId: id } });
  if (count) back("/admin/premium/danh-muc", "err", "Danh mục còn sản phẩm — hãy chuyển sản phẩm sang danh mục khác trước");
  await prisma.premiumCategory.delete({ where: { id } });
  done("/admin/premium/danh-muc", "Đã xoá danh mục premium");
}

export async function adminTogglePremiumCategory(formData: FormData) {
  await requireAdmin();
  const id = parseInt(String(formData.get("id")));
  const c = await prisma.premiumCategory.findUnique({ where: { id }, select: { active: true } });
  if (c) await prisma.premiumCategory.update({ where: { id }, data: { active: !c.active } });
  done("/admin/premium/danh-muc", c?.active ? "Đã tạm dừng danh mục" : "Đã kích hoạt danh mục");
}

export async function adminToggleProduct(formData: FormData) {
  await requireAdmin();
  const id = parseInt(String(formData.get("id")));
  const p = await prisma.premiumProduct.findUnique({ where: { id }, select: { active: true } });
  if (p) await prisma.premiumProduct.update({ where: { id }, data: { active: !p.active } });
  done(retTo(formData), p?.active ? "Đã tạm dừng sản phẩm" : "Đã mở bán sản phẩm");
}

export async function adminSaveProduct(formData: FormData) {
  await requireAdmin();
  const rt = retTo(formData);
  const id = parseInt(String(formData.get("id") || "0"));
  // Hình thức giao + ánh xạ nguồn (lệnh Tín 2026-11-13 tối): sản phẩm có
  // gắn nhà cung cấp thì KHÔNG chọn hình thức giao ở form sản phẩm — cứ
  // gắn NCC là sản phẩm đấu API (riêng ThaTim: chọn sản phẩm/chu kỳ nguồn
  // làm ở form Gói bán). Máy chủ tự ép ở đây (không tin field ẩn phía
  // khách) và khi sửa mà không đổi NCC thì giữ nguyên providerProductId
  // đã gắn từ bước gói.
  const formProviderId = formData.get("providerId") ? parseInt(String(formData.get("providerId"))) || null : null;
  const formProvider = formProviderId ? await prisma.provider.findUnique({ where: { id: formProviderId }, select: { driver: true } }) : null;
  const hasSource = !!formProvider && !!formProviderId;
  const effFulfillment = hasSource ? "API" : String(formData.get("fulfillment") || "MANUAL");
  let effProviderProductId: string | null = null;
  if (effFulfillment === "API") {
    effProviderProductId = String(formData.get("providerProductId") || "") || null;
    if (hasSource && !effProviderProductId && id) {
      const cur = await prisma.premiumProduct.findUnique({ where: { id }, select: { providerId: true, providerProductId: true } });
      if (cur?.providerId === formProviderId) effProviderProductId = cur.providerProductId;
    }
  }
  const data: any = {
    categoryId: parseInt(String(formData.get("categoryId"))),
    name: String(formData.get("name") || "").trim(),
    slug: String(formData.get("slug") || "").trim().toLowerCase(),
    tagline: String(formData.get("tagline") || "") || null,
    description: String(formData.get("description") || "") || null,
    color: String(formData.get("color") || "#3178fc"),
    fulfillment: effFulfillment,
    providerId: effFulfillment === "API" ? formProviderId : null,
    providerProductId: effProviderProductId,
    buyNote: String(formData.get("buyNote") || "").trim().slice(0, 5000) || null,
    images: (() => { const list = formData.getAll("images").map((v) => String(v).trim()).filter(Boolean).slice(0, MAX_PRODUCT_IMAGES); return list.length ? JSON.stringify(list) : null; })(),
    imageUrl: (() => { const first = formData.getAll("images").map((v) => String(v).trim()).filter(Boolean)[0]; return first ? first.slice(0, 500) : null; })(),
    logoUrl: String(formData.get("logoUrl") || "").trim().slice(0, 500) || null,
    usageGuide: String(formData.get("usageGuide") || "").trim() || null,
    warrantyInfo: String(formData.get("warrantyInfo") || "").trim() || null,
    // Nội dung tiếng Anh (trống = phía khách lùi về bản tiếng Việt)
    nameEn: String(formData.get("nameEn") || "").trim().slice(0, 150) || null,
    taglineEn: String(formData.get("taglineEn") || "").trim().slice(0, 255) || null,
    descriptionEn: String(formData.get("descriptionEn") || "").trim() || null,
    buyNoteEn: String(formData.get("buyNoteEn") || "").trim().slice(0, 5000) || null,
    warrantyInfoEn: String(formData.get("warrantyInfoEn") || "").trim() || null,
    usageGuideEn: String(formData.get("usageGuideEn") || "").trim() || null,
    metaTitle: String(formData.get("metaTitle") || "").trim().slice(0, 255) || null,
    metaDescription: String(formData.get("metaDescription") || "").trim().slice(0, 320) || null,
    active: formData.get("active") === "on",
    sort: parseInt(String(formData.get("sort") || "0")),
  };
  if (!data.name || !data.slug || !data.categoryId) back(rt, "err", "Thiếu tên, slug hoặc danh mục");
  if (id) { await prisma.premiumProduct.update({ where: { id }, data }); done(rt, "Đã lưu sản phẩm"); }
  await prisma.premiumProduct.create({ data });
  // Tạo xong quay về danh sách THƯỜNG (chỉ kèm thông báo) — không tự nhét
  // ?q=slug vào ô tìm kiếm nữa (Tín báo 2026-11-14: "tạo sản phẩm xong cái
  // ô tìm kiếm tự tìm sản phẩm đó" — hành vi tự lọc này gây khó chịu).
  done(rt, "Đã lưu sản phẩm");
}

export async function adminDeleteProduct(formData: FormData) {
  await requireAdmin();
  const rt = retTo(formData);
  const id = parseInt(String(formData.get("id")));
  const count = await prisma.premiumOrder.count({ where: { variant: { productId: id } } });
  if (count) {
    await prisma.premiumProduct.update({ where: { id }, data: { active: false } });
    done(rt, "Sản phẩm đã có đơn nên chỉ tắt bán");
  }
  await prisma.premiumVariant.deleteMany({ where: { productId: id } });
  await prisma.premiumProduct.delete({ where: { id } });
  done(rt, "Đã xoá sản phẩm");
}

export async function adminSaveVariant(formData: FormData) {
  await requireAdmin();
  const id = parseInt(String(formData.get("id") || "0"));
  const productId = parseInt(String(formData.get("productId")));
  // Kho + loại giao hàng theo gói: AUTO_STOCK theo dõi bằng dòng kho nên ép
  // stockQty = null + outOfStock = false (không đếm hai lần); MANUAL/API mới
  // đọc số lượng kho + cờ chặn bán từ form. deliveryType áp cho mọi hình thức.
  const product = await prisma.premiumProduct.findUnique({ where: { id: productId }, select: { fulfillment: true } });
  const isAutoStock = product?.fulfillment === "AUTO_STOCK";
  const deliveryRaw = String(formData.get("deliveryType") || "");
  const stockQtyRaw = String(formData.get("stockQty") ?? "").trim();
  const stockQtyParsed = stockQtyRaw === "" ? null : parseInt(stockQtyRaw);
  const data = {
    productId,
    name: String(formData.get("name") || "").trim(),
    price: parseVnd(formData.get("price")),
    // Giá vốn: KHÔNG còn ô nhập ở bề mặt quản trị (lệnh Tín 2026-11-28
    // "Bỏ giá vốn đi") — form còn gửi trường cost thì ghi như cũ; form
    // không gửi thì tạo mới để mặc định 0 của schema, sửa giữ nguyên
    // giá trị đã lưu (dữ liệu lịch sử nằm inert, không viết lại).
    ...(formData.has("cost") ? { cost: parseVnd(formData.get("cost")) } : {}),
    warrantyDays: parseInt(String(formData.get("warrantyDays") || "0")),
    providerCycle: formData.get("providerCycle") ? parseInt(String(formData.get("providerCycle"))) : null,
    // Ánh xạ NCC theo GÓI (FIX7 E2): trước đây chỉ đồng bộ nguồn mới ghi được 3
    // trường này, admin không sửa tay được nên không tự dựng/gỡ ánh xạ nổi.
    providerId: formData.get("providerId") ? parseInt(String(formData.get("providerId"))) || null : null,
    providerGroup: String(formData.get("providerGroup") || "").trim() || null,
    providerItemId: String(formData.get("providerItemId") || "").trim() || null,
    deliveryType: deliveryRaw === "FAST" || deliveryRaw === "SLOW" ? deliveryRaw : null,
    // Ghi chú gói phía NCC (note của option ThaTim): form Thêm gói có gửi
    // kèm (ô ẩn do chip nguồn điền) thì ghi; form sửa từng gói không có
    // trường này thì GIỮ NGUYÊN giá trị đã lưu, không ghi đè thành null.
    ...(formData.has("providerNote") ? { providerNote: String(formData.get("providerNote") || "").trim().slice(0, 1000) || null } : {}),
    // Chi tiết riêng của gói (soạn thảo ở popup Gói bán) — form không gửi
    // trường này thì giữ nguyên như providerNote.
    ...(formData.has("detail") ? { detail: String(formData.get("detail") || "").trim().slice(0, 20000) || null } : {}),
    ...(formData.has("nameEn") ? { nameEn: String(formData.get("nameEn") || "").trim().slice(0, 100) || null } : {}),
    ...(formData.has("detailEn") ? { detailEn: String(formData.get("detailEn") || "").trim().slice(0, 20000) || null } : {}),
    outOfStock: !isAutoStock && formData.get("outOfStock") === "on",
    stockQty: isAutoStock ? null : (stockQtyParsed != null && Number.isFinite(stockQtyParsed) && stockQtyParsed >= 0 ? stockQtyParsed : null),
    active: formData.get("active") === "on",
    sort: parseInt(String(formData.get("sort") || "0")),
  };
  const rt = retTo(formData);
  if (!data.name || !data.price) back(rt, "err", "Thiếu tên gói hoặc giá");
  if (id) {
    /* CHUÔNG BÁO GIÁ (Tín lệnh 2026-12-03 18:08): chụp giá cũ
     *  trước khi ghi — giá đổi thật thì quạt thông báo + email
     *  cho khách đã bật chuông (helper tự lọc món trang trí). */
    const before = await prisma.premiumVariant.findUnique({ where: { id }, select: { price: true, productId: true } }).catch(() => null);
    await prisma.premiumVariant.update({ where: { id }, data });
    if (before && before.price !== data.price) {
      void import("@/lib/price-alerts").then((m) => m.firePremiumVariantPriceChanged({
        productId: before.productId, variantName: data.name, oldPrice: before.price, newPrice: data.price, batchId: `variant-edit-${id}-${Date.now()}`,
      })).catch(() => {});
    }
  }
  else await prisma.premiumVariant.create({ data });
  done(rt, "Đã lưu gói bán");
}

/** Làm tròn giá bán của ĐÚNG 1 gói Premium về số nguyên đô gần nhất (nút
 *  "Làm tròn giá" trong popup Gói bán — lệnh Tín 2026-11-15: muốn làm tròn
 *  gói nào thì bấm gói đó). Chỉ đổi price; các trường khác của form bỏ qua. */
export async function adminRoundVariantPrice(formData: FormData) {
  await requireAdmin();
  const rt = retTo(formData);
  const id = parseInt(String(formData.get("id")));
  const v = Number.isFinite(id) ? await prisma.premiumVariant.findUnique({ where: { id }, select: { name: true, price: true, productId: true } }) : null;
  if (!v) back(rt, "err", "Không tìm thấy gói");
  const next = roundSellVnd(v!.price);
  if (next <= 0) back(rt, "err", `Gói "${v!.name}" chưa có giá bán để làm tròn`);
  if (next === v!.price) done(rt, `Giá gói "${v!.name}" đã là bội 1.000đ (${vnd(v!.price)})`);
  await prisma.premiumVariant.update({ where: { id }, data: { price: next } });
  /* CHUÔNG BÁO GIÁ: làm tròn giá cũng là một lần đổi giá thật. */
  void import("@/lib/price-alerts").then((m) => m.firePremiumVariantPriceChanged({
    productId: v!.productId, variantName: v!.name, oldPrice: v!.price, newPrice: next, batchId: `variant-round-${id}-${Date.now()}`,
  })).catch(() => {});
  done(rt, `Đã làm tròn giá gói "${v!.name}": ${vnd(v!.price)} → ${vnd(next)}`);
}

export async function adminDeleteVariant(formData: FormData) {
  await requireAdmin();
  const rt = retTo(formData);
  const id = parseInt(String(formData.get("id")));
  const count = await prisma.premiumOrder.count({ where: { variantId: id } });
  if (count) {
    await prisma.premiumVariant.update({ where: { id }, data: { active: false } });
    done(rt, "Gói đã có đơn nên chỉ tắt bán");
  }
  await prisma.premiumStock.deleteMany({ where: { variantId: id } });
  await prisma.premiumVariant.delete({ where: { id } });
  done(rt, "Đã xoá gói");
}

/* ---------- Kho premium ---------- */
export async function adminImportStock(formData: FormData) {
  await requireAdmin();
  const variantId = parseInt(String(formData.get("variantId")));
  const bulk = String(formData.get("bulk") || "");
  const rawItems = bulk.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  if (!variantId || !rawItems.length) back("/admin/kho-premium", "err", "Chọn gói và nhập ít nhất 1 dòng kho");
  // Khử trùng (full-audit a75d260 P3-01): trùng trong chính lô nhập +
  // trùng với MỌI dòng đã có của gói này ở MỌI trạng thái — trước đây
  // chỉ dò dòng AVAILABLE nên key/tài khoản đã SOLD vẫn nhập lại được
  // và bán lần hai. Tầng DB còn unique (variantId, payloadHash) +
  // createMany skipDuplicates: hai admin nhập đồng thời cùng một lô
  // thì DB chỉ giữ một dòng cho mỗi payload.
  const { createHash } = await import("crypto");
  const hashOf = (x: string) => createHash("sha256").update(x).digest("hex");
  const items = Array.from(new Set(rawItems));
  const existing = await prisma.premiumStock.findMany({
    where: { variantId, OR: [{ payload: { in: items } }, { payloadHash: { in: items.map(hashOf) } }] },
    select: { payload: true, payloadHash: true },
  });
  const dupPayloads = new Set(existing.map((x) => x.payload));
  const dupHashes = new Set(existing.map((x) => x.payloadHash).filter(Boolean));
  const fresh = items.filter((x) => !dupPayloads.has(x) && !dupHashes.has(hashOf(x)));
  let created = 0;
  if (fresh.length) {
    const r = await prisma.premiumStock.createMany({
      data: fresh.map((payload) => ({ variantId, payload, payloadHash: hashOf(payload) })),
      skipDuplicates: true,
    });
    created = r.count;
  }
  const skipped = rawItems.length - created;
  done("/admin/kho-premium", `Đã nhập ${created} mục vào kho${skipped > 0 ? ` — bỏ qua ${skipped} dòng trùng` : ""}`);
}

export async function adminDeleteStock(formData: FormData) {
  await requireAdmin();
  const id = parseInt(String(formData.get("id")));
  await prisma.premiumStock.delete({ where: { id } });
  revalidatePath("/admin/kho-premium");
  done("/admin/kho-premium", "Đã xoá mục kho");
}

/* ---------- Đơn premium ---------- */
export async function adminPremiumOrderAction(formData: FormData) {
  await requireStaff();
  const id = parseInt(String(formData.get("id")));
  const kind = String(formData.get("kind"));
  const order = await prisma.premiumOrder.findUnique({ where: { id }, include: { variant: { include: { product: { select: { name: true } } } } } });
  if (!order) back("/admin/don-premium", "err", "Không tìm thấy đơn");
  const path = `/admin/don-premium/${id}`;
  // Lớp chặn cứng (cùng bài học với adminDepositAction): kind phải là một
  // trong ba thao tác rõ ràng — kind trống/lạ (submitter của nút bấm không
  // tới được server trên một số trình duyệt di động) thì DỪNG, không rơi
  // xuống nhánh cập nhật/giao hàng.
  if (kind !== "sync" && kind !== "cancel" && kind !== "update") back(path, "err", "Thao tác không hợp lệ — vui lòng bấm lại nút");
  if (kind === "sync") {
    // FULL-AUDIT a75d260 P2-02 (lớp action): đơn đã hoàn/huỷ không cho
    // đồng bộ — chặn ngay tại action kể cả khi gọi thẳng không qua UI.
    if (order.status === "REFUNDED" || order.status === "CANCELED") {
      back(path, "err", "Đơn đã hoàn tiền/huỷ — không thể đồng bộ hồi sinh trạng thái");
    }
    try {
      const after = await syncPremiumOrderStatus(order);
      done(path, after?.deliveryData ? "Đã đồng bộ — nhà cung cấp đã bàn giao, đơn chuyển Đã giao" : "Đã đồng bộ — nhà cung cấp chưa bàn giao");
    } catch (e: any) {
      if (String((e as any)?.digest || "").startsWith("NEXT_REDIRECT")) throw e; // back()/done() ném redirect — không được nuốt thành thông báo lỗi
      back(path, "err", String(e?.message || "Đồng bộ thất bại"));
    }
  }
  if (kind === "cancel") {
    if (order.status === "REFUNDED" || order.status === "CANCELED") back(path, "err", "Đơn đã kết thúc — không hoàn tiền thêm được");
    // Claim chuyển trạng thái sang REFUNDED TRƯỚC trong transaction: huỷ lần hai
    // (hoặc hai người cùng huỷ) sẽ claim trượt và không cộng tiền lần nữa.
    // Số tiền hoàn qua SỔ HOÀN (full-audit P2-01): chỉ hoàn phần net chưa
    // hoàn — đơn từng hoàn một phần không bị hoàn lại toàn bộ.
    const { creditOrderRefund, refundableOf } = await import("@/lib/refund-ledger");
    let claimed = false;
    let credited = 0;
    await prisma.$transaction(async (tx) => {
      const claim = await tx.premiumOrder.updateMany({
        where: { id, status: { in: ["PENDING", "PAID", "PARTIAL", "DELIVERED", "COMPLETED", "WARRANTY"] } },
        data: { status: "REFUNDED" },
      });
      if (claim.count === 0) return;
      claimed = true;
      const cur = await tx.premiumOrder.findUnique({ where: { id } });
      if (!cur) return;
      const remainingUnits = order.status === "PENDING" || order.status === "PAID" ? Math.max(0, cur.quantity - (cur.refundedUnits || 0)) : 0;
      if (remainingUnits > 0) await restoreVariantStock(tx, cur.variantId, remainingUnits);
      credited = await creditOrderRefund(tx, cur, refundableOf(cur), {
        reason: "Admin huỷ đơn premium — hoàn tiền",
        units: remainingUnits,
      });
    });
    if (!claimed) back(path, "err", "Đơn đã kết thúc — không hoàn tiền thêm được");
    if (credited > 0) {
      await clawbackReferralCommission(order.userId, credited, order.code);
      await clawbackPassCashback(order.userId, credited, order.code, order.source === "DISCORD" ? "DISCORD" : undefined);
    }
    // Đợt 119: mail hoàn tiền cho khách (admin huỷ đơn).
    {
      const { sendCustomerMail } = await import("@/lib/customer-mail");
      const { vnd } = await import("@/lib/format");
      const u = await prisma.user.findUnique({ where: { id: order.userId }, select: { balance: true } }).catch(() => null);
      void sendCustomerMail(order.userId, "order_refunded", {
        order_code: order.code, product_name: order.variant.product.name,
        refund_amount: vnd(credited), balance: vnd(u?.balance ?? 0),
      });
    }
    done(path, "Đã huỷ đơn và hoàn tiền");
  }
  // Cập nhật thường: lõi dùng chung với dashboard Discord ở
  // lib/premium-order-ops (chặn đơn kết thúc REFUNDED/CANCELED, whitelist
  // trạng thái — REFUNDED không đặt trực tiếp, hoàn tiền chỉ qua nút Huỷ;
  // CAS lạc quan trên (status, updatedAt); mail cho khách khi giao xong).
  const { updatePremiumOrderManual } = await import("@/lib/premium-order-ops");
  const upd = await updatePremiumOrderManual({
    orderId: id,
    status: String(formData.get("status") || order.status),
    deliveryData: String(formData.get("deliveryData") || ""),
    adminNote: String(formData.get("adminNote") || ""),
  });
  if (!upd.ok) {
    if (upd.reason === "TERMINAL") back(path, "err", "Đơn đã kết thúc — không sửa được nữa");
    if (upd.reason === "BAD_STATUS") back(path, "err", "Trạng thái không hợp lệ — muốn hoàn tiền hãy dùng nút Huỷ đơn");
    if (upd.reason === "CAS_CONFLICT") back(path, "err", "Đơn vừa bị thay đổi bởi thao tác khác — tải lại trang để xem trạng thái mới nhất");
    back(path, "err", "Không tìm thấy đơn");
  }
  done(path, "Đã cập nhật đơn premium");
}

/* ---------- Nạp tiền ---------- */
/** Ghi log lần kiểm tra cổng gần nhất vào Settings — mở lại trang cấu hình
 *  là thấy lần test cuối (giờ + đạt/không + chi tiết). */
async function recordGatewayTest(ok: boolean, detail: string) {
  await setSetting("gateway_test_bntpay", JSON.stringify({ at: new Date().toISOString(), ok, detail: detail.slice(0, 250) }));
}

/** Kiểm tra kết nối BNT Pay — tài liệu không có endpoint ping nên BntPayPing
 *  dò bằng POST /api/v1/order/status (404 = xác thực hợp lệ). Nút nằm TRONG
 *  thẻ BntPay, ưu tiên API key/secret admin vừa gõ trong form (chưa lưu)
 *  như các cổng khác. */
export async function adminBntPayPingAction(formData?: FormData) {
  await requireAdmin();
  const s = await getSettings();
  const { getBntPayConfig, BntPayPing } = await import("@/lib/bntpay");
  const base = await getBntPayConfig();
  const cfg: Awaited<ReturnType<typeof getBntPayConfig>> = { ...base };
  if (formData) {
    const k = pickSubmitted(formData, "bntpay_api_key", base.apiKey);
    if (k) cfg.apiKey = k;
    const w = pickSubmitted(formData, "bntpay_webhook_secret", base.webhookSecret);
    if (w) cfg.webhookSecret = w;
    const u = String(formData.get("bntpay_api_url") || "").trim();
    if (u) cfg.apiUrl = u;
  }
  if (!cfg.apiKey || !cfg.webhookSecret) {
    await recordGatewayTest(false, "Chưa nhập API key / webhook secret");
    back("/admin/cau-hinh-nap-tien", "err", "Chưa nhập API key / webhook secret của BNT Pay");
  }
  // KHÔNG gọi back() trong try: back() ném NEXT_REDIRECT, catch sẽ nuốt mất
  // và biến kết quả thành công thành "thất bại: NEXT_REDIRECT".
  let pingErr = "";
  try {
    await BntPayPing(cfg);
  } catch (e: any) {
    pingErr = String(e?.message || e).slice(0, 160);
  }
  await recordGatewayTest(!pingErr, pingErr || "API key và chữ ký hợp lệ (ping)");
  if (pingErr) back("/admin/cau-hinh-nap-tien", "err", `Kết nối BNT Pay thất bại: ${pingErr}`);
  back("/admin/cau-hinh-nap-tien", "msg", "Kết nối BNT Pay OK — API key và chữ ký hợp lệ");
}

/** Ưu tiên giá trị admin VỪA GÕ trong form (chưa lưu) để test trước khi lưu;
 *  trống hoặc còn dấu • che thì dùng giá trị đã lưu. */
const pickSubmitted = (formData: FormData, name: string, saved: string) => {
  const v = String(formData.get(name) || "").trim();
  return v && !v.includes("•") ? v : saved;
};

export async function adminDepositAction(formData: FormData) {
  const actor = await requireAdmin();
  const id = parseInt(String(formData.get("id")));
  const kind = String(formData.get("kind"));
  const dep = await prisma.deposit.findUnique({ where: { id }, include: { user: true } });
  if (!dep || dep.status !== "PENDING") back("/admin/nap-tien", "err", "Yêu cầu nạp không còn chờ duyệt");
  if (kind === "BntPay-sync") {
    // Đồng bộ trạng thái 1 yêu cầu nạp BntPay ngay (hỏi cổng + đối soát cộng tiền)
    const { pollBntPayDeposit } = await import("@/lib/bntpay");
    const r = await pollBntPayDeposit(id).catch((e: any) => ({ ok: false, reason: String(e?.message || e) }));
    await auditAdmin(actor, "deposit.BntPay_sync", "deposit", id, `${dep.code} — ${r.reason}`);
    if (r.ok && r.reason === "credited") done("/admin/nap-tien", `Đã cộng tiền cho ${dep.code} từ BNT Pay`);
    back("/admin/nap-tien", r.ok ? "msg" : "err", `BNT Pay: ${r.reason}`);
  }
  if (kind === "reject") {
    // Claim PENDING -> REJECTED nguyên tử: đã có người duyệt trước thì không ghi đè
    const claim = await prisma.deposit.updateMany({ where: { id, status: "PENDING" }, data: { status: "REJECTED", adminNote: String(formData.get("adminNote") || "") || null } });
    if (claim.count === 0) back("/admin/nap-tien", "err", "Yêu cầu nạp không còn chờ duyệt");
    await auditAdmin(actor, "deposit.reject", "deposit", id, `${dep.code} — ${dep.amount}đ của user ${dep.userId}`);
    void (async () => { const { evaluateUserRisk } = await import("@/lib/risk"); await evaluateUserRisk(dep.userId); })();
    done("/admin/nap-tien", "Đã từ chối yêu cầu nạp");
  }
  // Lớp chặn cứng: CHỈ kind="approve" rõ ràng mới được đi tiếp xuống nhánh
  // cộng tiền. Trước đây kind trống/lạ (nút bấm gửi name/value mà một số
  // trình duyệt di động không đính kèm submitter vào FormData) rơi thẳng
  // xuống duyệt — bấm Từ chối vẫn cộng tiền (sự cố NAP100001 2026-11-20).
  if (kind !== "approve") back("/admin/nap-tien", "err", "Thao tác không hợp lệ — vui lòng bấm lại nút Duyệt hoặc Từ chối");
  // GĐ2: duyệt nạp từ ngưỡng cấu hình trở lên (mặc định $100; 0 = mọi lần) phải xác thực lại
  {
    const threshold = parseInt((await getSettings()).stepup_amount_threshold || DEFAULT_SETTINGS.stepup_amount_threshold) || 0;
    if (threshold === 0 || dep.amount >= threshold) await assertStepUp(actor.id, "/admin/nap-tien");
  }
  // Claim PENDING -> APPROVED TRONG transaction: hai lần duyệt đồng thời (2 tab,
  // double-click) chỉ một lần claim được và cộng tiền — lần sau count = 0, bỏ qua.
  let claimed = false;
  await prisma.$transaction(async (tx) => {
    const claim = await tx.deposit.updateMany({ where: { id, status: "PENDING" }, data: { status: "APPROVED" } });
    if (claim.count === 0) return;
    claimed = true;
    await applyBalance(tx, dep.userId, dep.amount, "DEPOSIT", dep.code, "Admin duyệt nạp tiền");
    if (dep.bonus > 0) await applyBalance(tx, dep.userId, dep.bonus, "BONUS", dep.code, "Thưởng nạp tiền");
  });
  if (!claimed) back("/admin/nap-tien", "err", "Yêu cầu nạp không còn chờ duyệt");
  await auditAdmin(actor, "deposit.approve", "deposit", id, `${dep.code} — cộng ${dep.amount}đ${dep.bonus > 0 ? ` + thưởng ${dep.bonus}đ` : ""} cho user ${dep.userId}`);
  // Đợt 119: mail nạp tiền thành công cho khách (admin duyệt nạp).
  {
    const { sendCustomerMail } = await import("@/lib/customer-mail");
    const { vnd } = await import("@/lib/format");
    const u = await prisma.user.findUnique({ where: { id: dep.userId }, select: { balance: true } }).catch(() => null);
    void sendCustomerMail(dep.userId, "deposit_success", {
      deposit_code: dep.code, amount: vnd(dep.amount), bonus: vnd(dep.bonus), balance: vnd(u?.balance ?? 0),
    });
  }
  void (async () => { const { evaluateUserRisk } = await import("@/lib/risk"); await evaluateUserRisk(dep.userId); })();
  done("/admin/nap-tien", `Đã cộng ${vnd(dep.amount)} cho khách`);
}

export async function adminManualDeposit(formData: FormData) {
  const actor = await requireAdmin();
  await assertStepUp(actor.id, "/admin/nap-tien");
  const userId = parseInt(String(formData.get("userId")));
  const amount = parseVnd(formData.get("amount"));
  if (!userId || amount <= 0) back("/admin/nap-tien", "err", "Chọn khách và số tiền hợp lệ");
  await assertMotherAccount(userId, "/admin/nap-tien");
  const dep = await prisma.deposit.create({
    data: { code: "TMP", userId, method: "BANK", amount, status: "APPROVED", content: "Admin cộng tay" },
  });
  const code = genCode("NAP", dep.id);
  await prisma.$transaction(async (tx) => {
    await tx.deposit.update({ where: { id: dep.id }, data: { code } });
    await applyBalance(tx, userId, amount, "DEPOSIT", code, "Admin cộng tiền tay");
  });
  await auditAdmin(actor, "deposit.manual", "user", userId, `Cộng tiền tay ${vnd(amount)} (mã ${code})`);
  // Đợt 119: mail nạp tiền thành công cho khách (admin cộng tay).
  {
    const { sendCustomerMail } = await import("@/lib/customer-mail");
    const { vnd } = await import("@/lib/format");
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { balance: true } }).catch(() => null);
    void sendCustomerMail(userId, "deposit_success", {
      deposit_code: code, amount: vnd(amount), bonus: vnd(0), balance: vnd(u?.balance ?? 0),
    });
  }
  done("/admin/nap-tien", `Đã cộng ${vnd(amount)}`);
}

/* ---------- Ticket ---------- */

export async function adminReplyTicket(formData: FormData) {
  await requireStaff();
  const ticketId = parseInt(String(formData.get("ticketId")));
  const tk = await prisma.ticket.findUnique({ where: { id: ticketId }, select: { userId: true, subject: true, user: true } });
  const body = String(formData.get("body") || "").trim();
  const close = formData.get("close") === "on";
  if (!body && !close) back(`/admin/ticket/${ticketId}`, "err", "Nhập nội dung trả lời, hoặc tick Đóng ticket nếu chỉ muốn đóng");
  if (body) await prisma.ticketMessage.create({ data: { ticketId, body, fromAdmin: true, attachments: cleanAttachments(formData.get("attachments")) } });
  await prisma.ticket.update({ where: { id: ticketId }, data: { status: close ? "CLOSED" : "ANSWERED" } });
  // Đợt 119: mail cho khách khi nhân viên trả lời ticket (chỉ khi có nội dung trả lời).
  if (body && tk) {
    const { sendCustomerMail } = await import("@/lib/customer-mail");
    const { siteBaseUrl } = await import("@/lib/email-verify");
    const { getSiteUrl } = await import("@/lib/settings");
    const mailBase = (await getSiteUrl().catch(() => "")) || siteBaseUrl();
    void sendCustomerMail(tk.userId, "ticket_replied", {
      ticket_id: ticketId, ticket_subject: tk.subject, ticket_url: `${mailBase}/dashboard/ticket`,
    });
  }
  back(`/admin/ticket/${ticketId}`, "msg", close ? "Đã gửi trả lời và đóng ticket" : "Đã gửi trả lời cho khách");
}

/* ---------- Cấu hình + thông báo ---------- */
/** Các key cấu hình là TIỀN: form admin nhập theo ĐÔ, lưu vào DB dạng CENT. */
const SETTING_MONEY_KEYS = new Set(["deposit_min", "affiliate_withdraw_min", "pass_price_1m", "pass_price_3m", "pass_price_12m", "stepup_amount_threshold", "provider_low_balance_default"]);
const settingMoneyValue = (k: string, v: string) => (SETTING_MONEY_KEYS.has(k) && v !== "" ? String(parseVnd(v)) : v);

export async function adminSaveSettings(formData: FormData) {
  const actor = await requireAdmin();
  // Lưu xong phải Ở LẠI đúng tab đang cấu hình (lệnh Tín 2026-11-14): form
  // Cấu hình gửi kèm settings_tab (input ẩn do SettingsTabs giữ), form khác
  // gửi field back thì tôn trọng field đó.
  const SETTINGS_TAB_IDS = ["chung", "seo", "email", "pass", "cron"];
  const backField = String(formData.get("back") || "");
  const tabField = String(formData.get("settings_tab") || "");
  const home = backField.startsWith("/admin/") ? backField : SETTINGS_TAB_IDS.includes(tabField) ? `/admin/cau-hinh?tab=${tabField}` : "/admin/cau-hinh";
  // GĐ2: form chứa khoá bí mật/cấu hình thanh toán thì phải xác thực lại trước khi lưu
  const SENSITIVE_KEYS = ["usdt_address", "cron_secret", "tool_api_key", "smtp_pass", "ai_api_key", "ai_meta_api_key", "recaptcha_secret", "turnstile_secret", "social_google_client_secret", "social_facebook_client_secret"];
  if (SENSITIVE_KEYS.some((k) => { const v = formData.get(k); return v !== null && String(v).trim() !== ""; })) {
    await assertStepUp(actor.id, home);
  }
  // P2-08 (audit 2026-11-13): HTML tuỳ chỉnh ở <head>/<body> được render
  // nguyên văn ra mọi trang (ngang quyền chèn script) — ĐỔI giá trị (kể cả
  // đổi từ rỗng lên có nội dung) phải xác thực lại step-up như khoá bí mật,
  // và ghi một dòng audit riêng cho lần đổi này (điều kiện của SENSITIVE_KEYS
  // ở trên chỉ bắt khi giá trị gửi lên khác rỗng nên không đủ cho khoá này).
  let customHtmlChanged = false;
  {
    const cur = await getSettings();
    for (const k of ["custom_head_html", "custom_body_html"] as const) {
      const v = formData.get(k);
      if (v !== null && String(v).trim() !== String(cur[k] || "").trim()) customHtmlChanged = true;
    }
    if (customHtmlChanged) await assertStepUp(actor.id, "/admin/cau-hinh");
  }
  // Liên kết web (đợt 120): kiểm tra hợp lệ PHÍA MÁY CHỦ trước khi lưu bất
  // cứ thứ gì — giá trị lạ (không phải URL http/https đầy đủ) thì từ chối
  // cả lượt lưu kèm thông báo rõ, không để lọt vào DB rồi thành liên kết
  // gửi khách. Giá trị hợp lệ được lưu ở dạng ĐÃ CHUẨN HOÁ (bỏ "/" cuối).
  const rawSiteUrl = formData.get("site_url");
  if (rawSiteUrl !== null) {
    const trimmed = String(rawSiteUrl).trim();
    if (trimmed && !normalizeSiteUrl(trimmed)) {
      back(home, "err", "Liên kết web không hợp lệ — phải là URL http/https đầy đủ, ví dụ https://punistore.com");
    }
    if (trimmed) formData.set("site_url", normalizeSiteUrl(trimmed));
  }
  const keys = [
    "site_name", "site_url", "site_tagline", "support_telegram", "support_facebook", "support_zalo", "support_hotline",
    "maintenance", "announcement_bar", "sys_announce_enabled", "sys_announce_content",
    "profit_protection",
    "default_accent", "default_mode",
    "smtp_host", "smtp_port", "smtp_user", "smtp_pass", "smtp_from", "smtp_secure",
    "custom_head_html", "custom_body_html",
    "ai_enabled", "ai_provider", "ai_base_url", "ai_api_key", "ai_model", "ai_meta_api_key", "ai_meta_model", "tool_api_key",
    "cron_secret",
    "logo_url", "logo_menu_url", "favicon_url", "meta_description", "meta_keywords", "og_image_url", "contact_email", "footer_text",
    "home_modal_enabled", "home_modal_content",
    "terms_enabled", "terms_title", "terms_content", "terms_version", "terms_checkbox_text", "terms_button_text",
    "recaptcha_enabled", "recaptcha_site_key", "recaptcha_secret", "recaptcha_login", "recaptcha_register", "recaptcha_forgot",
    "turnstile_enabled", "turnstile_site_key", "turnstile_secret", "turnstile_login", "turnstile_register", "turnstile_forgot",
    "social_google_enabled", "social_google_client_id", "social_google_client_secret",
    "social_facebook_enabled", "social_facebook_client_id", "social_facebook_client_secret",
    "smtp_enabled", "smtp_from_name", "session_days", "premium_max_qty", "order_max_links",
    "provider_low_balance_default", "subscription_max_active",
    "auto_refill_window_days", "auto_refill_settle_minutes", "cleanup_retention_days", "usdt_min",
    "ga_id", "gsc_verification",
    "seo_default_title", "og_title", "og_description", "twitter_card", "seo_indexing", "seo_home_title", "seo_home_description",
    "catalog_page_size", "history_page_size", "admin_product_page_size", "admin_list_page_size",
    "watermark_enabled", "watermark_text", "watermark_opacity",
    "password_reset_ttl_minutes", "email_verify_ttl_hours", "email_code_ttl_minutes",
    // seasonal_decor_enabled / pass_enabled / module_affiliate KHÔNG còn
    // lưu ở form Cấu hình (đợt 126): công tắc module chỉ lưu ở Admin →
    // Mô-đun (saveModulesAction) — một công tắc một chỗ.
    "seasonal_theme",
    "pass_name", "pass_price_1m", "pass_price_3m", "pass_price_12m",
    "pass_cashback_percent", "pass_discount_percent", "pass_scope", "pass_gift_product_id", "pass_gift_variant_id",
  ];
  const savedKeys: string[] = [];
  for (const k of keys) {
    const v = formData.get(k);
    if (v !== null) { await setSetting(k, settingMoneyValue(k, String(v).trim())); savedKeys.push(k); }
  }
  await auditAdmin(actor, "settings.update", "setting", "adminSaveSettings", `Lưu ${savedKeys.length} mục cấu hình`);
  if (customHtmlChanged) {
    const after = await getSettings();
    await auditAdmin(actor, "settings.custom_html", "setting", "custom_html", `Đổi HTML tuỳ chỉnh: head ${String(after.custom_head_html || "").length} ký tự · body ${String(after.custom_body_html || "").length} ký tự (đã qua step-up)`);
  }
  done(home, "Đã lưu cấu hình");
}


/** Xoá giao dịch nạp: theo danh sách id đã chọn, hoặc toàn bộ (chỉ tài khoản web mẹ). */
export async function adminDeleteDepositsAction(formData: FormData) {
  await requireAdmin();
  // Không xoá yêu cầu nạp ĐÃ DUYỆT: tiền đã cộng vào số dư khách, xoá là mất
  // dấu vết kiểm toán giữa sổ giao dịch và yêu cầu nạp gốc.
  if (formData.get("all") === "1") {
    await prisma.deposit.deleteMany({ where: { status: { not: "APPROVED" } } });
  } else {
    const ids = formData.getAll("ids").map((x) => parseInt(String(x))).filter((n) => n > 0);
    if (ids.length) await prisma.deposit.deleteMany({ where: { id: { in: ids }, status: { not: "APPROVED" } } });
  }
  redirect("/admin/nap-tien?msg=" + encodeURIComponent("Đã xoá giao dịch nạp"));
}

/** Lưu cấu hình phương thức nạp + khuyến mãi (trang Cấu hình nạp tiền / Khuyến mãi).
 *  Chỉ lưu key có mặt trong form; secret để trống = giữ nguyên giá trị cũ. */
export async function adminSaveMethodsAction(formData: FormData) {
  const actor = await requireAdmin();
  const SECRET_KEYS = ["bntpay_api_key", "bntpay_webhook_secret", "sepay_secret", "sepay_api_token"];
  if (SECRET_KEYS.some((k) => { const v = formData.get(k); return v !== null && String(v).trim() !== ""; })) {
    await assertStepUp(actor.id, "/admin/cau-hinh-nap-tien");
  }
  // Tiền tố mã nạp: validate TRƯỚC khi lưu bất kỳ khoá nào — sai định
  // dạng là báo lỗi và không lưu gì (mẫu BNT SMM đợt 57). Rỗng = về
  // mặc định "SMM" ở tầng đọc.
  const backRaw = String(formData.get("back") || "/admin/cau-hinh-nap-tien");
  const backSafe = backRaw.startsWith("/admin/") ? backRaw : "/admin/cau-hinh-nap-tien";
  if (formData.get("deposit_prefix") !== null) {
    const rawPrefix = String(formData.get("deposit_prefix") || "").trim();
    if (rawPrefix !== "" && !/^[A-Za-z0-9]{1,10}$/.test(rawPrefix)) {
      redirect(backSafe + (backSafe.includes("?") ? "&" : "?") + "err=" + encodeURIComponent("Tiền tố mã nạp chỉ gồm 1–10 ký tự chữ cái và số (A-Z, 0-9)"));
    }
  }
  // Cách xác thực webhook SePay: chỉ 2 giá trị hợp lệ — sai là báo lỗi
  // và không lưu gì (cùng kỷ luật validate-trước-khi-lưu như tiền tố).
  if (formData.get("sepay_auth_type") !== null) {
    const rawAuth = String(formData.get("sepay_auth_type") || "").trim().toLowerCase();
    if (rawAuth !== "apikey" && rawAuth !== "hmac") {
      redirect(backSafe + (backSafe.includes("?") ? "&" : "?") + "err=" + encodeURIComponent("Cách xác thực webhook SePay không hợp lệ"));
    }
  }
  const keys = [
    "deposit_min", "deposit_bonus_tiers", "affiliate_percent", "affiliate_withdraw_min", "flash_max_percent",
    "usdt_min", "purchase_payment_expires_minutes",
    "bntpay_enabled", "bntpay_api_key", "bntpay_webhook_secret", "bntpay_api_url", "bntpay_default_network", "bntpay_expires_minutes", "bntpay_payment_method",
    "sepay_secret", "deposit_prefix", "sepay_auth_type", "sepay_api_token",
  ];
  for (const k of keys) {
    const v = formData.get(k);
    if (v === null) continue;
    const val = String(v).trim();
    if (!val && SECRET_KEYS.includes(k)) continue;
    await setSetting(k, k === "deposit_prefix" ? normalizeDepositPrefix(val) : k === "sepay_auth_type" ? normalizeSepayAuthType(val) : settingMoneyValue(k, val));
  }
  // Mạng BntPay là CHIP chọn sẵn (không gõ tay): nhiều checkbox cùng tên —
  // gom lại thành đúng định dạng cũ "TRON,BSC", chỉ nhận mã trong BNTPAY_NETWORKS.
  if (formData.get("bntpay_networks_present") === "1") {
    const { BNTPAY_NETWORKS } = await import("@/lib/bntpay");
    const nets = formData.getAll("bntpay_networks").map(String).filter((n) => (BNTPAY_NETWORKS as readonly string[]).includes(n));
    await setSetting("bntpay_networks", nets.filter((n, i) => nets.indexOf(n) === i).join(","));
  }
  // Tick "thanh toán trực tiếp khi mua hàng" từng cổng: form của cổng nào có
  // field ẩn *_present thì mới ghi (cả khi bỏ tick -> "0"), tránh form cổng
  // này ghi đè tick của cổng khác.
  for (const k of ["direct_bntpay_enabled", "direct_sepay_enabled"]) {
    if (formData.get(`${k}_present`) === "1") {
      await setSetting(k, formData.get(k) === "1" ? "1" : "0");
    }
  }
  // Tick mục đích "Nạp vào ví" (= setting *_enabled của cổng) — cùng cơ
  // chế *_present như tick trực tiếp.
  for (const k of ["bntpay_enabled", "sepay_enabled"]) {
    if (formData.get(`${k}_present`) === "1") {
      await setSetting(k, formData.get(k) === "1" ? "1" : "0");
    }
  }
  await auditAdmin(actor, "settings.update", "setting", "adminSaveMethods", "Lưu cấu hình phương thức nạp/khuyến mãi");
  const backTo = String(formData.get("back") || "/admin/cau-hinh-nap-tien");
  const bt = backTo.startsWith("/admin/") ? backTo : "/admin/cau-hinh-nap-tien";
  redirect(bt + (bt.includes("?") ? "&" : "?") + "msg=" + encodeURIComponent("Đã lưu cấu hình"));
}

/* ---------- Quản lý ngôn ngữ (Admin → Ngôn ngữ) ---------- */
function readMotherLangOverrides(s: Record<string, string>): LangOverrides {
  try {
    return sanitizeOverrides(JSON.parse(s.lang_overrides || "{}"));
  } catch {
    return {};
  }
}
const langDest = (lang: string) => `/admin/ngon-ngu?lang=${encodeURIComponent(lang)}`;

export async function adminSaveLangSettingsAction(formData: FormData) {
  await requireAdmin();
  const enabled = formData.getAll("lang_enabled").map(String);
  const def = String(formData.get("default_lang") || "");
  if (!enabled.length) back("/admin/ngon-ngu", "err", "Phải bật ít nhất một ngôn ngữ");
  if (!LANG_KEYS.includes(def)) back("/admin/ngon-ngu", "err", "Ngôn ngữ mặc định không hợp lệ");
  if (!enabled.includes(def)) back("/admin/ngon-ngu", "err", "Ngôn ngữ mặc định phải nằm trong danh sách đang bật — hãy bật nó hoặc chọn mặc định khác");
  await setSetting("langs_enabled", JSON.stringify(sanitizeEnabled(enabled)));
  await setSetting("default_lang", def);
  done("/admin/ngon-ngu", "Đã lưu cấu hình ngôn ngữ");
}

export async function adminSaveLangOverridesAction(formData: FormData) {
  await requireAdmin();
  const lang = String(formData.get("lang") || "");
  if (!LANG_KEYS.includes(lang) || lang === "vi") back("/admin/ngon-ngu", "err", "Ngôn ngữ không hợp lệ");
  const s = await getSettings();
  const all = readMotherLangOverrides(s);
  const cur: Record<string, string> = { ...(all[lang] || {}) };
  const n = parseInt(String(formData.get("n") || "0")) || 0;
  for (let i = 0; i < n; i++) {
    const key = String(formData.get(`k_${i}`) || "");
    if (!key || !(key in DICT)) continue;
    const val = String(formData.get(`v_${i}`) || "").trim();
    const dictVal = (DICT[key] as unknown as Record<string, string>)?.[lang] || "";
    if (!val || val === dictVal) delete cur[key];
    else cur[key] = val;
  }
  if (Object.keys(cur).length) all[lang] = cur;
  else delete all[lang];
  await setSetting("lang_overrides", JSON.stringify(all));
  redirect(langDest(lang) + "&msg=" + encodeURIComponent("Đã lưu bản dịch tuỳ chỉnh — áp dụng ngay trên toàn bộ website"));
}

export async function adminResetLangOverrideAction(formData: FormData) {
  await requireAdmin();
  const lang = String(formData.get("lang") || "");
  const key = String(formData.get("rk") || "");
  if (!LANG_KEYS.includes(lang) || lang === "vi" || !key) back("/admin/ngon-ngu", "err", "Dữ liệu không hợp lệ");
  const s = await getSettings();
  const all = readMotherLangOverrides(s);
  if (all[lang]) {
    delete all[lang][key];
    if (!Object.keys(all[lang]).length) delete all[lang];
  }
  await setSetting("lang_overrides", JSON.stringify(all));
  redirect(langDest(lang) + "&msg=" + encodeURIComponent("Đã đưa chuỗi về bản dịch gốc"));
}

/* ---------- GĐ2: buộc đăng xuất mọi thiết bị của một tài khoản ---------- */
export async function adminForceLogoutAction(formData: FormData) {
  const actor = await requireAdmin();
  const userId = parseInt(String(formData.get("userId") || "0"));
  if (!userId) back("/admin/nguoi-dung", "err", "Thiếu tài khoản");
  await assertMotherAccount(userId, "/admin/nguoi-dung");
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
    await tx.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  });
  await auditAdmin(actor, "user.force_logout", "user", userId, "Buộc đăng xuất mọi thiết bị (tăng sessionVersion + thu hồi mọi phiên)");
  done(`/admin/nguoi-dung/${userId}`, "Đã đăng xuất tài khoản này khỏi mọi thiết bị");
}
