"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";

type Router = ReturnType<typeof useRouter>;

/** Gửi form lọc bằng ĐIỀU HƯỚNG MỀM của Next (router.replace, giữ nguyên
 *  vị trí cuộn) thay cho form.requestSubmit() nạp lại cả trang — lệnh Tín
 *  2026-11-15: "nhập tên là tìm, không cho load lại trang nữa". Tham số lấy
 *  từ chính form (mọi ô trong form, bỏ giá trị rỗng); lỗi bất ngờ thì lùi
 *  về gửi form kiểu cũ để tìm kiếm không bao giờ chết. */
function softSubmitForm(form: HTMLFormElement, router: Router) {
  try {
    const params = new URLSearchParams();
    new FormData(form).forEach((v, k) => { if (typeof v === "string" && v !== "") params.set(k, v); });
    const action = form.getAttribute("action") || window.location.pathname;
    const qs = params.toString();
    router.replace(qs ? `${action}?${qs}` : action, { scroll: false });
  } catch {
    form.requestSubmit();
  }
}

/** Ô tìm kiếm GÕ LÀ TÌM NGAY (lệnh Tín 2026-11-15): dùng bên trong các
 *  <form method="get"> sẵn có của trang danh sách — gõ tới đâu, sau 350ms
 *  danh sách lọc ngay bằng điều hướng mềm (KHÔNG nạp lại trang, không mất
 *  vị trí cuộn, không mất focus — lệnh Tín 2026-11-15 chiều). Enter cũng
 *  đi đường mềm. Gõ tiếng Việt bằng IME: không gửi giữa chừng khi đang
 *  gõ dấu (composition), chỉ gửi khi dấu đã hoàn thành. */
export function LiveSearchInput({ name = "q", defaultValue = "", placeholder, className }: {
  name?: string;
  defaultValue?: string;
  placeholder?: string;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composing = useRef(false);
  const router = useRouter();

  useEffect(() => {
    try {
      if (sessionStorage.getItem("live-search-focus") === name) {
        sessionStorage.removeItem("live-search-focus");
        const el = ref.current;
        if (el) {
          el.focus();
          const v = el.value;
          el.value = "";
          el.value = v; // con trỏ về cuối chữ
        }
      }
    } catch { /* sessionStorage không dùng được — bỏ qua */ }
  }, [name]);

  const submit = () => {
    const el = ref.current;
    const form = el?.closest("form");
    if (!el || !form) return;
    softSubmitForm(form, router);
  };

  return (
    <input
      ref={ref}
      name={name}
      defaultValue={defaultValue}
      placeholder={placeholder}
      className={className}
      autoComplete="off"
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; submit(); }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (timer.current) clearTimeout(timer.current);
          submit();
        }
      }}
      onChange={() => {
        if (composing.current) return;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(submit, 350);
      }}
    />
  );
}

/** Select lọc tự áp dụng ngay khi đổi (đi cùng LiveSearchInput trong các
 *  form lọc GET — không còn nút Lọc/Tìm kiếm riêng). */
export function LiveSelect({ name, defaultValue, className, children }: {
  name: string;
  defaultValue?: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <select
      name={name}
      defaultValue={defaultValue}
      className={className}
      onChange={(e) => {
        const form = e.currentTarget.closest("form");
        if (form) softSubmitForm(form, router);
      }}
    >
      {children}
    </select>
  );
}
