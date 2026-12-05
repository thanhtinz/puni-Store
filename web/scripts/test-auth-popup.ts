import "./test-bootstrap";
/**
 * Test cơ chế popup auth (lệnh Tín 2026-11-23): safeNextPath chống open
 * redirect + authPopupUrl dựng đúng tham số. Thuần, không cần DB/server.
 */
import { safeNextPath, authPopupUrl, isAuthPopupMode } from "../src/lib/auth-popup";

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

// --- safeNextPath: nhận đường nội bộ hợp lệ
ok(safeNextPath("/dashboard") === "/dashboard", "N1 next /dashboard");
ok(safeNextPath("/dashboard/nap-tien") === "/dashboard/nap-tien", "N2 next sâu");
ok(safeNextPath("/admin") === "/admin", "N3 next /admin (admin qua next)");
ok(safeNextPath("/") === "/", "N4 next gốc");
ok(safeNextPath("/gio-hang?x=1") === "/gio-hang?x=1", "N5 next kèm query thường");

// --- safeNextPath: chặn open redirect + vòng lặp
ok(safeNextPath("https://evil.com") === null, "X1 chặn URL tuyệt đối");
ok(safeNextPath("//evil.com/path") === null, "X2 chặn //host");
ok(safeNextPath("/\\evil.com") === null, "X3 chặn backslash");
ok(safeNextPath("dashboard") === null, "X4 chặn thiếu / đầu");
ok(safeNextPath("") === null, "X5 rỗng -> null");
ok(safeNextPath(null) === null, "X6 null -> null");
ok(safeNextPath(undefined) === null, "X7 undefined -> null");
ok(safeNextPath(123 as any) === null, "X8 không phải chuỗi -> null");
ok(safeNextPath("/login") === null, "X9 chặn vòng về /login");
ok(safeNextPath("/login/2fa") === null, "X10 chặn /login/2fa");
ok(safeNextPath("/register?ref=A") === null, "X11 chặn /register");
ok(safeNextPath("/api/auth/social/google") === null, "X12 chặn /api");
ok(safeNextPath("/?auth=login") === null, "X13 chặn lồng auth= ở gốc");
ok(safeNextPath("/dashboard?auth=register") === null, "X14 chặn lồng auth= ở trang con");
ok(safeNextPath("/" + "a".repeat(600)) === null, "X15 chặn quá dài");

// --- authPopupUrl
ok(authPopupUrl("login") === "/?auth=login", "U1 tối thiểu");
ok(authPopupUrl("login", { next: "/dashboard/nap-tien" }) === "/?auth=login&next=%2Fdashboard%2Fnap-tien", "U2 kèm next");
ok(authPopupUrl("register", { err: "Email đã được sử dụng", ref: " ab12 " }) === "/?auth=register&err=Email+%C4%91%C3%A3+%C4%91%C6%B0%E1%BB%A3c+s%E1%BB%AD+d%E1%BB%A5ng&ref=AB12", "U3 err + ref chuẩn hoá hoa");
ok(authPopupUrl("login", { next: "https://evil.com" }) === "/?auth=login", "U4 next độc bị loại");
ok(authPopupUrl("2fa", { next: "/admin" }) === "/?auth=2fa&next=%2Fadmin", "U5 mode 2fa + next admin");
ok(authPopupUrl("login", { msg: "Đã đặt lại mật khẩu" }).startsWith("/?auth=login&msg="), "U6 kèm msg");

// --- isAuthPopupMode
ok(isAuthPopupMode("login") && isAuthPopupMode("register") && isAuthPopupMode("2fa"), "M1 ba mode hợp lệ");
ok(!isAuthPopupMode("logout") && !isAuthPopupMode("") && !isAuthPopupMode(null), "M2 mode lạ bị loại");

console.log(`\n== test-auth-popup: ${pass} PASS, ${fail} FAIL ==`);
process.exit(fail ? 1 : 0);
