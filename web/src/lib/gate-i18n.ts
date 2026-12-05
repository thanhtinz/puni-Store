/**
 * CHUỖI CỔNG ĐĂNG NHẬP / THẺ CHƯA CÓ QUYỀN của các khu web
 * (/user, /staff, /admin — src/app/w/_shell.tsx +
 * web-login-gate.tsx): nguồn VI ở đây (khớp đúng chuỗi đang
 * dùng trong _shell), dịch 1 lần qua bảng Translation
 * (entityType "gate", entityId "web") và render theo cookie
 * ngôn ngữ của khách. Phần trong khu sau đăng nhập (Mini App
 * dùng chung) có hệ ngôn ngữ riêng, không thuộc file này.
 */
import type { TranslateItem } from "./translate";

export const GATE_AREA_USER = "Tài khoản của bạn";
export const GATE_AREA_STAFF = "App nhân viên";
export const GATE_AREA_ADMIN = "Khu vực quản trị";
export const GATE_HEADER_ADMIN = "Mini App quản trị";

export function gateNeedLogin(botName: string): string {
  return `Bạn cần đăng nhập để vào khu vực này của ${botName}.`;
}

export const GATE_DENIED_STAFF_TITLE = "Khu vực nhân viên — bạn không có quyền truy cập";
export const GATE_DENIED_ADMIN_TITLE = "Khu vực quản trị — bạn không có quyền truy cập";
export const GATE_ERR_NOT_CFG_TITLE = "Chưa đăng nhập được lúc này";
export const GATE_ERR_INCOMPLETE_TITLE = "Đăng nhập chưa hoàn tất";

export const GATE_DENIED_GOOGLE_DETAIL =
  "Khu vực này gắn với tài khoản Discord (vai trong server / danh sách quản trị) nên phiên Google không vào được — hãy đăng nhập bằng Discord.";
export const GATE_DENIED_STAFF_DETAIL =
  "Trang này chỉ dành cho nhân viên của shop (role Nhân viên/Quản lý trong server Discord). Tài khoản Discord của bạn chưa có role này nên không vào được.";
export const GATE_DENIED_ADMIN_DETAIL =
  "Trang này chỉ dành cho admin của shop. Tài khoản Discord của bạn chưa nằm trong danh sách quản trị nên không vào được.";
export const GATE_ERR_NOT_CFG_DETAIL =
  "Máy chủ chưa cấu hình đăng nhập Discord (thiếu Client Secret của app) — báo quản trị viên để được hỗ trợ.";
export const GATE_ERR_INCOMPLETE_DETAIL =
  "Vòng đăng nhập với Discord bị gián đoạn (mã hết hạn hoặc bị từ chối) — bấm nút dưới đây để đăng nhập lại.";

export const GATE_LOGIN_AGAIN = "Đăng nhập lại bằng Discord";

export function gateItems(botName: string): TranslateItem[] {
  const g = (field: string, source: string): TranslateItem => ({ entityType: "gate", entityId: "web", field, source });
  return [
    g("areaUser", GATE_AREA_USER),
    g("areaStaff", GATE_AREA_STAFF),
    g("areaAdmin", GATE_AREA_ADMIN),
    g("headerAdmin", GATE_HEADER_ADMIN),
    g("needLogin", gateNeedLogin(botName)),
    g("deniedStaffTitle", GATE_DENIED_STAFF_TITLE),
    g("deniedAdminTitle", GATE_DENIED_ADMIN_TITLE),
    g("errNotCfgTitle", GATE_ERR_NOT_CFG_TITLE),
    g("errIncompleteTitle", GATE_ERR_INCOMPLETE_TITLE),
    g("deniedGoogleDetail", GATE_DENIED_GOOGLE_DETAIL),
    g("deniedStaffDetail", GATE_DENIED_STAFF_DETAIL),
    g("deniedAdminDetail", GATE_DENIED_ADMIN_DETAIL),
    g("errNotCfgDetail", GATE_ERR_NOT_CFG_DETAIL),
    g("errIncompleteDetail", GATE_ERR_INCOMPLETE_DETAIL),
    g("loginAgain", GATE_LOGIN_AGAIN),
  ];
}
