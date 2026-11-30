// Nạp cấu hình STOCK SALE vào DB puni_store — nạp thẳng bằng file
// JSON (như ticket đợt 4: KHÔNG có trang cấu hình). Bot chỉ đọc.
//   Chạy: npx tsx scripts/seed-stock-config.ts <file.json>
// Mẫu file JSON:
// {
//   "roleRestrict": true,                    // chỉ role trong rule mới được pick
//   "globalRoleQuotas": [                    // rule role CHUNG (áp mọi campaign)
//     { "roleId": "150...", "roleName": "VIP", "weeklyLimit": 2, "priority": 10 }
//   ],
//   "campaign": {
//     "id": null,                            // có id = cập nhật campaign đó; null = tạo mới
//     "name": "Stock Sale ...",
//     "description": "...",
//     "guildId": "1505404647924564091",
//     "variantId": "<id gói trong Mini App>",
//     "originalPriceVnd": 100000,
//     "discountPriceVnd": 50000,
//     "totalStock": 20,
//     "maxPerUser": 1,                       // trần cho user không có rule role; null = không giới hạn
//     "startsAt": "2026-12-01T00:00:00+07:00",
//     "endsAt": "2026-12-07T23:59:59+07:00",
//     "status": "ACTIVE",                    // DRAFT | ACTIVE | PAUSED | CANCELLED
//     "boardChannelId": "150...",            // kênh đăng board Stock V2
//     "createdBy": "seed"
//   }
// }
// GHI CHÚ: engine (như bản cũ) CHỈ đọc rule role CHUNG
// (campaignId NULL) — không có rule riêng theo campaign.
// LƯU Ý chốt C-3: trần pick theo role LUÔN là 1 — script ghi
// maxPerUser=1 cho mọi rule role bất kể file ghi gì.
import fs from "node:fs";
import { disconnectPrisma, requirePrisma } from "../src/lib/db";
import { setSetting } from "../src/lib/settings";
import { STOCK_ROLE_RESTRICT_KEY } from "../src/lib/stock-sale";

type RoleRuleJson = {
  roleId: string;
  roleName?: string;
  weeklyLimit?: number | null;
  priority?: number;
};

type SeedJson = {
  roleRestrict?: boolean;
  globalRoleQuotas?: RoleRuleJson[];
  campaign?: {
    id?: string | null;
    name: string;
    description?: string;
    guildId: string;
    variantId: string;
    originalPriceVnd: number;
    discountPriceVnd: number;
    totalStock: number;
    maxPerUser?: number | null;
    startsAt: string;
    endsAt: string;
    status?: string;
    boardChannelId?: string;
    createdBy?: string;
  };
};

function ruleData(r: RoleRuleJson) {
  return {
    roleId: String(r.roleId),
    roleName: r.roleName ?? null,
    weeklyLimit: r.weeklyLimit ?? null,
    maxPerUser: 1, // chốt C-3: trần theo role luôn = 1
    priority: r.priority ?? 0,
  };
}

async function main(): Promise<void> {
  const file = process.argv[2];
  if (!file) {
    console.error("Thiếu đường dẫn file JSON. Mẫu cấu trúc xem comment đầu file này.");
    process.exit(1);
  }
  const cfg = JSON.parse(fs.readFileSync(file, "utf8")) as SeedJson;
  const db = requirePrisma();

  if (typeof cfg.roleRestrict === "boolean") {
    await setSetting(STOCK_ROLE_RESTRICT_KEY, cfg.roleRestrict ? "1" : "0");
    console.log(`stock_role_restrict = ${cfg.roleRestrict ? "1" : "0"}`);
  }

  if (cfg.globalRoleQuotas) {
    await db.stockRoleQuota.deleteMany({ where: { campaignId: null } });
    for (const r of cfg.globalRoleQuotas) {
      await db.stockRoleQuota.create({ data: { campaignId: null, ...ruleData(r) } });
    }
    console.log(`Đã thay ${cfg.globalRoleQuotas.length} rule role CHUNG`);
  }

  if (cfg.campaign) {
    const c = cfg.campaign;
    const variant = await db.variant.findUnique({
      where: { id: c.variantId },
      include: { product: true },
    });
    if (!variant) throw new Error(`Không tìm thấy variant ${c.variantId} — tạo sản phẩm/gói trong Mini App trước.`);
    const startsAt = new Date(c.startsAt);
    const endsAt = new Date(c.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
      throw new Error("startsAt/endsAt không hợp lệ (endsAt phải sau startsAt).");
    }
    const data = {
      name: c.name,
      description: c.description ?? null,
      guildId: c.guildId,
      variantId: variant.id,
      productName: variant.product.name,
      variantName: variant.name,
      originalPriceVnd: BigInt(c.originalPriceVnd),
      discountPriceVnd: BigInt(c.discountPriceVnd),
      totalStock: c.totalStock,
      maxPerUser: c.maxPerUser ?? null,
      startsAt,
      endsAt,
      status: c.status ?? "DRAFT",
      boardChannelId: c.boardChannelId ?? null,
      createdBy: c.createdBy ?? "seed",
    };
    let campaignId: string;
    if (c.id) {
      const existing = await db.stockCampaign.findUnique({ where: { id: c.id } });
      if (!existing) throw new Error(`Không tìm thấy campaign ${c.id} để cập nhật.`);
      // Cập nhật KHÔNG đụng availableStock (số đã bán là sự thật vận hành).
      const { totalStock: _ts, ...rest } = data;
      await db.stockCampaign.update({ where: { id: c.id }, data: rest });
      campaignId = c.id;
      console.log(`Đã cập nhật campaign ${campaignId} (giữ nguyên availableStock=${existing.availableStock})`);
    } else {
      const created = await db.stockCampaign.create({
        data: { ...data, availableStock: c.totalStock },
      });
      campaignId = created.id;
      console.log(`Đã tạo campaign ${campaignId} — phát hành ${c.totalStock}`);
    }
  }

  await disconnectPrisma();
  console.log("Nạp cấu hình Stock Sale xong.");
}

void main();
