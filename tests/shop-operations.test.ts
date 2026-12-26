import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import type { ChatInputCommandInteraction } from "discord.js";
import {
  createPendingOrder,
  deliverPaidOrder,
  cancelPendingOrder,
  expireOrder,
  paidBatch,
  ShopError,
  fieldsReady,
} from "../src/lib/shop";
import { encryptSecret, decryptSecret } from "../src/lib/secret-box";
import {
  makeSupportHandler,
  reconcile,
  supportCommands,
} from "../src/lib/shop-support";
import { shopStaffRolesKey } from "../src/lib/shop-security";
import { PAY_KEYS } from "../src/lib/pay-config";

const url = new URL(process.env.DATABASE_URL ?? "file:///invalid");
if (
  process.env.PUNI_LOCAL_RUN !== "1" ||
  url.hostname !== "127.0.0.1" ||
  url.username !== "puni_fixture" ||
  url.pathname !== "/postgres" ||
  !url.port
)
  throw Error("Run tests/local-shop-pg.cjs");
const db = new PrismaClient({ datasourceUrl: url.href });
const guild = "777777",
  role = "888888",
  staff = "222222";
const audit: string[] = [];
let owner = "111111";
let clock = 0;
const handle = makeSupportHandler(() => clock);
async function command(
  commandName: string,
  user: string,
  arg: string | null = null,
  roles: string[] = [],
  guildId: string | null = guild,
  admin = false,
  trusted: string | null = guild,
) {
  let reply = "",
    deferred = false;
  const i = {
    commandName,
    guildId,
    user: { id: user },
    member: { roles },
    memberPermissions: { has: () => admin },
    options: {
      getString: (name: string) => {
        assert.equal(name, commandName === "tracuu" ? "order" : "ten");
        return arg;
      },
    },
    deferReply: async (options: unknown) => {
      assert.deepEqual(options, { ephemeral: true });
      deferred = true;
    },
    editReply: async (options: {
      allowedMentions: unknown;
      content: string;
    }) => {
      assert(deferred);
      assert.deepEqual(options.allowedMentions, { parse: [] });
      assert(options.content.length <= 2000);
      assert.doesNotMatch(
        options.content,
        /PRIVATE|@everyone|<@|https:|11111[1-8]|222222/,
      );
      reply = options.content;
    },
  } as unknown as ChatInputCommandInteraction;
  assert.equal(await handle(i, db, trusted, (e) => audit.push(e)), true);
  assert(reply);
  return reply;
}
async function main() {
  assert.equal(await db.order.count(), 0);
  const names = supportCommands().map((c) => c.toJSON().name);
  assert.deepEqual(names, ["tracuu", "tonkho", "doisoat"]);
  const p = await db.product.create({
    data: { name: "Frost Bloom @everyone", slug: "frost-bloom" },
  });
  const variant = async (name: string) =>
    db.variant.create({ data: { productId: p.id, name, priceVnd: 12000n } });
  const a = await variant("Gift"),
    b = await variant("Other");
  async function stock(variantId: string, secret: string) {
    return db.stockItem.create({
      data: { variantId, dataEnc: encryptSecret(secret) },
    });
  }
  const order = (variantId: string, quantity = 1, userId = owner) =>
    createPendingOrder(db, {
      userId,
      username: "PRIVATE",
      variantId,
      quantity,
    });
  const pay = (id: string) =>
    db.order.update({
      where: { id },
      data: {
        status: "PAID",
        paidAt: new Date(),
        paymentRef: "PRIVATE",
        discountVnd: 100n,
      },
    });
  const first = await stock(a.id, "PRIVATE-first");
  await assert.rejects(
    order(a.id),
    (e) => e instanceof ShopError && e.code === "PAY_NOT_CONFIGURED",
  );
  await db.setting.createMany({
    data: [
      { key: PAY_KEYS.enabled, value: "1" },
      { key: PAY_KEYS.bankCode, value: "FIXTURE" },
      { key: PAY_KEYS.bankAccount, value: "FIXTURE" },
      { key: shopStaffRolesKey(guild), value: JSON.stringify([role]) },
    ],
  });
  await assert.rejects(
    order(a.id, 0),
    (e) => e instanceof ShopError && e.code === "INVALID_INPUT",
  );
  assert.match(await command("tonkho", owner, "Fro"), /Còn hàng/);
  const race = await Promise.allSettled(
    Array.from({ length: 8 }, (_, i) => order(a.id, 1, String(111111 + i))),
  );
  assert.equal(race.filter((t) => t.status === "fulfilled").length, 1);
  for (const t of race)
    if (t.status === "rejected")
      assert(t.reason instanceof ShopError && t.reason.code === "OUT_OF_STOCK");
  const one = await db.order.findFirstOrThrow();
  owner = one.userId;
  assert.equal(await db.order.count(), 1);
  assert.equal(await deliverPaidOrder(db, one.id), null);
  assert.equal(
    (await db.stockItem.findUniqueOrThrow({ where: { id: first.id } })).status,
    "RESERVED",
  );
  assert.match(await command("tonkho", owner, "Gift"), /Hết hàng/);
  assert.match(await command("tracuu", owner, one.code), /Hạn thanh toán/);
  assert.match(await command("tracuu", owner), new RegExp(one.code));
  const miss = await command("tracuu", staff, "PUNI999999");
  assert.equal(await command("tracuu", staff, one.code), miss);
  assert.equal(
    await command("tracuu", staff, one.code, [role], "999999", true),
    miss,
  );
  assert.equal(
    await command("tracuu", staff, one.code, [role], null, true),
    miss,
  );
  assert.equal(
    await command("tracuu", staff, one.code, [role], guild, true, null),
    miss,
  );
  assert.match(await command("tracuu", staff, one.code, [role]), /Frost Bloom/);
  assert.match(await command("doisoat", staff), /Chỉ nhân viên/);
  assert.match(
    await command("doisoat", staff, null, [role]),
    /Đơn lệch kho: 0/,
  );
  assert.match(await command("tracuu", staff, one.code, [role]), /30 giây/);
  clock += 30001;
  await db.setting.update({
    where: { key: shopStaffRolesKey(guild) },
    data: { value: "broken" },
  });
  assert.equal(await command("tracuu", staff, one.code, [role]), miss);
  assert.match(
    await command("tracuu", staff, one.code, [], guild, true),
    /Frost Bloom/,
  );
  await db.setting.update({
    where: { key: shopStaffRolesKey(guild) },
    data: { value: JSON.stringify([guild]) },
  });
  assert.equal(await command("tracuu", staff, one.code, [guild]), miss);
  console.log(
    "PASS real Postgres: one reservation in 8 attempts; private lookup, history, staff scope, rate limiting, stock",
  );
  await pay(one.id);
  const parallel = await Promise.all(
    Array.from({ length: 8 }, () => deliverPaidOrder(db, one.id)),
  );
  assert.equal(parallel.filter(Boolean).length, 1);
  assert.equal(await db.savingsLog.count(), 1);
  const delivered = await db.orderItem.findFirstOrThrow({
    where: { orderId: one.id },
  });
  assert.equal(decryptSecret(delivered.deliveryData!), "PRIVATE-first");
  assert.equal(await db.stockItem.count({ where: { status: "SOLD" } }), 1);
  assert.equal(await cancelPendingOrder(db, one.id), false);
  assert.match(await command("tracuu", owner, one.code), /Đã giao/);
  await stock(b.id, "PRIVATE-expire");
  const exp = await order(b.id);
  await db.order.update({
    where: { id: exp.orderId },
    data: { expiresAt: new Date(0) },
  });
  const cancels = await Promise.all([
    expireOrder(db, exp.orderId),
    cancelPendingOrder(db, exp.orderId),
  ]);
  assert.equal(cancels.filter(Boolean).length, 1);
  assert.equal(
    await db.stockItem.count({ where: { status: "AVAILABLE", orderId: null } }),
    1,
  );
  console.log(
    "PASS concurrent fulfillment, savings once, cancellation vs expiry",
  );
  const v = await variant("pair");
  const s1 = await stock(v.id, "PRIVATE-A"),
    s2 = await stock(v.id, "PRIVATE-B");
  const { orderId } = await order(v.id, 2);
  await pay(orderId);
  const change = (data: Record<string, string | null>) =>
    db.stockItem.update({ where: { id: s2.id }, data });
  async function blocked() {
    await assert.rejects(deliverPaidOrder(db, orderId));
    assert.equal(
      (await db.order.findUniqueOrThrow({ where: { id: orderId } })).status,
      "PAID",
    );
    assert.equal(
      (await db.stockItem.findUniqueOrThrow({ where: { id: s1.id } })).status,
      "RESERVED",
    );
    assert.equal(await db.savingsLog.count({ where: { orderId } }), 0);
  }
  await change({ variantId: b.id });
  await blocked();
  assert.equal((await reconcile(db)).mismatch, 1);
  await change({ variantId: v.id, orderId: null });
  await blocked();
  assert.equal((await reconcile(db)).orphan, 1);
  await change({ orderId, status: "AVAILABLE" });
  await blocked();
  assert.equal((await reconcile(db)).linked, 1);
  await assert.rejects(
    order(v.id),
    (e) => e instanceof ShopError && e.code === "OUT_OF_STOCK",
  );
  await change({ status: "RESERVED", dataEnc: encryptSecret("PRIVATE-A") });
  await blocked();
  await change({ dataEnc: "damaged" });
  await blocked();
  await change({ dataEnc: s2.dataEnc });
  const line = await db.orderItem.findFirstOrThrow({ where: { orderId } });
  await db.orderItem.update({
    where: { id: line.id },
    data: { deliveryData: encryptSecret("PRIVATE-old") },
  });
  await blocked();
  assert.equal((await reconcile(db)).mismatch, 1);
  await db.orderItem.update({
    where: { id: line.id },
    data: { deliveryData: null },
  });
  assert.equal(fieldsReady("broken", new Date()), false);
  await db.variant.update({
    where: { id: v.id },
    data: {
      customFields: JSON.stringify([{ label: "Recipient", required: true }]),
    },
  });
  assert.equal(await deliverPaidOrder(db, orderId), null);
  const newer = await order(b.id);
  await pay(newer.orderId);
  const batch = await paidBatch(db, 0, 1);
  assert.deepEqual(batch.ids, [orderId]);
  assert.deepEqual((await paidBatch(db, batch.next, 1)).ids, [newer.orderId]);
  await db.order.update({
    where: { id: orderId },
    data: { infoCompletedAt: new Date() },
  });
  assert.equal((await deliverPaidOrder(db, orderId))?.quantity, 2);
  assert.equal((await reconcile(db)).mismatch, 0);
  assert(!audit.includes("support.error"));
  assert.doesNotMatch(audit.join(","), /PRIVATE|PUNI|\d/);
  console.log(
    "PASS rollback on wrong, missing, linked, duplicate, corrupt and already written stock; required fields and queue rotation",
  );
}
main()
  .catch((e) => {
    console.error(
      "FAIL",
      e.name,
      e.code ?? "",
      e.stack
        ?.split("\n")
        .find((s: string) => s.includes("shop-operations.test.ts")),
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
