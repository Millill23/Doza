import type { Prisma } from "@prisma/client";
import { shortages, type StockLine } from "./stock-rules";

export const bundleComponentsInclude = {
  orderBy: { sortOrder: "asc" },
  select: {
    productId: true,
    volumeMl: true,
    product: {
      select: {
        name: true,
        brand: { select: { name: true } },
        inventory: { select: { quantityMl: true } },
      },
    },
  },
} satisfies Prisma.BundleComponentFindManyArgs;

type Component = Prisma.BundleComponentGetPayload<typeof bundleComponentsInclude>;

export interface BundlePart {
  productId: number;
  volumeMl: number;
  label: string;
}

export function snapshotBundle(components: Component[]): BundlePart[] | undefined {
  if (!components.length) return undefined;
  return components.map(({ productId, volumeMl, product }) => ({
    productId,
    volumeMl,
    label: [product.brand.name, product.name].filter(Boolean).join(" "),
  }));
}

export function readBundle(value: Prisma.JsonValue | undefined): BundlePart[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((part) => {
    if (
      !part || typeof part !== "object" || Array.isArray(part) ||
      typeof part.productId !== "number" || typeof part.volumeMl !== "number" ||
      typeof part.label !== "string"
    ) return [];
    return [{ productId: part.productId, volumeMl: part.volumeMl, label: part.label }];
  });
}

export function physicalStockLines(
  line: { productId: number | null; volumeMl: number; qty: number },
  bundle?: BundlePart[],
  label = "",
): StockLine[] {
  const { productId } = line;
  if (productId == null) return [];
  if (!bundle?.length) return [{ ...line, productId, label }];
  return bundle.map((part) => ({ ...part, qty: line.qty }));
}

export function hasBundleStock(components: Component[], minimumMl?: number): boolean {
  const bundle = snapshotBundle(components);
  if (!bundle) return true;
  const stock = new Map(components.map((c) => [c.productId, c.product.inventory?.quantityMl ?? 0]));
  return shortages(bundle.map((part) => ({ ...part, qty: 1 })), stock, minimumMl).length === 0;
}
