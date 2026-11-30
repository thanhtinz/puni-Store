// Cooldown trong bộ nhớ theo khoá (userId) — dùng cho các tính năng
// chống spam phía khách (/feedback, Chat AI). Thuần, không phụ thuộc
// Discord/DB để test độc lập. Mất khi bot restart — chấp nhận được vì
// mục đích chỉ là chặn dồn dập ngắn hạn, không phải dữ liệu nghiệp vụ.
export class CooldownMap {
  private readonly last = new Map<string, number>();

  constructor(private readonly windowMs: number) {}

  /** Còn phải chờ bao lâu (ms). 0 = được phép chạy ngay. */
  remainingMs(key: string, now: number = Date.now()): number {
    const at = this.last.get(key);
    if (at === undefined) return 0;
    const left = this.windowMs - (now - at);
    return left > 0 ? left : 0;
  }

  /** Đánh dấu vừa chạy lúc `now`. */
  hit(key: string, now: number = Date.now()): void {
    this.last.set(key, now);
    // Dọn rác cơ hội: tránh map phình vô hạn theo số user.
    if (this.last.size > 5000) {
      for (const [k, at] of this.last) {
        if (now - at >= this.windowMs) this.last.delete(k);
      }
    }
  }
}
