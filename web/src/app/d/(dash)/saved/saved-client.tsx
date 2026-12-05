"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Nửa client của trang cầu nối /d/saved: vừa mount là replace mềm về
 *  trang đích công khai (URL đích thay entry cầu nối trong history nên
 *  nút Back không quay lại trang cầu nối). Link thủ công là lớp dự
 *  phòng nếu chuyển tự động bị chặn. */
export default function SavedRedirect({ target }: { target: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(target);
  }, [router, target]);
  return (
    <div className="card card-pad" style={{ textAlign: "center" }}>
      <p className="text-sm font-semibold text-slate-600">Đang chuyển về trang…</p>
      <p className="mt-2 text-sm text-slate-500">
        Nếu trang không tự chuyển,{" "}
        <a href={target} style={{ fontWeight: 600, color: "var(--blue)", textDecoration: "underline" }}>
          nhấn vào đây
        </a>
        .
      </p>
    </div>
  );
}
