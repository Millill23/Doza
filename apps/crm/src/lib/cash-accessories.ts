import type { OfflineSaleAccessory } from "@doza/db";

export const CASH_ATOMIZERS = [
  { volumeMl: 3, priceByn: 6 },
  { volumeMl: 5, priceByn: 10 },
  { volumeMl: 10, priceByn: 10 },
  { volumeMl: 30, priceByn: 15 },
];

export const CASH_GIFT_PACKAGING = { volumeMl: 0, priceByn: 10 };

export function cashAccessoryName(accessory: OfflineSaleAccessory, volumeMl: number) {
  if (accessory === "gift_packaging") return "Подарочная упаковка";
  return volumeMl > 0 ? `Атомайзер ${volumeMl} мл` : "Атомайзер";
}

export function cashAccessoryOption(accessory: OfflineSaleAccessory, volumeMl = 0) {
  if (accessory === "atomizer") return CASH_ATOMIZERS.find((option) => option.volumeMl === volumeMl);
  if (accessory === "gift_packaging" && volumeMl === 0) return CASH_GIFT_PACKAGING;
  return undefined;
}

export const GIFT_PACKAGING_MIN_BYN = 150;

export function canGiftPackaging(netByn: number, packagingQty: number) {
  const withoutPackaging = Math.round(netByn * 100) - packagingQty * CASH_GIFT_PACKAGING.priceByn * 100;
  return packagingQty > 0 && withoutPackaging >= GIFT_PACKAGING_MIN_BYN * 100;
}
