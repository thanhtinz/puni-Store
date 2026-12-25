/** Pure authorization helpers for Discord shop commands. */

export interface ShopStaffAccessInput {
  guildId?: string | null;
  isAdminPerm: boolean;
  isManageGuildPerm: boolean;
  memberRoleIds: readonly string[];
  staffRoleIds: readonly string[] | null;
}

export function shopStaffRolesKey(guildId: string): string {
  return `shop_staff_roles:${guildId}`;
}

export function parseShopStaffRoleIds(raw: string | null): string[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.some((id) => typeof id !== "string" || !/^\d{5,25}$/.test(id))) return null;
    return [...new Set(parsed)];
  } catch {
    return null;
  }
}

export function taodonStaffAllowed(args: ShopStaffAccessInput): boolean {
  return shopStaffAllowed(args);
}

/** Staff actions require a server context. Admins and Manage Guild users
 * remain valid staff even when the ticket role list has not been configured. */
export function shopStaffAllowed(args: ShopStaffAccessInput): boolean {
  if (!args.guildId) return false;
  if (args.isAdminPerm || args.isManageGuildPerm) return true;
  if (!args.staffRoleIds?.length) return false;
  const configured = new Set(args.staffRoleIds.filter(Boolean));
  return args.memberRoleIds.some((id) => configured.has(id));
}

/** Prevent non-staff callers from learning whether another customer's order
 * code exists. The same result is used for missing and foreign orders. */
export function canLookUpForeignOrder(isStaff: boolean, ownOrderExists: boolean): boolean {
  return isStaff && !ownOrderExists;
}

/** Normalize and bound user supplied order codes before database access. */
export function normalizeOrderCode(value: string): string | null {
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9-]{4,40}$/.test(code) ? code : null;
}

export function orderStatusViewer(args: {
  requesterId: string;
  ownerId: string;
  isStaff: boolean;
}): "owner" | "staff" | null {
  if (args.requesterId === args.ownerId) return "owner";
  return args.isStaff ? "staff" : null;
}
