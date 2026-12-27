-- Старые чеки с атомайзером без указанного объёма хранят 0 мл.
ALTER TABLE "offline_sale_items"
  DROP CONSTRAINT "offline_sale_items_product_or_accessory_check",
  ADD CONSTRAINT "offline_sale_items_product_or_accessory_check" CHECK (
    ("product_id" IS NOT NULL AND "accessory" IS NULL)
    OR ("product_id" IS NULL AND "accessory" IS NOT NULL
      AND "atomizer_id" IS NULL AND "bundle_components" IS NULL
      AND (
        ("accessory" = 'gift_packaging' AND "volume_ml" = 0)
        OR ("accessory" = 'atomizer' AND "volume_ml" IN (0, 3, 5, 10, 30))
      ))
  );
