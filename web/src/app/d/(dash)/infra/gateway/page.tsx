import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Route cũ thời dashboard còn nhóm "Hạ tầng" — trang cổng đã gộp về
 *  MỘT nhà duy nhất /puni-gateway (cổng của bot Puni Store, gồm SePay
 *  + Boltcoin — Tín chốt 2026-11-30). Giữ redirect để link cũ không gãy. */
export default function InfraMoved() {
  redirect("/puni-gateway");
}
