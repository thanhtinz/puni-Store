// Đăng giá lên Discord — PHÍA BOT ĐĂNG KÊNH (Tín lệnh 2026-12-04
// 11:04 + chỉnh 11:08 + mẫu bố cục 11:11): poller nhặt
// PricePostJob (phía web ghi khi chủ shop bấm "Đăng Discord" ở
// /tinklh và chọn kênh) và đăng 1 tin COMPONENTS V2 vào kênh đã
// chọn — bố cục đúng mẫu Tín gửi (xem buildPricePostComponents).
// KHÔNG dùng embed cổ điển; tin gửi kèm cờ IS_COMPONENTS_V2 như
// panel ticket V2 đang chạy.
// Idempotent: job DONE bỏ qua; payload hỏng -> FAILED lỗi rõ;
// thiếu quyền Xem/Đăng ở kênh đích -> FAILED lỗi rõ (web đã kiểm
// quyền trước bằng REST, đây là lớp chặn thứ hai ở chính bot);
// lỗi tạm thời -> FAILED + backoff thử lại như các poller khác.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
  type Client,
  type TextChannel,
} from "discord.js";
import { requirePrisma, type DbClient } from "./db";
import {
  applyFlashToPricePostPayload,
  buildPricePostView,
  parsePricePostPayload,
  type PricePostFlashDeal,
  type PricePostView,
} from "./price-post-core";
import { fetchActiveFlashSale, fetchWebProductVariantPrices } from "./web-catalog";
import { flashAppliesToProduct } from "./flash-core";
import { error as logError, log, warn } from "./logger";

const SCOPE = "price-post";

interface PricePostJobRow {
  id: string;
  kind: string;
  productRef: string;
  channelId: string;
  payload: string;
  status: string;
  attempts: number;
}

interface PricePostDeps {
  /** Kiểm tra bot có quyền Xem kênh + Đăng tin ở kênh đích; thiếu
   *  -> throw Error với câu lỗi rõ để chốt vào job. */
  assertCanPost: (channelId: string) => Promise<void>;
  /** Đăng tin V2 vào kênh, trả messageId. */
  sendPost: (channelId: string, view: PricePostView) => Promise<{ messageId: string }>;
  /** Tra đợt Flash Sale đang áp cho sản phẩm của job (đọc DB
   *  web); null = không có flash. Tuỳ chọn — test truyền giả,
   *  poller thật dùng bản đọc DB web. Lỗi tra -> coi như không
   *  có flash, tin vẫn đăng giá gốc (fail-soft). */
  fetchFlashDeal?: (job: PricePostJobRow) => Promise<PricePostFlashDeal | null>;
}

/** Lắp tin Components V2 từ view thuần — ĐÚNG mẫu bố cục Tín gửi
 *  (11:11): Container(accent) [ Section(tên + giá, thumbnail =
 *  ICON sản phẩm) -> khối "Gói bao gồm" quote -> mô tả -> Media
 *  Gallery BÌA LỚN ] + ActionRow NGOÀI container chứa đúng 1 nút
 *  link "Mua Hàng". Sản phẩm thiếu icon -> section thay bằng 2
 *  TextDisplay thường; thiếu bìa -> bỏ Media Gallery; tin vẫn
 *  đăng được. */
export function buildPricePostComponents(
  view: PricePostView,
): [ContainerBuilder, ActionRowBuilder<ButtonBuilder>] {
  const gap = () => new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Large);
  const container = new ContainerBuilder().setAccentColor(view.accentColor);
  if (view.iconUrl) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(view.nameText),
          new TextDisplayBuilder().setContent(view.priceText),
        )
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(view.iconUrl)),
    );
  } else {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(view.nameText),
      new TextDisplayBuilder().setContent(view.priceText),
    );
  }
  if (view.benefitsText) {
    container
      .addSeparatorComponents(gap())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(view.benefitsText));
  }
  if (view.bodyText) {
    container
      .addSeparatorComponents(gap())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(view.bodyText));
  }
  if (view.imageUrl) {
    container
      .addSeparatorComponents(gap())
      .addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(view.imageUrl)),
      );
  }
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel(view.buttonLabel)
      .setEmoji(view.buttonEmoji)
      .setURL(view.buttonUrl),
  );
  return [container, row];
}

/** Xử lý 1 job đăng giá. Throw -> tầng quét đánh FAILED + backoff. */
export async function processOnePricePostJob(
  db: DbClient,
  job: PricePostJobRow,
  deps: PricePostDeps,
): Promise<void> {
  if (job.status === "DONE") return;
  const payload = parsePricePostPayload(job.payload);
  if (!payload) {
    throw new Error(`Payload đăng giá hỏng (job ${job.id}, kind ${job.kind}, ref ${job.productRef}) — web ghi sai dữ kiện, cần kiểm tra lại phía web.`);
  }
  await deps.assertCanPost(job.channelId);
  // FLASH SALE: payload phía web ghi giá GỐC — nếu sản phẩm đang
  // có đợt flash ở DB web thì viết lại dòng giá thành giá đã
  // giảm + ghi chú đợt (đúng cơ chế web, bot chỉ đọc). Lỗi tra
  // flash -> đăng giá gốc như cũ, không chặn tin.
  let effectivePayload = payload;
  if (deps.fetchFlashDeal) {
    const deal = await deps.fetchFlashDeal(job).catch((e) => {
      warn(SCOPE, `Tra Flash Sale cho job đăng giá ${job.id} lỗi (đăng giá gốc): ${e instanceof Error ? e.message : String(e)}`);
      return null;
    });
    if (deal) effectivePayload = applyFlashToPricePostPayload(payload, deal);
  }
  const view = buildPricePostView(effectivePayload);
  const sent = await deps.sendPost(job.channelId, view);
  await db.pricePostJob.update({
    where: { id: job.id },
    data: { status: "DONE", messageId: sent.messageId, lastError: null },
  });
  log(SCOPE, `Đã đăng giá "${payload.title}" (${job.kind}/${job.productRef}) vào kênh ${job.channelId} (tin ${sent.messageId})`);
}

let pricePostJobBusy = false;

export async function processPricePostJobs(client: Client): Promise<void> {
  if (pricePostJobBusy) return;
  pricePostJobBusy = true;
  try {
    const db = requirePrisma();
    const jobs = await db.pricePostJob.findMany({
      where: {
        status: { in: ["PENDING", "FAILED"] },
        OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: new Date() } }],
      },
      orderBy: { createdAt: "asc" },
      take: 3,
    });
    const fetchPostChannel = async (channelId: string): Promise<TextChannel> => {
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased() || channel.isDMBased()) {
        throw new Error(`Kênh đích ${channelId} không hợp lệ hoặc bot không xem được`);
      }
      return channel as TextChannel;
    };
    const deps: PricePostDeps = {
      assertCanPost: async (channelId) => {
        const channel = await fetchPostChannel(channelId);
        const me = client.user;
        if (!me) throw new Error("Bot chưa sẵn sàng (chưa đăng nhập xong)");
        const perms = channel.permissionsFor(me);
        if (!perms || !perms.has(PermissionFlagsBits.ViewChannel)) {
          throw new Error(`Bot không có quyền XEM kênh ${channelId} — cấp quyền cho bot ở kênh đó rồi đăng lại.`);
        }
        if (!perms.has(PermissionFlagsBits.SendMessages)) {
          throw new Error(`Bot không có quyền ĐĂNG TIN ở kênh ${channelId} — cấp quyền cho bot ở kênh đó rồi đăng lại.`);
        }
      },
      sendPost: async (channelId, view) => {
        const channel = await fetchPostChannel(channelId);
        const sent = await channel.send({
          components: buildPricePostComponents(view),
          flags: MessageFlags.IsComponentsV2,
          allowedMentions: { parse: [] },
        });
        return { messageId: sent.id };
      },
      // Flash Sale chỉ gắn cho tin PREMIUM có productRef là id số
      // của DB web. BOOST có đường giá riêng (flash không áp);
      // DECOR đăng theo dải giá cả bộ sưu tập — không viết lại
      // được theo từng sản phẩm nên giữ nguyên payload.
      fetchFlashDeal: async (job) => {
        if (job.kind !== "PREMIUM_WEB" && job.kind !== "PREMIUM_BOT") return null;
        const productId = Math.floor(Number(job.productRef)) || 0;
        if (productId <= 0) return null;
        const [deal, variantPrices] = await Promise.all([
          fetchActiveFlashSale().catch(() => null),
          fetchWebProductVariantPrices(productId).catch(() => null),
        ]);
        if (!deal || !variantPrices || !variantPrices.length) return null;
        if (!flashAppliesToProduct(deal.productIds, productId)) return null;
        return { percent: deal.percent, saleName: deal.name, endsAt: deal.endsAt, variantPrices };
      },
    };
    for (const job of jobs) {
      try {
        await processOnePricePostJob(db, job, deps);
      } catch (e) {
        const attempts = job.attempts + 1;
        const backoff = Math.min(30 * 60_000, 30_000 * 2 ** Math.min(6, attempts));
        await db.pricePostJob
          .update({
            where: { id: job.id },
            data: {
              status: "FAILED",
              attempts,
              lastError: e instanceof Error ? e.message.slice(0, 500) : String(e).slice(0, 500),
              nextRetryAt: new Date(Date.now() + backoff),
            },
          })
          .catch(() => {});
        logError(SCOPE, `Job đăng giá ${job.id} lỗi (thử lại sau backoff)`, e);
      }
    }
  } catch (e) {
    logError(SCOPE, "Quét job đăng giá lỗi", e);
  } finally {
    pricePostJobBusy = false;
  }
}

let pricePostPollerStarted = false;

export function startPricePostPoller(client: Client): void {
  if (pricePostPollerStarted) return;
  pricePostPollerStarted = true;
  const tick = async () => {
    await processPricePostJobs(client).catch((e) => logError(SCOPE, "Vòng job đăng giá lỗi", e));
  };
  setTimeout(() => void tick(), 13000);
  setInterval(() => void tick(), 30000);
  log(SCOPE, "Poller đăng giá Discord đã chạy (job PricePostJob mỗi 30s)");
}
