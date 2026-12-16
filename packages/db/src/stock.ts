import { Prisma, prisma } from "./index";
import {
  spillWriteOff,
  clampPercent,
  SPILL_PERCENT_SETTING,
} from "./spill-rules";

/**
 * Списание остатков со склада – единственное место, где это делается.
 *
 * Раньше касса и оплата заказа списывали остаток каждая по-своему, и добавить
 * туда учёт потерь при распиве значило бы вписать одну и ту же арифметику
 * дважды с надеждой, что она не разъедется.
 */

/** Процент технологических потерь из настроек. */
export async function getSpillPercent(): Promise<number> {
  const s = await prisma.setting.findUnique({
    where: { key: SPILL_PERCENT_SETTING },
  });
  return clampPercent(s ? Number(s.value) : 0);
}

export async function lockStock(tx: Prisma.TransactionClient, productIds: Iterable<number>) {
  const ids = [...new Set(productIds)];
  if (ids.length === 0) return new Map<number, number>();
  const rows = await tx.$queryRaw<{ product_id: number; quantity_ml: number }[]>`
    SELECT product_id, quantity_ml FROM inventory
    WHERE product_id IN (${Prisma.join(ids)})
    ORDER BY product_id FOR UPDATE
  `;
  return new Map(rows.map((row) => [row.product_id, row.quantity_ml]));
}

export async function reservedStock(tx: Prisma.TransactionClient, productIds: number[]) {
  if (productIds.length === 0) return new Map<number, number>();
  const now = Date.now();
  const rows = await tx.orderStockReservation.groupBy({
    by: ["productId"],
    where: {
      productId: { in: productIds },
      order: {
        OR: [
          { paymentStatus: "paid" },
          {
            paymentStatus: "pending",
            OR: [
              // New checkout can still be waiting for its payment token.
              { createdAt: { gte: new Date(now - 5 * 60_000) } },
              // Same window as the gateway reconciliation job.
              { payments: { some: { createdAt: { gte: new Date(now - 3 * 86_400_000) } } } },
            ],
          },
        ],
      },
    },
    _sum: { quantityMl: true },
  });
  return new Map(rows.map((row) => [row.productId, row._sum.quantityMl ?? 0]));
}

export function subtractReserved(stock: Map<number, number>, reserved: Map<number, number>) {
  return new Map([...stock].map(([id, ml]) => [id, Math.max(0, ml - (reserved.get(id) ?? 0))]));
}

interface StockReference {
  reason: string;
  refType: string;
  refId: number;
  userId: number | null;
}

export async function restoreStock(
  tx: Prisma.TransactionClient,
  quantities: Map<number, number>,
  ref: StockReference,
) {
  await lockStock(tx, quantities.keys());
  for (const [productId, deltaMl] of quantities) {
    await tx.inventory.upsert({
      where: { productId },
      update: { quantityMl: { increment: deltaMl } },
      create: { productId, quantityMl: deltaMl },
    });
    await tx.inventoryLog.create({ data: { productId, deltaMl, ...ref } });
  }
}

export interface WriteOffResult {
  beforeMl: number;
  afterMl: number;
  /** Сколько ушло сверх отлитого – технологические потери. */
  spillMl: number;
}

/**
 * Списать отлитый объём и накопленные потери, записав это в журнал остатков.
 *
 * Потери идут отдельной строкой журнала: в сводке продаж должно остаться
 * ровно проданное, иначе отчёт по мл начнёт расходиться с выручкой.
 */
export async function writeOffStock(opts: {
  productId: number;
  /** Отлитый объём, мл. */
  ml: number;
  reason: string;
  refType: string;
  refId: number;
  /** Кто провёл операцию. null – списал факт оплаты, а не сотрудник. */
  userId: number | null;
  /** Процент потерь; берётся из настроек вызывающим кодом один раз на чек. */
  spillPercent: number;
}, tx: Prisma.TransactionClient = prisma): Promise<WriteOffResult> {
  const before = await tx.inventory.findUnique({
    where: { productId: opts.productId },
    select: { quantityMl: true, spillCarry: true },
  });
  const beforeMl = before?.quantityMl ?? 0;

  const spill = spillWriteOff(opts.ml, opts.spillPercent, before?.spillCarry ?? 0);

  const updated = await tx.inventory.upsert({
    where: { productId: opts.productId },
    update: {
      quantityMl: { increment: -spill.deductMl },
      spillCarry: spill.carry,
    },
    create: {
      productId: opts.productId,
      quantityMl: -spill.deductMl,
      spillCarry: spill.carry,
    },
    select: { quantityMl: true },
  });

  await tx.inventoryLog.create({
    data: {
      productId: opts.productId,
      deltaMl: -opts.ml,
      reason: opts.reason,
      refType: opts.refType,
      refId: opts.refId,
      userId: opts.userId,
    },
  });

  if (spill.spillMl > 0) {
    await tx.inventoryLog.create({
      data: {
        productId: opts.productId,
        deltaMl: -spill.spillMl,
        reason: "spill",
        refType: opts.refType,
        refId: opts.refId,
        userId: opts.userId,
      },
    });
  }

  return { beforeMl, afterMl: updated.quantityMl, spillMl: spill.spillMl };
}

export { SPILL_PERCENT_SETTING };
