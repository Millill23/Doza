CREATE TYPE "OfflineSaleAccessory" AS ENUM ('atomizer', 'gift_packaging');

ALTER TABLE "offline_sale_items"
  ALTER COLUMN "product_id" DROP NOT NULL,
  ADD COLUMN "accessory" "OfflineSaleAccessory",
  ADD CONSTRAINT "offline_sale_items_product_or_accessory_check" CHECK (
    ("product_id" IS NOT NULL AND "accessory" IS NULL)
    OR ("product_id" IS NULL AND "accessory" IS NOT NULL AND "volume_ml" = 0
      AND "atomizer_id" IS NULL AND "bundle_components" IS NULL)
  );
