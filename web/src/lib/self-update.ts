import * as fs from "fs";
import * as path from "path";
import { execFile } from "child_process";
import { prisma } from "@/lib/db";

/** TỰ CẬP NHẬT HỆ THỐNG TỪ GITHUB (luật của Tín 2026-11-15): admin KHÔNG rời
 *  trang — bấm "Kiểm tra cập nhật" để đối chiếu commit đang chạy với nhánh
 *  main trên GitHub ngay trong trang, bấm "Cập nhật ngay" thì tiến trình nền
 *  phía máy chủ (systemd path unit + /usr/local/sbin/bntshop-update.sh) tự
 *  kéo code, build và khởi động lại. Web chỉ làm 2 việc nhẹ: chạy `git fetch`
 *  khi kiểm tra, và ghi file kích hoạt `.update/request` khi cập nhật; trạng
 *  thái tiến trình đọc từ `.update/status.json` do script cập nhật ghi. */

export type UpdateStatus = {
  state: "queued" | "running" | "done" | "error";
  step?: string;
  at?: string;
  message?: string;
  from?: string;
  to?: string;
  by?: string;
};

export type UpdateCheck = {
  at: string;
  local: string;
  remote: string;
  behind: number;
  remoteSubject?: string;
};

const UPDATE_DIR = path.join(process.cwd(), ".update");
export const UPDATE_REQUEST_FILE = path.join(UPDATE_DIR, "request");
const UPDATE_STATUS_FILE = path.join(UPDATE_DIR, "status.json");

export function readUpdateStatus(): UpdateStatus | null {
  try {
    const raw = fs.readFileSync(UPDATE_STATUS_FILE, "utf8");
    const j = JSON.parse(raw);
    if (j && typeof j.state === "string") return j as UpdateStatus;
  } catch { /* chưa từng cập nhật */ }
  return null;
}

export async function readUpdateCheck(): Promise<UpdateCheck | null> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: "update_check_json" } });
    if (!row?.value) return null;
    const j = JSON.parse(row.value);
    if (j && typeof j.behind === "number") return j as UpdateCheck;
  } catch { /* chưa kiểm tra lần nào */ }
  return null;
}

function git(args: string[], timeoutMs = 15000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd: process.cwd(), timeout: timeoutMs, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout).trim());
    });
  });
}

export async function currentCommit(): Promise<{ hash: string; date: string; subject: string } | null> {
  try {
    const out = await git(["log", "-1", "--format=%h|%cI|%s"]);
    const [hash, date, subject] = out.split("|");
    return { hash: hash || "—", date: date || "", subject: subject || "" };
  } catch { return null; }
}

/** Kiểm tra bản mới: fetch origin/main rồi đếm số commit đang thiếu.
 *  Trả lỗi dạng mã ngắn để action dịch sang thông báo thân thiện. */
export async function fetchAndCompare(): Promise<UpdateCheck> {
  try {
    await git(["fetch", "origin", "main"], 60000);
  } catch (e: any) {
    const msg = String(e?.message || e || "");
    if (/permission denied|publickey/i.test(msg)) throw new Error("NO_GITHUB_ACCESS");
    if (/could not resolve|network is unreachable|connection timed out|connection refused/i.test(msg)) throw new Error("NETWORK");
    throw new Error("FETCH_FAILED");
  }
  const local = await git(["rev-parse", "--short", "HEAD"]);
  const remote = await git(["rev-parse", "--short", "origin/main"]);
  const behind = parseInt((await git(["rev-list", "--count", "HEAD..origin/main"]).catch(() => "0")) || "0", 10) || 0;
  const remoteSubject = await git(["log", "-1", "--format=%s", "origin/main"]).catch(() => "");
  return { at: new Date().toISOString(), local, remote, behind, remoteSubject };
}

/** Ghi file kích hoạt cập nhật + trạng thái "đang chờ" để giao diện phản hồi
 *  ngay; script phía máy chủ sẽ ghi đè trạng thái khi bắt đầu chạy. */
export function queueSystemUpdate(byUsername: string): void {
  fs.mkdirSync(UPDATE_DIR, { recursive: true });
  const at = new Date().toISOString();
  fs.writeFileSync(UPDATE_REQUEST_FILE, JSON.stringify({ at, by: byUsername }));
  const status: UpdateStatus = { state: "queued", at, by: byUsername };
  fs.writeFileSync(UPDATE_STATUS_FILE, JSON.stringify(status));
}
