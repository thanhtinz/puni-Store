"use server";

import { requireStudioSession } from "@/lib/studio-dash";
import {
  createFolder, deleteFolder, updateWebhook, checkWebhook, deleteWebhook,
  duplicateDesign, deleteDesign, getDesign, createTemplate, deleteTemplate, useTemplate,
  createDesign, sendToWebhook,
} from "@/lib/studio-store";
import { validateBackup } from "@/lib/studio";
import { writeAudit } from "@/lib/audit";
import { sBack, sStr, rethrowNextSignal } from "./ui";

/** Server actions của Message Studio — mọi action đều qua cổng
 *  OWNER (requireStudioSession) và khoá dữ liệu theo owner trong
 *  store. Kết quả quay về trang qua cầu nối /s/saved kèm msg/err. */

export async function createFolderAction(fd: FormData) {
  const session = await requireStudioSession();
  const name = sStr(fd, "name").slice(0, 120);
  if (!name) sBack("/webhooks", "err", "Tên thư mục không được trống.");
  try {
    await createFolder(session.discordId, name);
  } catch (e) { rethrowNextSignal(e); sBack("/webhooks", "err", "Không tạo được thư mục."); }
  sBack("/webhooks", "msg", "Đã tạo thư mục.");
}

export async function deleteFolderAction(fd: FormData) {
  const session = await requireStudioSession();
  const id = Number(sStr(fd, "id"));
  if (!Number.isInteger(id)) sBack("/webhooks", "err", "Thư mục không hợp lệ.");
  const ok = await deleteFolder(session.discordId, id).catch(() => false);
  sBack("/webhooks", ok ? "msg" : "err", ok ? "Đã xoá thư mục (webhook bên trong được giữ, chỉ bỏ phân nhóm)." : "Không xoá được thư mục.");
}

export async function updateWebhookAction(fd: FormData) {
  const session = await requireStudioSession();
  const id = Number(sStr(fd, "id"));
  if (!Number.isInteger(id)) sBack("/webhooks", "err", "Webhook không hợp lệ.");
  const folderRaw = sStr(fd, "folderId");
  const ok = await updateWebhook(session.discordId, id, {
    name: sStr(fd, "name"),
    note: sStr(fd, "note"),
    folderId: folderRaw === "" ? null : Number(folderRaw),
  }).catch(() => false);
  sBack("/webhooks", ok ? "msg" : "err", ok ? "Đã lưu thay đổi webhook." : "Không lưu được webhook.");
}

export async function checkWebhookAction(fd: FormData) {
  const session = await requireStudioSession();
  const id = Number(sStr(fd, "id"));
  if (!Number.isInteger(id)) sBack("/webhooks", "err", "Webhook không hợp lệ.");
  const r = await checkWebhook(session.discordId, id).catch(() => ({ ok: false, error: "Lỗi khi kiểm tra." } as const));
  sBack("/webhooks", r.ok ? "msg" : "err", r.ok ? "Webhook đang hoạt động tốt." : `Kiểm tra thất bại: ${r.error}`);
}

export async function deleteWebhookAction(fd: FormData) {
  const session = await requireStudioSession();
  const id = Number(sStr(fd, "id"));
  if (!Number.isInteger(id) || sStr(fd, "confirm") !== "1") sBack("/webhooks", "err", "Chưa xác nhận xoá webhook.");
  const ok = await deleteWebhook(session.discordId, id).catch(() => false);
  sBack("/webhooks", ok ? "msg" : "err", ok ? "Đã xoá webhook khỏi Studio (webhook phía Discord không bị xoá)." : "Không xoá được webhook.");
}

export async function testWebhookAction(fd: FormData) {
  const session = await requireStudioSession();
  const id = Number(sStr(fd, "id"));
  if (!Number.isInteger(id)) sBack("/webhooks", "err", "Webhook không hợp lệ.");
  const payload = {
    messages: [{
      content: "Tin nhắn kiểm tra từ **Discord Message Studio** — webhook hoạt động tốt.",
      allowed_mentions: { parse: [] },
    }],
  };
  const r = await sendToWebhook(session.discordId, id, payload, null).catch(() => ({ ok: false, error: "Lỗi khi gửi." } as const));
  sBack("/webhooks", r.ok ? "msg" : "err", r.ok ? "Đã gửi tin kiểm tra vào kênh của webhook." : `Gửi kiểm tra thất bại: ${r.error}`);
}

export async function duplicateDesignAction(fd: FormData) {
  const session = await requireStudioSession();
  const id = Number(sStr(fd, "id"));
  if (!Number.isInteger(id)) sBack("/designs", "err", "Thiết kế không hợp lệ.");
  const d = await duplicateDesign(session.discordId, id).catch(() => null);
  sBack("/designs", d ? "msg" : "err", d ? "Đã nhân bản thiết kế." : "Không nhân bản được thiết kế.");
}

export async function deleteDesignAction(fd: FormData) {
  const session = await requireStudioSession();
  const id = Number(sStr(fd, "id"));
  if (!Number.isInteger(id) || sStr(fd, "confirm") !== "1") sBack("/designs", "err", "Chưa xác nhận xoá thiết kế.");
  const ok = await deleteDesign(session.discordId, id).catch(() => false);
  sBack("/designs", ok ? "msg" : "err", ok ? "Đã xoá thiết kế." : "Không xoá được thiết kế.");
}

export async function designToTemplateAction(fd: FormData) {
  const session = await requireStudioSession();
  const id = Number(sStr(fd, "id"));
  if (!Number.isInteger(id)) sBack("/designs", "err", "Thiết kế không hợp lệ.");
  const d = await getDesign(session.discordId, id).catch(() => null);
  if (!d) sBack("/designs", "err", "Không tìm thấy thiết kế.");
  const tags = sStr(fd, "tags").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20);
  await createTemplate(session.discordId, {
    name: sStr(fd, "name") || d!.title,
    description: sStr(fd, "description"),
    tags,
    payload: d!.payload,
  }).catch(() => null);
  sBack("/templates", "msg", "Đã lưu thiết kế thành template.");
}

export async function useTemplateAction(fd: FormData) {
  const session = await requireStudioSession();
  const id = Number(sStr(fd, "id"));
  if (!Number.isInteger(id)) sBack("/templates", "err", "Template không hợp lệ.");
  const d = await useTemplate(session.discordId, id).catch(() => null);
  if (!d) sBack("/templates", "err", "Không dùng được template này.");
  sBack(`/?design=${d!.id}`, "msg", "Đã tạo thiết kế mới từ template (template gốc không đổi).");
}

export async function deleteTemplateAction(fd: FormData) {
  const session = await requireStudioSession();
  const id = Number(sStr(fd, "id"));
  if (!Number.isInteger(id) || sStr(fd, "confirm") !== "1") sBack("/templates", "err", "Chưa xác nhận xoá template.");
  const ok = await deleteTemplate(session.discordId, id).catch(() => false);
  sBack("/templates", ok ? "msg" : "err", ok ? "Đã xoá template." : "Không xoá được template.");
}

export async function importBackupAction(fd: FormData) {
  const session = await requireStudioSession();
  const raw = sStr(fd, "backup");
  let parsed: any = null;
  try { parsed = JSON.parse(raw); } catch { sBack("/designs", "err", "Nội dung backup không phải JSON hợp lệ."); }
  const v = validateBackup(parsed);
  if (!v.ok || !v.backup) {
    sBack("/designs", "err", `Backup không hợp lệ: ${v.errors.slice(0, 3).map((e) => `${e.path} ${e.message}`).join(" · ")}`);
  }
  let n = 0;
  for (const d of v.backup!.designs) { await createDesign(session.discordId, d.title, d.payload); n++; }
  for (const t of v.backup!.templates) {
    await createTemplate(session.discordId, { name: t.name, description: t.description, tags: t.tags, payload: t.payload });
    n++;
  }
  // Dấu vết tổng kết cho lượt nhập (audit 2026-11-29, S2) — từng mục
  // đã có dòng studio.design/template.create riêng trong store.
  await writeAudit({
    actorId: null, actorName: `discord:${session.discordId}`, role: "STUDIO_OWNER",
    action: "studio.backup.import", targetType: "studio_backup", targetId: null,
    detail: `Nhập backup: ${v.backup!.designs.length} thiết kế + ${v.backup!.templates.length} template.`,
  });
  sBack("/designs", "msg", `Đã nhập backup: ${v.backup!.designs.length} thiết kế + ${v.backup!.templates.length} template (${n} mục).`);
}
