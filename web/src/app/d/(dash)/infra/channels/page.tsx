import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Route cũ thời dashboard còn nhóm "Hạ tầng" — trang đã dời về route
 *  phẳng /channels (mỗi tính năng một nhà). Giữ redirect để link cũ không gãy. */
export default function InfraMoved() {
  redirect("/channels");
}
