/** ROUTE CHI TIẾT BỘ SƯU TẬP — 3 đoạn (Tín chốt 2026-12-03
 *  17:09): public /<danh-mục>/bosuutap/<slug-bộ> (middleware
 *  rewrite sang /pub/[cat]/[slug]/[sub]). Đoạn giữa BẮT BUỘC
 *  là literal "bosuutap" và danh mục phải là discord (decor
 *  thuộc danh mục Discord) — ngoài ra 404. Render bằng
 *  CollectionView của trang bo-suu-tap (một bản render duy
 *  nhất). */
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { listWebDecorCollections } from "@/lib/puni-decor-web";
import { decorCollectionPath } from "@/lib/puni-urls";
import { generateMetadata as collectionMetadata } from "../../../bo-suu-tap/[slug]/page";
import { renderCollectionCategorized } from "../../../collection-render";

export const dynamic = "force-dynamic";

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ cat: string; slug: string; sub: string }> }): Promise<Metadata> {
  const { sub } = await params;
  return collectionMetadata({ params: Promise.resolve({ slug: sub }) });
}

export default async function PubCategorizedCollectionPage({
  params,
}: {
  params: Promise<{ cat: string; slug: string; sub: string }>;
}) {
  const { cat, slug, sub } = await params;
  if (cat !== "discord" || slug !== "bosuutap") notFound();
  const cols = await safe(() => listWebDecorCollections(), []);
  if (!cols.some((c) => c.slug === sub)) {
    // Slug bộ sưu tập đời đầu "cc-..." đã đổi toàn bộ sang "ss-..."
    // (2026-12-05): link cũ chuyển vĩnh viễn về slug mới, không 404.
    if (sub.startsWith("cc-")) {
      const alias = `ss-${sub.slice(3)}`;
      if (cols.some((c) => c.slug === alias)) permanentRedirect(decorCollectionPath(alias));
    }
    notFound();
  }
  return renderCollectionCategorized(sub);
}
