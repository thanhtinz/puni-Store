/** ROUTE CHI TIẾT MÓN DECOR — 4 đoạn (Tín chốt dạng cuối
 *  2026-12-03 17:10 "Kiểu /bosuutap/tenbo/tenmon"): public
 *  /<danh-mục>/bosuutap/<slug-bộ>/<slug-món> (middleware
 *  rewrite sang /pub/[cat]/[slug]/[sub]/[item]).
 *  Slug món = "<tên-slugify>-<id>" (lib puni-urls): resolve
 *  bằng hậu tố id rồi ĐỐI CHIẾU canonical — sai tên bộ hoặc
 *  sai phần tên món (món đã đổi tên) -> redirect vĩnh viễn
 *  về URL canonical đúng. Render bằng DetailView của trang
 *  san-pham với slug nội bộ decor-<id> (một bản render duy
 *  nhất). */
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getWebDecorProduct } from "@/lib/puni-decor-web";
import { decorItemPath } from "@/lib/puni-urls";
import { generateMetadata as detailMetadata } from "../../../../san-pham/[slug]/page";
import { renderDetailCategorized } from "../../../../detail-render";

export const dynamic = "force-dynamic";

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

function itemIdOf(itemSlug: string): number | null {
  const m = /-(\d+)$/.exec(itemSlug);
  return m ? Number(m[1]) : null;
}

export async function generateMetadata({ params }: { params: Promise<{ cat: string; slug: string; sub: string; item: string }> }): Promise<Metadata> {
  const { item } = await params;
  const id = itemIdOf(item);
  return detailMetadata({ params: Promise.resolve({ slug: id ? `decor-${id}` : item }) });
}

export default async function PubCategorizedDecorItemPage({
  params,
}: {
  params: Promise<{ cat: string; slug: string; sub: string; item: string }>;
}) {
  const { cat, slug, sub, item } = await params;
  if (cat !== "discord" || slug !== "bosuutap") notFound();
  const id = itemIdOf(item);
  if (!id) notFound();
  const got = await safe(() => getWebDecorProduct(id), null);
  if (!got) notFound();
  const canonical = decorItemPath(got.collection.slug, { id: got.product.id, name: got.product.name });
  if (canonical !== `/discord/bosuutap/${sub}/${item}`) permanentRedirect(canonical);
  return renderDetailCategorized(`decor-${got.product.id}`, {});
}
