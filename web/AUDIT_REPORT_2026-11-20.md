# BNT Shop — Báo cáo đánh giá kỹ thuật & bảo mật

- Ngày đánh giá: 2026-11-20
- Repository: thanhtinz/bntshop, nhánh main (repository private)
- Phạm vi: mã nguồn và cấu hình có thể đọc qua GitHub; README, package manifest, Prisma schema, middleware, Docker, deploy, CI và các báo cáo audit cũ.
- Phương pháp: rà soát tĩnh. Không phải pentest; không chạy production, không truy cập database/provider production.

## 1. Kết luận điều hành

BNT Shop là nền tảng bán sản phẩm số với các luồng nghiệp vụ phức tạp: ví nội bộ, nạp tiền, thanh toán trực tiếp, provider API, giao hàng tự động/thủ công, hoàn tiền, khuyến mãi, affiliate, bot và API tích hợp. Stack chính: Next.js 15 App Router, React 19, TypeScript, Prisma 5, PostgreSQL; triển khai VPS qua Node.js, Caddy, systemd và cron.

**Đánh giá tổng thể: nền tảng có mức độ hardening khá tốt, có đầu tư đáng kể vào toàn vẹn giao dịch, webhook, phục hồi đơn hàng và bảo vệ bí mật.** Điểm mạnh là CI dùng PostgreSQL thật, có nhiều bài test nghiệp vụ/concurrency, Gitleaks quét lịch sử và có ba tài liệu audit chuyên biệt.

Đợt rà soát này ghi nhận 2 vấn đề cấu hình/quy trình cần cải thiện và 1 điểm chuẩn hóa developer experience. Chưa có cơ sở để tuyên bố hệ thống đã được pentest hoặc an toàn tuyệt đối.

## 2. Kiến trúc và công nghệ

| Lớp | Thành phần | Bằng chứng |
|---|---|---|
| Frontend/backend | Next.js 15, React 19 | package.json, src/app |
| Ngôn ngữ | TypeScript | tsconfig.json, src/, bot/ |
| UI | Tailwind CSS 3 | tailwind.config.ts |
| Database/ORM | PostgreSQL, Prisma 5.22 | docker-compose.yml, prisma/schema.prisma |
| Auth | Jose, Argon2, bcryptjs, WebAuthn | package.json, src/lib |
| Bot | discord.js, grammY | package.json, bot/index.ts |
| Thanh toán/tích hợp | SePay, Stripe, PayPal, BNT Pay, provider drivers | README, API routes, src/lib |
| Deploy | Node.js 24, Caddy, systemd, cron | deploy/README.md |
| CI/security | GitHub Actions, Gitleaks | .github/workflows |

Kiến trúc hiện là Next.js monolith với PostgreSQL dùng chung; bot có entrypoint riêng. Các tích hợp ngoài được chia theo module/driver. Luồng trọng yếu gồm tạo đơn, thu tiền, gọi provider, lưu mã giao hàng, đồng bộ webhook/cron, đối soát và hoàn tiền.

## 3. Điểm mạnh đã xác minh

### Bảo mật
- Có APP_ENC_KEY dùng AES-256-GCM cho bí mật lưu trong database; thiếu key thì từ chối lưu thay vì lưu plaintext.
- AUTH_SECRET được yêu cầu cấu hình; audit cũ ghi nhận đã bỏ JWT secret dự phòng hardcode và bổ sung sessionVersion.
- Middleware cấp CSP nonce theo request; có HSTS, nosniff, X-Frame-Options, Referrer-Policy và Permissions-Policy.
- Có 2FA/passkey và step-up cho thao tác quản trị nhạy cảm.
- Gitleaks chạy trên push/PR và checkout toàn bộ lịch sử.
- Seed production được tách khỏi seed local; VPS dùng /setup để tạo admin đầu tiên, không tạo sẵn mật khẩu demo.

### Toàn vẹn tiền và đơn hàng
Các audit trước ghi nhận đã xử lý những nhóm lỗi nghiêm trọng: cập nhật số dư không nguyên tử, claim tồn kho, duyệt nạp trùng, hoàn tiền lặp, cron fail-open và recovery đơn sau khi tiến trình chết. Code hiện có các module wallet, purchase, refund-ledger, fzr-orders và fzr-sync cùng nhiều test race/concurrency.

Logic fulfillment phân biệt provider có idempotency và không có idempotency. Trường hợp không xác định provider đã nhận đơn hay chưa được gắn cờ đối soát thay vì tự động mua lại thiếu an toàn.

### CI và vận hành
- CI dùng PostgreSQL service thật, npm ci, tạo schema, seed, build và chạy danh sách lớn test nghiệp vụ.
- Có test cho race condition, webhook, SePay, FZR, thanh toán trực tiếp, hoàn tiền, auth, passkey và phân quyền.
- Có script backup PostgreSQL, giới hạn quyền file backup và giữ 7 bản gần nhất.
- Có hướng dẫn cài đặt/cập nhật, xem log, restart và backup VPS.

## 4. Findings của đợt này

### [P2] Dockerfile dùng Node 20 trong khi runtime được công bố là Node 24

- Vị trí: Dockerfile, dòng FROM node:20-alpine.
- Đối chiếu: README và deploy/README.md công bố Node.js 24 LTS; CI cũng chạy Node 24.
- Rủi ro: container build/runtime khác major so với CI và VPS. Có thể phát sinh khác biệt runtime hoặc native module và lỗi chỉ xuất hiện sau deploy.
- Khuyến nghị: đổi Docker base image sang Node 24 Alpine tương thích hoặc chốt một phiên bản Node thống nhất; dùng cùng major ở CI, Dockerfile và deploy script. Chạy lại build và full CI.
- Ưu tiên: P2, xử lý trước khi dùng Docker làm artifact production.

### [P3] Dockerfile dùng npm install thay vì npm ci

- Vị trí: Dockerfile.
- Hiện trạng: package-lock.json được copy nhưng Docker build chạy npm install; CI chạy npm ci.
- Rủi ro: dependency tree trong Docker có thể không tái lập chặt như CI khi manifest và lockfile lệch hoặc npm thay đổi hành vi.
- Khuyến nghị: dùng npm ci --no-audit --no-fund trong Dockerfile và giữ lockfile là nguồn dependency chính.
- Ưu tiên: P3.

### [P3] Chưa chuẩn hóa script typecheck/test ở package.json

- Vị trí: package.json.
- Hiện trạng: có build, db, dev, start, bot; CI gọi trực tiếp nhiều scripts/test-*.ts. Chưa có entrypoint chuẩn như typecheck, test hoặc test:ci.
- Rủi ro: developer có thể bỏ sót bộ test; local và CI khó dùng chung một lệnh chính thức.
- Khuyến nghị: bổ sung typecheck (ví dụ tsc --noEmit nếu phù hợp), test/test:ci gom các test ổn định và để workflow gọi các script này. Ghi rõ cách chạy test chính thức trong README.
- Ưu tiên: P3.

## 5. Đối chiếu audit cũ

Repository có:
- audit/security.md
- audit/bugs-authz.md
- audit/hardcode.md

Theo trạng thái đồng bộ ghi trong các tài liệu ngày 2026-11-14:
- Security: 24 finding, 20 FIXED, 1 REMOVED, 3 ACCEPTED.
- Bugs/authz: 31 finding, 19 FIXED, 12 REMOVED.
- Hardcode: 23 mục, 14 FIXED, 8 REMOVED, 1 ACCEPTED.

Đây là trạng thái được ghi trong tài liệu cũ sau khi đối chiếu code BNT Shop; không phải kết quả chạy lại pentest trong ngày 2026-11-20. Khi sử dụng, phải đọc trạng thái cập nhật từng finding, không lấy phần mô tả lỗi lịch sử làm bằng chứng rằng lỗi vẫn tồn tại.

## 6. Các hạng mục cần xác minh thêm

Các điểm dưới đây là phạm vi kiểm thử tiếp theo, không phải khẳng định đã tìm thấy lỗ hổng:

1. Thanh toán production: kiểm tra chữ ký webhook, replay protection, webhook trùng/đến trễ và đối soát giao dịch thật trên từng cổng.
2. Provider fulfillment: mô phỏng lỗi mạng ở mọi cửa sổ giữa lúc provider nhận đơn và lúc database ghi mã; xác nhận idempotency theo hợp đồng từng nhà cung cấp.
3. Phân quyền: rà soát ma trận role/action/resource cho admin, API đối tác, MCP và bot.
4. Rate limit đa instance: xác nhận endpoint nhạy cảm dùng limiter chia sẻ, không phụ thuộc memory của một process.
5. Backup/restore: diễn tập restore định kỳ; backup thành công không đồng nghĩa đã chứng minh khả năng phục hồi.
6. Dependency security: bổ sung lịch quét advisory/SCA và quy trình xử lý CVE.
7. Browser E2E: kiểm tra đăng ký, đăng nhập, checkout, nạp tiền, giao hàng, quản trị và giao diện mobile.
8. Production monitoring: alert cho webhook lỗi, đơn treo, provider timeout, lệch đối soát, email lỗi và backup thất bại.

## 7. Kế hoạch ưu tiên

| Ưu tiên | Công việc | Kết quả |
|---|---|---|
| P1 | Chạy full CI trên commit release và xác minh production secrets | Có bằng chứng build/test đúng commit |
| P2 | Đồng bộ Node 24 giữa Docker, CI và VPS | Runtime nhất quán |
| P2 | Diễn tập thanh toán/provider concurrency và recovery | Tránh giao dịch trùng/hoàn sai |
| P2 | Diễn tập backup và restore | Xác nhận phục hồi dữ liệu |
| P3 | Chuyển Docker sang npm ci | Build dependency tái lập |
| P3 | Chuẩn hóa typecheck và test:ci | Local/CI dùng chung quy trình |
| P3 | Bổ sung dependency scanning và browser E2E | Phát hiện CVE và lỗi hành trình |

## 8. Kết luận

BNT Shop có nền tảng kỹ thuật tốt hơn một cửa hàng số đơn giản: đã đầu tư vào giao dịch có trạng thái, sổ hoàn tiền, recovery, hardening bảo mật và CI nghiệp vụ. Rủi ro lớn nhất nằm ở độ phức tạp của luồng tiền, tích hợp nhà cung cấp và vận hành production — không đơn thuần ở lựa chọn framework.

**Khuyến nghị:** tiếp tục phát triển trên kiến trúc hiện tại; ưu tiên đồng bộ Node runtime, chuẩn hóa test/release, diễn tập restore và kiểm chứng giao dịch thực. Không nên tuyên bố “đã pentest an toàn” chỉ dựa trên audit tĩnh và test hiện có.

---
Báo cáo được tạo từ việc đọc repository và tài liệu audit tại nhánh main ngày 2026-11-20. Chưa chạy ứng dụng, chưa kết nối database/provider production, chưa fuzzing, DAST hoặc pentest có kiểm soát.
