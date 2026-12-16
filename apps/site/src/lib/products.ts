import { prisma } from "@doza/db";
import {
  pickActivePromo,
  getGlobalPromo,
  mergePromos,
  type EffectivePromo,
} from "@doza/db/promos";
import { effectiveCashbackPercent } from "@doza/db/pricing";
import { bundleComponentsInclude, hasBundleStock, snapshotBundle } from "@doza/db/bundles";
import { isSoldOut } from "@doza/db/stock-rules";
import { OFFLINE_ONLY_VOLUMES } from "@doza/db/volume-rules";
import type { ProductCard, ProductDetail, FinderProduct, Gender } from "./types";

/**
 * Слой данных каталога. Читает из PostgreSQL через Prisma (@doza/db).
 */

const FALLBACK_IMG =
  "https://images.unsplash.com/photo-1587017539504-67cfbddac569?q=80&w=900&auto=format&fit=crop";

type ProductWithRels = {
  id: number;
  slug: string;
  name: string;
  gender: Gender;
  notesTop: string | null;
  notesMid: string | null;
  notesBase: string | null;
  description: string | null;
  loyaltyPercentOverride: unknown | null;
  brand: { name: string };
  photos: { url: string }[];
  inventory: { quantityMl: number } | null;
  bundleComponents: Parameters<typeof snapshotBundle>[0];
  volumes: { volumeMl: number; priceByn: unknown; isActive: boolean }[];
  promos: {
    discountPercent: unknown | null;
    cashbackPercent: unknown | null;
    startsAt: Date | null;
    endsAt: Date | null;
  }[];
};

/** Глобальный процент кешбэка из настроек (кэшируется на время запроса). */
async function getGlobalCashback(): Promise<number> {
  const s = await prisma.setting.findUnique({ where: { key: "loyalty_percent" } });
  return s ? Number(s.value) : 5;
}

function toCard(
  p: ProductWithRels,
  globalPercent: number,
  globalPromo: EffectivePromo,
): ProductCard {
  const prices = p.volumes
    .filter((v) => v.isActive)
    .map((v) => Number(v.priceByn));
  const override =
    p.loyaltyPercentOverride != null ? Number(p.loyaltyPercentOverride) : null;
  // Адресная акция товара + акция «на все товары» – берётся лучшая, не сумма.
  const promo = mergePromos(
    pickActivePromo(
      (p.promos ?? []).map((pr) => ({
        discountPercent: pr.discountPercent != null ? Number(pr.discountPercent) : null,
        cashbackPercent: pr.cashbackPercent != null ? Number(pr.cashbackPercent) : null,
        startsAt: pr.startsAt,
        endsAt: pr.endsAt,
      })),
    ),
    globalPromo,
  );
  // Общее правило с кассой: что обещано в карточке – то и начислится.
  const cashbackPercent = effectiveCashbackPercent({
    globalPercent,
    productOverride: override,
    promoCashbackPercent: promo.cashbackPercent,
  });
  return {
    id: p.id,
    slug: p.slug,
    brand: p.brand.name,
    name: p.name,
    gender: p.gender,
    image: p.photos[0]?.url ?? FALLBACK_IMG,
    priceFrom: prices.length ? Math.min(...prices) : 0,
    discountPercent: p.bundleComponents.length ? 0 : promo.discountPercent,
    cashbackPercent,
    cashbackBoosted: cashbackPercent > globalPercent,
    // Донышко флакона с витрины убираем: реальный остаток всегда меньше
    // учётного, и заказ на последние миллилитры кончается возвратом денег.
    soldOut: p.bundleComponents.length
      ? prices.length === 0 || !hasBundleStock(p.bundleComponents)
      : isSoldOut(p.inventory?.quantityMl ?? 0),
    isBundle: p.bundleComponents.length > 0,
  };
}

export interface ProductFilter {
  brands?: string[];
  gender?: Gender;
  query?: string;
}

const promoSelect = {
  discountPercent: true,
  cashbackPercent: true,
  startsAt: true,
  endsAt: true,
} as const;

const cardInclude = {
  brand: { select: { name: true } },
  photos: { orderBy: { sortOrder: "asc" as const }, take: 1 },
  volumes: { where: { isActive: true, volumeMl: { notIn: OFFLINE_ONLY_VOLUMES } } },
  promos: { select: promoSelect },
  inventory: { select: { quantityMl: true } },
  bundleComponents: bundleComponentsInclude,
};

export async function getProducts(
  filter: ProductFilter = {},
): Promise<ProductCard[]> {
  const where: Record<string, unknown> = { isArchived: false };
  if (filter.gender) where.gender = filter.gender;
  if (filter.brands?.length) where.brand = { name: { in: filter.brands } };
  if (filter.query) {
    where.OR = [
      { name: { contains: filter.query, mode: "insensitive" } },
      { brand: { name: { contains: filter.query, mode: "insensitive" } } },
    ];
  }

  const [products, globalPercent, globalPromo] = await Promise.all([
    prisma.product.findMany({
      where,
      include: cardInclude,
      orderBy: { id: "asc" },
    }),
    getGlobalCashback(),
    getGlobalPromo(),
  ]);

  return (products as unknown as ProductWithRels[]).map((p) =>
    toCard(p, globalPercent, globalPromo),
  );
}

export async function getProduct(slug: string): Promise<ProductDetail | null> {
  const p = await prisma.product.findUnique({
    where: { slug },
    include: {
      brand: { select: { name: true } },
      photos: { orderBy: { sortOrder: "asc" } },
      volumes: { ...cardInclude.volumes, orderBy: { volumeMl: "asc" } },
      promos: { select: promoSelect },
      inventory: cardInclude.inventory,
      bundleComponents: bundleComponentsInclude,
    },
  });

  if (!p || p.isArchived) return null;

  const [globalPercent, globalPromo] = await Promise.all([
    getGlobalCashback(),
    getGlobalPromo(),
  ]);
  const base = toCard(p as unknown as ProductWithRels, globalPercent, globalPromo);

  // Похожие берём из подобранных: их считает `seed-similar.mjs` по пирамиде
  // нот, и админ правит руками в CRM. Прежняя выборка «тот же бренд или пол,
  // первые четыре» ставила рядом что попало – унисекс за 12 рублей соседствовал
  // с нишевым за 125 только потому, что их id шли подряд.
  const links = await prisma.productSimilar.findMany({
    where: { productId: p.id },
    select: { similarId: true },
  });

  const similarRaw = links.length
    ? await prisma.product.findMany({
        where: { id: { in: links.map((l) => l.similarId) }, isArchived: false },
        include: cardInclude,
      })
    : [];

  return {
    ...base,
    notesTop: p.notesTop ?? undefined,
    notesMid: p.notesMid ?? undefined,
    notesBase: p.notesBase ?? undefined,
    description: p.description ?? undefined,
    bundleComponents: snapshotBundle(p.bundleComponents),
    volumes: p.volumes.map((v) => ({
      volumeMl: v.volumeMl,
      priceByn: Number(v.priceByn),
    })),
    similar: (similarRaw as unknown as ProductWithRels[]).map((sp) =>
      toCard(sp, globalPercent, globalPromo),
    ),
  };
}

export async function getBrands(): Promise<string[]> {
  const brands = await prisma.brand.findMany({
    where: { products: { some: { isArchived: false } } },
    orderBy: { name: "asc" },
    select: { name: true },
  });
  return brands.map((b) => b.name);
}

/** Товары для квиз-подборщика: карточка + строка нот. */
export async function getFinderProducts(): Promise<FinderProduct[]> {
  const [products, globalPercent, globalPromo] = await Promise.all([
    prisma.product.findMany({
      where: { isArchived: false, bundleComponents: { none: {} } },
      include: {
        ...cardInclude,
        similarTo: { select: { similarId: true } },
      },
      orderBy: { id: "asc" },
    }),
    getGlobalCashback(),
    getGlobalPromo(),
  ]);

  return (products as unknown as (ProductWithRels & {
    notesTop: string | null;
    notesMid: string | null;
    notesBase: string | null;
    description: string | null;
    similarTo: { similarId: number }[];
  })[])
    // Подбор ведёт к одной карточке и обещает попадание – советовать аромат,
    // который нельзя купить, значит обмануть на последнем шаге.
    .filter((p) => !isSoldOut(p.inventory?.quantityMl ?? 0))
    .map((p) => ({
      ...toCard(p, globalPercent, globalPromo),
      notes: [p.notesTop, p.notesMid, p.notesBase]
        .filter(Boolean)
        .join(", ")
        .toLowerCase(),
      notesTop: p.notesTop ?? undefined,
      notesMid: p.notesMid ?? undefined,
      notesBase: p.notesBase ?? undefined,
      description: p.description ?? undefined,
      similarIds: p.similarTo.map((link) => link.similarId),
    }));
}
