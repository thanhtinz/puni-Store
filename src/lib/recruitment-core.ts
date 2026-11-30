// Lõi THUẦN của tính năng tuyển dụng (Tín lệnh 2026-11-30) — không
// chạm DB/Discord để test độc lập: parse câu trả lời của đơn ứng
// tuyển (answersJson do phía web ghi lúc nộp) + dựng phần tóm tắt
// đơn đăng vào kênh ticket phỏng vấn.

/** Nhãn hiển thị của ticket phỏng vấn (tiêu đề embed + topic record).
 *  Ticket phỏng vấn KHÔNG còn loại riêng: nó là ticket HỖ TRỢ của hệ
 *  ticket — cột DiscordTicket.category lấy khoá "hotro" của panel
 *  (Tín chốt 2026-11-30 18:43 "Cái tuyển dụng là mở ticket hỗ trợ");
 *  khoá lấy từ ticket-core ở recruitment.ts, nhãn này chỉ để nhận diện
 *  buổi phỏng vấn trong topic/tiêu đề. */
export const INTERVIEW_TICKET_LABEL = "Phỏng vấn tuyển dụng";

export interface RecruitmentAnswer {
  key: string;
  label: string;
  value: string;
}

function cleanStr(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** Parse answersJson của RecruitmentApplication — dữ liệu hỏng/không
 *  đúng dạng -> mảng rỗng (fail-soft: tin mở ticket vẫn đăng được,
 *  chỉ thiếu phần trả lời). Mỗi value cắt 1000 ký tự. */
export function parseRecruitmentAnswers(raw: string | null | undefined): RecruitmentAnswer[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: RecruitmentAnswer[] = [];
  for (const item of parsed.slice(0, 30)) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const label = cleanStr(r.label, 120);
    const value = cleanStr(r.value, 1000);
    if (!label && !value) continue;
    out.push({ key: cleanStr(r.key, 60), label: label || cleanStr(r.key, 120) || "—", value });
  }
  return out;
}

/** Các dòng tóm tắt đơn cho tin mở đầu kênh phỏng vấn: tiêu đề bài +
 *  từng cặp "câu hỏi: trả lời". Tổng độ dài được chặn để vừa 1 tin
 *  Discord (embed description tối đa 4096 ký tự — giữ trần 3500). */
export function buildInterviewSummaryLines(postTitle: string, answers: RecruitmentAnswer[]): string[] {
  const lines: string[] = [`**Bài tuyển:** ${cleanStr(postTitle, 200) || "—"}`];
  if (!answers.length) {
    lines.push("_Ứng viên không để lại câu trả lời nào._");
    return lines;
  }
  let total = lines[0].length;
  for (const a of answers) {
    const line = `**${a.label}:** ${a.value || "—"}`;
    if (total + line.length > 3500) {
      lines.push("_…(còn nữa — xem đầy đủ trong Mini App)_");
      break;
    }
    lines.push(line);
    total += line.length;
  }
  return lines;
}
