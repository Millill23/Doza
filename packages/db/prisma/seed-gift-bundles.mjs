import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const image = "/img/products/doza-gift-set.webp";

const gifts = [
  ["gift-rozhdestvenskiy-pirog", "Рождественский пирог", "female", 150, [
    ["Kilian", "Angels’ Share", 3],
    ["Montale", "Chocolate Greedy", 5],
    ["Montale", "Vanilla Cake", 5],
    ["Osmassino", "Cherry Sherbet", 3, ["Franck Boclet", "Vanille"]],
    ["Zadig & Voltaire", "This is Her!", 3],
  ]],
  ["gift-chernyy-smoking", "Чёрный смокинг", "male", 130, [
    ["Dior", "Sauvage", 5],
    ["Lacoste", "Essential", 5, ["Hugo Boss", "Boss Bottled Night"]],
    ["Trussardi", "Black Extreme", 3],
    ["Zadig & Voltaire", "This is Him!", 3],
    ["Dolce & Gabbana", "The One", 3],
  ]],
  ["gift-rozhdestvenskoe-utro", "Рождественское утро", "male", 60, [
    ["Calvin Klein", "CK One", 3],
    ["Armand Basi", "In Blue", 3],
    ["Hugo Boss", "Hugo Man", 5],
  ]],
  ["gift-legkiy-flirt", "Лёгкий флирт", "female", 50, [
    ["Calvin Klein", "CK One Shock", 3],
    ["Osmassino", "Kiss me", 3, ["Chloé", "Love Story"]],
    ["Versace", "Bright Crystal", 3],
  ]],
  ["gift-vishnya-v-shokolade", "Вишня в шоколаде", "female", 90, [
    ["Mancera", "Cherry Cherry", 5],
    ["Montale", "Chocolate Greedy", 5],
    ["Britney Spears", "Midnight Fantasy", 3],
    ["Calvin Klein", "CK One Shock", 3],
  ]],
  ["gift-med-i-tsvety", "Мёд и цветы", "female", 90, [
    ["Jean Paul Gaultier", "Scandal", 3],
    ["Gucci", "Bloom Profumo di Fiori", 3],
    ["Montale", "Vanilla Cake", 3],
    ["Mancera", "Indian Dream", 3],
  ]],
];

function normalize(value) {
  return value.normalize("NFD").toLowerCase().replace(/\p{M}/gu, "")
    .replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

async function main() {
  const { added, updated } = await prisma.$transaction(async (tx) => {
    const products = await tx.product.findMany({
      where: { bundleComponents: { none: {} } },
      select: {
        id: true, name: true, slug: true, isArchived: true,
        brand: { select: { name: true } },
      },
    });
    const missing = new Set();
    const resolved = gifts.map(([slug, name, gender, priceByn, parts]) => ({
      slug, name, gender, priceByn,
      components: parts.flatMap(([brand, perfume, volumeMl, previous], sortOrder) => {
        const matches = products.filter((p) =>
          normalize(p.brand.name) === normalize(brand) && normalize(p.name) === normalize(perfume),
        );
        // Archived duplicates can have stock from the initial import.
        // When there are duplicates, use the sole active catalog card.
        const candidates = matches.length > 1 ? matches.filter((p) => !p.isArchived) : matches;
        if (candidates.length !== 1) {
          missing.add([brand, perfume, matches.map((p) => p.slug).join(", ")].filter(Boolean).join(" / "));
          return [];
        }
        return [{ productId: candidates[0].id, volumeMl, sortOrder, previous }];
      }),
    }));

    if (missing.size) {
      throw new Error("Сверьте карточки компонентов в каталоге:\n" + [...missing].join("\n"));
    }

    const brand = await tx.brand.upsert({
      where: { name: "DOZA" },
      update: {},
      create: { name: "DOZA", slug: "doza" },
    });

    let added = 0;
    let updated = 0;
    for (const { slug, name, gender, priceByn, components } of resolved) {
      const existing = await tx.product.findUnique({
        where: { slug },
        select: {
          id: true,
          bundleComponents: {
            select: { productId: true, product: { select: { name: true, brand: { select: { name: true } } } } },
          },
        },
      });
      if (existing) {
        if (!existing.bundleComponents.length) throw new Error("Коллизия адреса товара: " + slug);
        for (const { productId, previous } of components) {
          if (!previous) continue;
          const [oldBrand, oldPerfume] = previous;
          const oldParts = existing.bundleComponents.filter(({ product }) =>
            normalize(product.brand.name) === normalize(oldBrand) && normalize(product.name) === normalize(oldPerfume),
          );
          const alreadyUpdated = existing.bundleComponents.some((part) => part.productId === productId);
          if (alreadyUpdated && oldParts.length === 0) continue;
          if (alreadyUpdated || oldParts.length !== 1) {
            throw new Error(`Проверьте состав «${name}»: ${oldBrand} ${oldPerfume}`);
          }
          await tx.bundleComponent.update({
            where: { bundleId_productId: { bundleId: existing.id, productId: oldParts[0].productId } },
            data: { productId },
          });
          updated++;
        }
        continue;
      }

      await tx.product.create({
        data: {
          slug, name, gender, brandId: brand.id,
          photos: { create: { url: image, sortOrder: 0 } },
          volumes: { create: {
            volumeMl: components.reduce((sum, part) => sum + part.volumeMl, 0),
            priceByn,
          } },
          bundleComponents: { createMany: { data: components.map(({ productId, volumeMl, sortOrder }) => ({
            productId, volumeMl, sortOrder,
          })) } },
        },
      });
      added++;
    }
    return { added, updated };
  });
  console.log("Добавлено подарочных наборов: " + added);
  console.log("Обновлено составов подарочных наборов: " + updated);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
