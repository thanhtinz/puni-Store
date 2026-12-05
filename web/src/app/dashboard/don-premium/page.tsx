import { redirect } from "next/navigation";
import { authPopupUrl } from "@/lib/auth-popup";
import { getCurrentUser } from "@/lib/auth";
import { PremiumOrdersView } from "@/components/orders";

export const dynamic = "force-dynamic";

export default async function MyPremiumOrders( { searchParams: searchParamsPromise }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const searchParams = await searchParamsPromise;
  const user = await getCurrentUser();
  if (!user) redirect(authPopupUrl("login"));
  return <PremiumOrdersView userId={user.id} sp={searchParams} base="/dashboard/don-premium" />;
}
