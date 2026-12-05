async function main() {
  const { prisma } = await import("../src/lib/db");
  const rows = await prisma.premiumProduct.findMany({
    where: { providerId: null },
    select: { id: true, name: true, slug: true, imageUrl: true, logoUrl: true, active: true },
    orderBy: { id: "asc" },
  });
  for (const r of rows) console.log(r.id, r.slug, "| name:", r.name, "| imageUrl:", r.imageUrl || "(empty)", "| logoUrl:", r.logoUrl || "(empty)", "| active:", r.active);
}
main().catch((e) => { console.error(e); process.exit(1); });
