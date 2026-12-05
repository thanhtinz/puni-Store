"use server";
import { getPuniRawSetting, setPuniRawSetting } from "@/lib/puni-store-db";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { parseStickies, parseStickyColor, type StickyEntry } from "@/lib/discord-sticky";
import { dashBack, dashStr } from "../ui";

const PAGE = "/tinklh/sticky";

/** Tạo/sửa sticky cho một kênh: ghi đúng khoá `discord_stickies`
 *  trong bảng Setting của DB BOT (puni_store) — nơi duy nhất bot
 *  đọc (sửa 2026-12-01: trước đây ghi vào Setting của DB web nên
 *  bot không bao giờ thấy). Bot áp dụng ở lần ghim kế tiếp. Giữ nguyên
 *  msgId của sticky cũ khi sửa để bot sửa đúng tin đang ghim. Chỉ ghi
 *  phần của THỂ LOẠI ĐANG CHỌN; phần của thể loại còn lại giữ nguyên
 *  giá trị cũ (bot chọn phần theo kind nên entry có cả hai phần vẫn
 *  đọc đúng — chuyển loại qua lại không mất dữ liệu đã soạn). */
export async function saveStickyAction(formData: FormData) {
  const session = await requireDashSession();
  const channelId = dashStr(formData, "channel_id").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(channelId)) dashBack(PAGE, "err", "ID kênh chưa đúng định dạng số Discord.");
  const kind = dashStr(formData, "kind") === "embed" ? "embed" : "message";

  const map = parseStickies(await getPuniRawSetting("discord_stickies"));
  const prev = map[channelId];
  const entry: StickyEntry = { kind, msgId: prev?.msgId || "" };

  if (kind === "message") {
    const content = dashStr(formData, "content");
    if (!content) dashBack(PAGE, "err", "Nội dung sticky không được để trống.");
    entry.content = content.slice(0, 1000);
    if (prev?.embed) entry.embed = prev.embed;
  } else {
    const title = dashStr(formData, "embed_title");
    const description = dashStr(formData, "embed_description");
    if (!title || !description) dashBack(PAGE, "err", "Sticky dạng embed cần có tiêu đề và nội dung.");
    const colorRaw = dashStr(formData, "embed_color");
    const color = colorRaw ? parseStickyColor(colorRaw) : null;
    if (colorRaw && color === null) dashBack(PAGE, "err", "Màu embed phải là mã hex dạng #rrggbb.");
    const image = dashStr(formData, "embed_image");
    if (image && !/^https:\/\/\S+$/i.test(image)) dashBack(PAGE, "err", "Ảnh embed phải là URL https.");
    entry.embed = {
      title: title.slice(0, 256),
      description: description.slice(0, 4000),
      ...(color !== null ? { color } : {}),
      ...(image ? { image: image.slice(0, 600) } : {}),
      ...(dashStr(formData, "embed_footer") ? { footer: dashStr(formData, "embed_footer").slice(0, 200) } : {}),
    };
    if (prev?.content) entry.content = prev.content;
  }

  map[channelId] = entry;
  await setPuniRawSetting("discord_stickies", JSON.stringify(map));
  await dashAudit(session, "dash.sticky.save", "channel", channelId, `${prev ? "Sửa" : "Tạo"} sticky (${kind}) cho kênh ${channelId}`);
  dashBack(PAGE, "msg", `Đã lưu sticky cho kênh ${channelId}. Bot sẽ ghim/áp dụng khi có tin nhắn mới trong kênh.`);
}

/** Xoá sticky của một kênh: bot ngừng ghim lại từ lần kế tiếp (tin
 *  sticky cũ đã đăng trong kênh không tự biến mất). */
export async function deleteStickyAction(formData: FormData) {
  const session = await requireDashSession();
  const channelId = dashStr(formData, "channel_id").replace(/\D/g, "");
  const map = parseStickies(await getPuniRawSetting("discord_stickies"));
  if (!map[channelId]) dashBack(PAGE, "err", "Kênh này không có sticky.");
  delete map[channelId];
  await setPuniRawSetting("discord_stickies", JSON.stringify(map));
  await dashAudit(session, "dash.sticky.delete", "channel", channelId, `Xoá sticky của kênh ${channelId}`);
  dashBack(PAGE, "msg", `Đã xoá sticky của kênh ${channelId}.`);
}
