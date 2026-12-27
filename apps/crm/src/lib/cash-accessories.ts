import type { OfflineSaleAccessory } from "@doza/db";

export const CASH_ACCESSORIES = {
  atomizer: { name: "Атомайзер", priceByn: 3 },
  gift_packaging: { name: "Подарочная упаковка", priceByn: 10 },
} satisfies Record<OfflineSaleAccessory, { name: string; priceByn: number }>;

export const CASH_ACCESSORY_CODES = Object.keys(CASH_ACCESSORIES) as OfflineSaleAccessory[];

export const GIFT_PACKAGING_MIN_BYN = 150;

export function canGiftPackaging(netByn: number, packagingQty: number) {
  const withoutPackaging = Math.round(netByn * 100) - packagingQty * CASH_ACCESSORIES.gift_packaging.priceByn * 100;
  return packagingQty > 0 && withoutPackaging >= GIFT_PACKAGING_MIN_BYN * 100;
}
