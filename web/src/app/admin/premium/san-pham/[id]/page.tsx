import { notFound } from "next/navigation";
import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { PageHead } from "@/components/ui";
import { ProductForm } from "@/components/admin-premium";
import { loadAdminProductForm } from "@/lib/admin-premium-data";
import { getServerI18n } from "@/lib/lang-server";

export const dynamic = "force-dynamic";

/* Trang RIÊNG thêm/sửa sản phẩm Premium (lệnh Tín 2026-11-14): form sản
   phẩm quá nhiều mục, để popup thì lỡ bấm ra ngoài là tắt mất hết nội dung
   chưa lưu — chuyển hẳn sang trang riêng /admin/premium/san-pham/<id>,
   id = "new" khi thêm mới. Lưu xong adminSaveProduct quay về danh sách. */
export default async function AdminProductFormPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const { id } = await params;
  const { L } = await getServerI18n(null);
  const isNew = id === "new";
  const pid = isNew ? null : parseInt(id);
  if (!isNew && (!pid || Number.isNaN(pid))) notFound();
  const { product, categories, providers } = await loadAdminProductForm(pid);
  if (!isNew && !product) notFound();
  return (
    <div>
      <div className="mb-3">
        <Link href="/admin/premium" className="text-sm font-semibold text-brand-600 hover:underline">← {L("Quay lại danh sách sản phẩm")}</Link>
      </div>
      <PageHead title={isNew ? L("Thêm sản phẩm Premium") : `${L("Sửa sản phẩm")}: ${product?.name || ""}`} />
      <ProductForm product={product || undefined} categories={categories} providers={providers} returnTo="/admin/premium" />
    </div>
  );
}
