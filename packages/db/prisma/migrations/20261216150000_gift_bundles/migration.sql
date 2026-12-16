CREATE TABLE "bundle_components" (
    "bundle_id" INTEGER NOT NULL,
    "product_id" INTEGER NOT NULL,
    "volume_ml" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL,

    CONSTRAINT "bundle_components_pkey" PRIMARY KEY ("bundle_id", "product_id"),
    CONSTRAINT "bundle_components_volume_check" CHECK ("volume_ml" > 0),
    CONSTRAINT "bundle_components_no_self_check" CHECK ("bundle_id" <> "product_id"),
    CONSTRAINT "bundle_components_bundle_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "bundle_components_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "bundle_components_product_id_idx" ON "bundle_components"("product_id");

ALTER TABLE "order_items" ADD COLUMN "bundle_components" JSONB;
ALTER TABLE "offline_sale_items" ADD COLUMN "bundle_components" JSONB;

CREATE TABLE "order_stock_reservations" (
    "order_id" INTEGER NOT NULL,
    "product_id" INTEGER NOT NULL,
    "quantity_ml" INTEGER NOT NULL,
    CONSTRAINT "order_stock_reservations_pkey" PRIMARY KEY ("order_id", "product_id"),
    CONSTRAINT "order_stock_reservations_quantity_check" CHECK ("quantity_ml" > 0),
    CONSTRAINT "order_stock_reservations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "order_stock_reservations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "order_stock_reservations_product_id_idx" ON "order_stock_reservations"("product_id");
