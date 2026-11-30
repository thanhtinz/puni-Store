import * as crypto from "crypto";
import { getEncKey } from "./env";

// Mã hoá AES-256-GCM cho dữ liệu nhạy cảm lưu trong DB của Puni Store
// (dữ liệu stock, token boost, URL webhook...). Định dạng: v1.<iv b64>.<tag b64>.<cipher b64>
const PREFIX = "v1.";

export function encryptSecret(plain: string): string {
  const key = getEncKey();
  if (!key) throw new Error("APP_ENC_KEY chưa cấu hình hoặc không phải khoá 32 byte — không thể mã hoá");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + [iv.toString("base64"), tag.toString("base64"), enc.toString("base64")].join(".");
}

export function decryptSecret(payload: string): string {
  const key = getEncKey();
  if (!key) throw new Error("APP_ENC_KEY chưa cấu hình hoặc không phải khoá 32 byte — không thể giải mã");
  if (!payload.startsWith(PREFIX)) throw new Error("Dữ liệu mã hoá không đúng định dạng v1");
  const parts = payload.slice(PREFIX.length).split(".");
  if (parts.length !== 3) throw new Error("Dữ liệu mã hoá hỏng (thiếu iv/tag/cipher)");
  const iv = Buffer.from(parts[0], "base64");
  const tag = Buffer.from(parts[1], "base64");
  const data = Buffer.from(parts[2], "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export function isEncrypted(payload: string): boolean {
  return typeof payload === "string" && payload.startsWith(PREFIX);
}
