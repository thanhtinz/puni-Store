"use server";
import { getSettings, setSetting } from "@/lib/settings";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { boardTplFromForm, boardTplSettingKey, boardTplIsEmpty, parseBoardTpl, serializeBoardTpl, type BoardTpl } from "@/lib/discord-board-tpl";
import { boardHomePath } from "./boards-data";
import { dashBack, dashStr } from "../ui";

const PAGE = "/tinklh/boards";

/** Ép bot đồng bộ lại một board NGAY (sửa embed tại chỗ theo luật gửi
 *  lại hiện hành — không đăng tin mới): dùng đúng cơ chế admin đang
 *  dùng (đóng dấu resend / xoá hash đã lưu). */
export async function forceBoardResync(boardKey: string): Promise<void> {
  const now = String(Date.now());
  if (boardKey === "rank") {
    await setSetting("discord_rank_hash", "");
  }
}

export async function resendBoardAction(formData: FormData) {
  const session = await requireDashSession();
  const key = dashStr(formData, "board");
  if (!key || key === "coupon") dashBack(PAGE, "err", "Board này không có thao tác gửi lại.");
  await forceBoardResync(key);
  await dashAudit(session, "dash.board.resend", "board", key, `Yêu cầu bot gửi lại board ${key} (sửa tại chỗ)`);
  // Quay về trang Embed / Board.
  dashBack(boardHomePath(key), "msg", "Đã gửi yêu cầu — bot sẽ sửa embed tại chỗ trong ít giây.");
}

/** Lưu MẪU GHI ĐÈ của một board rồi ép đồng bộ ngay để bot sửa thẳng
 *  vào tin đang có. Ghi AuditLog chi tiết các trường thay đổi. */
export async function saveBoardTplAction(formData: FormData) {
  const session = await requireDashSession();
  const key = dashStr(formData, "board");
  if (!key || key === "coupon") dashBack(PAGE, "err", "Board không hợp lệ.");
  let tpl: BoardTpl;
  try {
    tpl = boardTplFromForm((k) => dashStr(formData, k));
  } catch (e: any) {
    dashBack(`${PAGE}/${key}`, "err", e?.message || "Dữ liệu mẫu chưa hợp lệ.");
  }
  const s = await getSettings();
  const settingKey = boardTplSettingKey(key);
  const before = parseBoardTpl(s[settingKey]);
  const changed: string[] = [];
  const fields: (keyof BoardTpl)[] = ["title", "description", "color", "image", "footer"];
  for (const f of fields) {
    if (JSON.stringify(before[f]) !== JSON.stringify(tpl![f])) changed.push(f);
  }
  await setSetting(settingKey, boardTplIsEmpty(tpl!) ? "" : serializeBoardTpl(tpl!));
  await forceBoardResync(key);
  await dashAudit(
    session,
    "dash.board_tpl",
    "board",
    key,
    boardTplIsEmpty(tpl!)
      ? `Xoá mẫu ghi đè của board ${key} (về mẫu gốc)`
      : `Sửa mẫu ghi đè board ${key} — trường đổi: ${changed.join(", ") || "(không đổi)"}`,
  );
  dashBack(`${PAGE}/${key}`, "msg", "Đã lưu mẫu — bot đang sửa thẳng vào tin board đang có.");
}

/** Xoá mẫu ghi đè (về mẫu gốc trong code) + ép đồng bộ lại. */
export async function clearBoardTplAction(formData: FormData) {
  const session = await requireDashSession();
  const key = dashStr(formData, "board");
  if (!key || key === "coupon") dashBack(PAGE, "err", "Board không hợp lệ.");
  await setSetting(boardTplSettingKey(key), "");
  await forceBoardResync(key);
  await dashAudit(session, "dash.board_tpl.clear", "board", key, `Xoá mẫu ghi đè của board ${key} (về mẫu gốc)`);
  dashBack(`${PAGE}/${key}`, "msg", "Đã xoá mẫu ghi đè — board trở về mẫu gốc.");
}
