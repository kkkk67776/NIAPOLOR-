import type { CategoryItem, Language, MultilingualText } from '../types';

export interface MarketplaceCategoryTemplate {
  id: string;
  icon: string;
  parentId?: string;
  order: number;
  labels: MultilingualText;
  descriptions?: MultilingualText;
}

/**
 * Authoritative 10-category + 53-subcategory marketplace taxonomy for NIAPOLOR.
 * IMPORTANT:
 * - Zero image URLs are assigned here (all images remain empty until uploaded
 *   manually by the Owner through the Admin Panel).
 * - Reuses existing legacy IDs (`electronics`, `auto_parts`, `power_tools`) so
 *   all existing product assignments remain intact with zero breakage.
 * - Never auto-overwrites Firestore on startup; merged idempotently only via
 *   explicit Admin Panel action or used as read-only display labels.
 */
export const MARKETPLACE_MAIN_CATEGORIES: MarketplaceCategoryTemplate[] = [
  {
    id: 'fashion',
    icon: '👗',
    order: 1,
    labels: {
      ar: 'الأزياء والملابس',
      fr: 'Mode & Vêtements',
      en: 'Fashion & Apparel',
    },
    descriptions: {
      ar: 'ملابس رجالية ونسائية، أحذية، حقائب وإكسسوارات عصرية',
      fr: 'Vêtements homme et femme, chaussures, sacs et accessoires',
      en: "Men's & women's clothing, shoes, bags, and accessories",
    },
  },
  {
    id: 'electronics',
    icon: '📱',
    order: 2,
    labels: {
      ar: 'الإلكترونيات والتقنية',
      fr: 'Électronique & Technologie',
      en: 'Electronics & Technology',
    },
    descriptions: {
      ar: 'هواتف ذكية، حواسيب، أجهزة لوحية، سماعات وأجهزة ذكية',
      fr: 'Smartphones, ordinateurs, tablettes, casques et objets connectés',
      en: 'Smartphones, laptops, tablets, headphones, smart devices & gaming',
    },
  },
  {
    id: 'home_living',
    icon: '🏠',
    order: 3,
    labels: {
      ar: 'المنزل والمعيشة',
      fr: 'Maison & Décoration',
      en: 'Home & Living',
    },
    descriptions: {
      ar: 'أثاث، أدوات مطبخ، ديكور، إضاءة وأجهزة منزلية',
      fr: 'Mobilier, cuisine, décoration, éclairage, literie et électroménager',
      en: 'Furniture, kitchenware, home decor, lighting, bedding & appliances',
    },
  },
  {
    id: 'beauty',
    icon: '✨',
    order: 4,
    labels: {
      ar: 'الجمال والعناية الشخصية',
      fr: 'Beauté & Soins',
      en: 'Beauty & Personal Care',
    },
    descriptions: {
      ar: 'العناية بالبشرة والشعر، المكياج، العطور وأدوات التجميل',
      fr: 'Soins visage et cheveux, maquillage, parfums et accessoires beauté',
      en: 'Skincare, makeup, hair care, perfumes, grooming & beauty tools',
    },
  },
  {
    id: 'auto_parts',
    icon: '🚗',
    order: 5,
    labels: {
      ar: 'السيارات والإكسسوارات',
      fr: 'Automobile & Accessoires',
      en: 'Automotive & Accessories',
    },
    descriptions: {
      ar: 'إكسسوارات السيارات والدراجات، قطع الغيار وأدوات الصيانة',
      fr: 'Accessoires auto et moto, pièces détachées et outillage d’entretien',
      en: 'Car & motorcycle accessories, spare parts, electronics & maintenance',
    },
  },
  {
    id: 'power_tools',
    icon: '🔧',
    order: 6,
    labels: {
      ar: 'الأدوات والمعدات',
      fr: 'Outils & Équipements',
      en: 'Tools & Equipment',
    },
    descriptions: {
      ar: 'أدوات يدوية وكهربائية، معدات ورشات وتجهيزات السلامة',
      fr: 'Outils manuels et électriques, équipement d’atelier et sécurité',
      en: 'Hand tools, power tools, workshop equipment, safety gear & hardware',
    },
  },
  {
    id: 'sports_fitness',
    icon: '🏋️',
    order: 7,
    labels: {
      ar: 'الرياضة واللياقة',
      fr: 'Sports & Fitness',
      en: 'Sports & Fitness',
    },
    descriptions: {
      ar: 'معدات اللياقة، ملابس رياضية، دراجات ومستلزمات التخييم',
      fr: 'Équipements fitness, vêtements de sport, cyclisme et camping',
      en: 'Fitness equipment, sportswear, outdoor gear, cycling & camping',
    },
  },
  {
    id: 'kids_baby',
    icon: '🧸',
    order: 8,
    labels: {
      ar: 'الأطفال والألعاب والرضّع',
      fr: 'Enfants, Jouets & Bébé',
      en: 'Kids, Toys & Baby',
    },
    descriptions: {
      ar: 'مستلزمات الرضّع، ألعاب، ملابس أطفال ووسائل تعليمية',
      fr: 'Essentiels bébé, jouets, vêtements enfants, éveil et poussettes',
      en: "Baby essentials, toys, kids' clothing, learning & strollers",
    },
  },
  {
    id: 'office_stationery',
    icon: '📎',
    order: 9,
    labels: {
      ar: 'المكتب والقرطاسية',
      fr: 'Bureau & Papeterie',
      en: 'Office & Stationery',
    },
    descriptions: {
      ar: 'مستلزمات مكتبية ومدرسية، طابعات، إكسسوارات مكتب وتخزين',
      fr: 'Fournitures de bureau et scolaires, imprimantes et rangement',
      en: 'Office supplies, desk accessories, printers, school supplies & storage',
    },
  },
  {
    id: 'jewelry_luxury',
    icon: '💎',
    order: 10,
    labels: {
      ar: 'المجوهرات والفخامة',
      fr: 'Bijoux & Luxe',
      en: 'Jewelry & Luxury',
    },
    descriptions: {
      ar: 'مجوهرات، ساعات فاخرة، نظارات شمسية وإكسسوارات راقية',
      fr: 'Bijoux, montres de luxe, lunettes de soleil et accessoires premium',
      en: 'Jewelry, luxury watches, sunglasses & premium accessories',
    },
  },
];

export const MARKETPLACE_SUBCATEGORIES: MarketplaceCategoryTemplate[] = [
  // 1. Fashion & Apparel
  { id: 'fashion_mens_clothing', parentId: 'fashion', icon: '👔', order: 1, labels: { ar: 'ملابس رجالية', fr: 'Vêtements Homme', en: "Men's Clothing" } },
  { id: 'fashion_womens_clothing', parentId: 'fashion', icon: '👚', order: 2, labels: { ar: 'ملابس نسائية', fr: 'Vêtements Femme', en: "Women's Clothing" } },
  { id: 'fashion_shoes', parentId: 'fashion', icon: '👟', order: 3, labels: { ar: 'أحذية', fr: 'Chaussures', en: 'Shoes' } },
  { id: 'fashion_bags', parentId: 'fashion', icon: '👜', order: 4, labels: { ar: 'حقائب', fr: 'Sacs', en: 'Bags' } },
  { id: 'fashion_accessories', parentId: 'fashion', icon: '🧣', order: 5, labels: { ar: 'إكسسوارات', fr: 'Accessoires', en: 'Accessories' } },
  { id: 'fashion_watches', parentId: 'fashion', icon: '⌚', order: 6, labels: { ar: 'ساعات', fr: 'Montres', en: 'Watches' } },

  // 2. Electronics & Technology
  { id: 'electronics_smartphones', parentId: 'electronics', icon: '📱', order: 1, labels: { ar: 'هواتف ذكية', fr: 'Smartphones', en: 'Smartphones' } },
  { id: 'electronics_laptops', parentId: 'electronics', icon: '💻', order: 2, labels: { ar: 'حواسيب محمولة', fr: 'Ordinateurs Portables', en: 'Laptops' } },
  { id: 'electronics_tablets', parentId: 'electronics', icon: '📲', order: 3, labels: { ar: 'أجهزة لوحية', fr: 'Tablettes', en: 'Tablets' } },
  { id: 'electronics_headphones', parentId: 'electronics', icon: '🎧', order: 4, labels: { ar: 'سماعات', fr: 'Casques & Écouteurs', en: 'Headphones' } },
  { id: 'electronics_smart_devices', parentId: 'electronics', icon: '📡', order: 5, labels: { ar: 'أجهزة ذكية', fr: 'Appareils Connectés', en: 'Smart Devices' } },
  { id: 'electronics_gaming', parentId: 'electronics', icon: '🎮', order: 6, labels: { ar: 'ألعاب الفيديو', fr: 'Gaming', en: 'Gaming' } },

  // 3. Home & Living
  { id: 'home_furniture', parentId: 'home_living', icon: '🛋️', order: 1, labels: { ar: 'أثاث', fr: 'Mobilier', en: 'Furniture' } },
  { id: 'home_kitchenware', parentId: 'home_living', icon: '🍳', order: 2, labels: { ar: 'أدوات المطبخ', fr: 'Ustensiles de Cuisine', en: 'Kitchenware' } },
  { id: 'home_decor', parentId: 'home_living', icon: '🖼️', order: 3, labels: { ar: 'ديكور منزلي', fr: 'Décoration Intérieure', en: 'Home Decor' } },
  { id: 'home_lighting', parentId: 'home_living', icon: '💡', order: 4, labels: { ar: 'إضاءة', fr: 'Éclairage', en: 'Lighting' } },
  { id: 'home_bedding', parentId: 'home_living', icon: '🛏️', order: 5, labels: { ar: 'مفروشات وأسرّة', fr: 'Literie & Linge', en: 'Bedding' } },
  { id: 'home_appliances', parentId: 'home_living', icon: '🔌', order: 6, labels: { ar: 'أجهزة منزلية', fr: 'Électroménager', en: 'Appliances' } },

  // 4. Beauty & Personal Care
  { id: 'beauty_skincare', parentId: 'beauty', icon: '🧴', order: 1, labels: { ar: 'العناية بالبشرة', fr: 'Soins de la Peau', en: 'Skincare' } },
  { id: 'beauty_makeup', parentId: 'beauty', icon: '💄', order: 2, labels: { ar: 'مكياج', fr: 'Maquillage', en: 'Makeup' } },
  { id: 'beauty_hair_care', parentId: 'beauty', icon: '💇', order: 3, labels: { ar: 'العناية بالشعر', fr: 'Soins Capillaires', en: 'Hair Care' } },
  { id: 'beauty_perfumes', parentId: 'beauty', icon: '🌸', order: 4, labels: { ar: 'عطور', fr: 'Parfums', en: 'Perfumes' } },
  { id: 'beauty_grooming', parentId: 'beauty', icon: '🪒', order: 5, labels: { ar: 'العناية الشخصية والحلاقة', fr: 'Toilettage & Rasage', en: 'Grooming' } },
  { id: 'beauty_tools', parentId: 'beauty', icon: '🪞', order: 6, labels: { ar: 'أدوات التجميل', fr: 'Accessoires Beauté', en: 'Beauty Tools' } },

  // 5. Automotive & Accessories
  { id: 'auto_car_accessories', parentId: 'auto_parts', icon: '🚘', order: 1, labels: { ar: 'إكسسوارات السيارات', fr: 'Accessoires Auto', en: 'Car Accessories' } },
  { id: 'auto_motorcycle_accessories', parentId: 'auto_parts', icon: '🏍️', order: 2, labels: { ar: 'إكسسوارات الدراجات النارية', fr: 'Accessoires Moto', en: 'Motorcycle Accessories' } },
  { id: 'auto_spare_parts', parentId: 'auto_parts', icon: '⚙️', order: 3, labels: { ar: 'قطع الغيار', fr: 'Pièces Détachées', en: 'Spare Parts' } },
  { id: 'auto_car_electronics', parentId: 'auto_parts', icon: '📟', order: 4, labels: { ar: 'إلكترونيات السيارات', fr: 'Électronique Auto', en: 'Car Electronics' } },
  { id: 'auto_maintenance_tools', parentId: 'auto_parts', icon: '🧰', order: 5, labels: { ar: 'أدوات الصيانة', fr: 'Outils d’Entretien', en: 'Maintenance Tools' } },

  // 6. Tools & Equipment
  { id: 'tools_hand_tools', parentId: 'power_tools', icon: '🔨', order: 1, labels: { ar: 'أدوات يدوية', fr: 'Outils à Main', en: 'Hand Tools' } },
  { id: 'tools_power_tools', parentId: 'power_tools', icon: '⚡', order: 2, labels: { ar: 'أدوات كهربائية', fr: 'Outils Électroportatifs', en: 'Power Tools' } },
  { id: 'tools_workshop_equipment', parentId: 'power_tools', icon: '🏭', order: 3, labels: { ar: 'معدات الورشات', fr: 'Équipement d’Atelier', en: 'Workshop Equipment' } },
  { id: 'tools_safety_gear', parentId: 'power_tools', icon: '🦺', order: 4, labels: { ar: 'معدات السلامة', fr: 'Équipements de Sécurité', en: 'Safety Gear' } },
  { id: 'tools_hardware', parentId: 'power_tools', icon: '🔩', order: 5, labels: { ar: 'خردوات ومثبتات', fr: 'Quincaillerie', en: 'Hardware' } },

  // 7. Sports & Fitness
  { id: 'sports_fitness_equipment', parentId: 'sports_fitness', icon: '🏋️', order: 1, labels: { ar: 'معدات اللياقة البدنية', fr: 'Équipements Fitness', en: 'Fitness Equipment' } },
  { id: 'sports_sportswear', parentId: 'sports_fitness', icon: '🏃', order: 2, labels: { ar: 'ملابس رياضية', fr: 'Vêtements de Sport', en: 'Sportswear' } },
  { id: 'sports_outdoor_gear', parentId: 'sports_fitness', icon: '🥾', order: 3, labels: { ar: 'مستلزمات الأنشطة الخارجية', fr: 'Équipements Outdoor', en: 'Outdoor Gear' } },
  { id: 'sports_cycling', parentId: 'sports_fitness', icon: '🚴', order: 4, labels: { ar: 'ركوب الدراجات', fr: 'Cyclisme', en: 'Cycling' } },
  { id: 'sports_camping', parentId: 'sports_fitness', icon: '⛺', order: 5, labels: { ar: 'التخييم', fr: 'Camping', en: 'Camping' } },

  // 8. Kids, Toys & Baby
  { id: 'kids_baby_essentials', parentId: 'kids_baby', icon: '🍼', order: 1, labels: { ar: 'مستلزمات الرضّع', fr: 'Essentiels Bébé', en: 'Baby Essentials' } },
  { id: 'kids_toys', parentId: 'kids_baby', icon: '🎲', order: 2, labels: { ar: 'ألعاب', fr: 'Jouets', en: 'Toys' } },
  { id: 'kids_clothing', parentId: 'kids_baby', icon: '👕', order: 3, labels: { ar: 'ملابس الأطفال', fr: 'Vêtements Enfants', en: "Kids' Clothing" } },
  { id: 'kids_learning', parentId: 'kids_baby', icon: '📚', order: 4, labels: { ar: 'التعليم والتنمية', fr: 'Éveil & Éducation', en: 'Learning & Education' } },
  { id: 'kids_strollers', parentId: 'kids_baby', icon: '👶', order: 5, labels: { ar: 'عربات الأطفال', fr: 'Poussettes', en: 'Strollers' } },

  // 9. Office & Stationery
  { id: 'office_supplies', parentId: 'office_stationery', icon: '🗂️', order: 1, labels: { ar: 'مستلزمات مكتبية', fr: 'Fournitures de Bureau', en: 'Office Supplies' } },
  { id: 'office_desk_accessories', parentId: 'office_stationery', icon: '🖊️', order: 2, labels: { ar: 'إكسسوارات المكتب', fr: 'Accessoires de Bureau', en: 'Desk Accessories' } },
  { id: 'office_printers', parentId: 'office_stationery', icon: '🖨️', order: 3, labels: { ar: 'طابعات', fr: 'Imprimantes', en: 'Printers' } },
  { id: 'office_school_supplies', parentId: 'office_stationery', icon: '🎒', order: 4, labels: { ar: 'أدوات مدرسية', fr: 'Fournitures Scolaires', en: 'School Supplies' } },
  { id: 'office_storage', parentId: 'office_stationery', icon: '🗄️', order: 5, labels: { ar: 'التنظيم والتخزين', fr: 'Rangement & Archivage', en: 'Storage' } },

  // 10. Jewelry & Luxury
  { id: 'jewelry_fine', parentId: 'jewelry_luxury', icon: '💍', order: 1, labels: { ar: 'مجوهرات', fr: 'Bijoux', en: 'Jewelry' } },
  { id: 'jewelry_luxury_watches', parentId: 'jewelry_luxury', icon: '⌚', order: 2, labels: { ar: 'ساعات فاخرة', fr: 'Montres de Luxe', en: 'Luxury Watches' } },
  { id: 'jewelry_sunglasses', parentId: 'jewelry_luxury', icon: '🕶️', order: 3, labels: { ar: 'نظارات شمسية', fr: 'Lunettes de Soleil', en: 'Sunglasses' } },
  { id: 'jewelry_premium_accessories', parentId: 'jewelry_luxury', icon: '👑', order: 4, labels: { ar: 'إكسسوارات فاخرة', fr: 'Accessoires Premium', en: 'Premium Accessories' } },
];

export const ALL_MARKETPLACE_CATEGORY_TEMPLATES: MarketplaceCategoryTemplate[] = [
  ...MARKETPLACE_MAIN_CATEGORIES,
  ...MARKETPLACE_SUBCATEGORIES,
];

export const MARKETPLACE_TEMPLATE_MAP: Record<string, MarketplaceCategoryTemplate> =
  Object.fromEntries(ALL_MARKETPLACE_CATEGORY_TEMPLATES.map((tpl) => [tpl.id, tpl]));

export function templateToCategoryItem(tpl: MarketplaceCategoryTemplate): CategoryItem {
  return {
    id: tpl.id,
    label: tpl.labels.ar,
    labels: { ...tpl.labels },
    icon: tpl.icon,
    ...(tpl.descriptions
      ? {
          desc: tpl.descriptions.ar,
          descriptions: { ...tpl.descriptions },
        }
      : {}),
    ...(tpl.parentId ? { parentId: tpl.parentId } : {}),
    order: tpl.order,
    visible: true,
    // imageUrl intentionally omitted — Owner uploads manually via Admin Panel
  };
}

/**
 * Resolves the localized display label for a category or subcategory.
 * Admin-edited `cat.labels[lang]` takes highest priority so Owner edits always win.
 */
export function resolveCategoryLabel(
  cat: Pick<CategoryItem, 'id' | 'label' | 'labels'>,
  language: Language,
  tCategories?: Record<string, string>
): string {
  const custom = cat.labels?.[language]?.trim();
  if (custom) return custom;
  if (tCategories && typeof tCategories[cat.id] === 'string' && tCategories[cat.id].trim()) {
    return tCategories[cat.id];
  }
  const tpl = MARKETPLACE_TEMPLATE_MAP[cat.id];
  if (tpl?.labels?.[language]) return tpl.labels[language];
  return cat.labels?.ar?.trim() || cat.label?.trim() || cat.id;
}

export function sortCategories(list: CategoryItem[]): CategoryItem[] {
  return list
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const oa = typeof a.item.order === 'number' && Number.isFinite(a.item.order) ? a.item.order : 10000 + a.idx;
      const ob = typeof b.item.order === 'number' && Number.isFinite(b.item.order) ? b.item.order : 10000 + b.idx;
      if (oa !== ob) return oa - ob;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

/**
 * Returns a Set containing `categoryId` plus all direct/nested subcategory IDs under it.
 */
export function getCategoryDescendantIds(categories: CategoryItem[], categoryId: string): Set<string> {
  const result = new Set<string>([categoryId]);
  let expanded = true;
  let guard = 0;
  while (expanded && guard < 10) {
    expanded = false;
    guard++;
    for (const c of categories) {
      if (c.parentId && result.has(c.parentId) && !result.has(c.id)) {
        result.add(c.id);
        expanded = true;
      }
    }
  }
  return result;
}

function normalizeNameKey(raw: string | undefined): string {
  return (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Safe, idempotent migration helper:
 * - Preserves ALL existing categories and ALL admin edits untouched.
 * - Never overwrites labels, images, icons, order, or visibility of existing items.
 * - Avoids duplicate IDs and duplicate sibling names across ar/fr/en.
 * - Never assigns placeholder imageUrl values.
 */
export function mergeMissingMarketplaceCategories(existing: CategoryItem[]): {
  categories: CategoryItem[];
  addedCount: number;
  addedMainCount: number;
  addedSubCount: number;
} {
  const safeExisting = Array.isArray(existing) ? existing.map((c) => ({ ...c })) : [];
  const existingIds = new Set(safeExisting.map((c) => c.id.trim().toLowerCase()));
  const existingNameKeys = new Set<string>();

  for (const c of safeExisting) {
    const scope = (c.parentId || '').trim().toLowerCase();
    for (const candidate of [c.label, c.labels?.ar, c.labels?.fr, c.labels?.en]) {
      const k = normalizeNameKey(candidate);
      if (k) existingNameKeys.add(`${scope}::${k}`);
    }
  }

  let maxMainOrder = safeExisting
    .filter((c) => !c.parentId && c.id !== 'all')
    .reduce((m, c) => (typeof c.order === 'number' && Number.isFinite(c.order) ? Math.max(m, c.order) : m), 0);

  const additions: CategoryItem[] = [];
  let addedMainCount = 0;
  let addedSubCount = 0;

  for (const tpl of MARKETPLACE_MAIN_CATEGORIES) {
    const idKey = tpl.id.toLowerCase();
    if (existingIds.has(idKey)) continue;
    const dupName = [tpl.labels.ar, tpl.labels.fr, tpl.labels.en].some((n) =>
      existingNameKeys.has(`::${normalizeNameKey(n)}`)
    );
    if (dupName) continue;

    maxMainOrder += 1;
    const item = templateToCategoryItem(tpl);
    item.order = maxMainOrder;
    additions.push(item);
    existingIds.add(idKey);
    for (const n of [tpl.labels.ar, tpl.labels.fr, tpl.labels.en]) {
      existingNameKeys.add(`::${normalizeNameKey(n)}`);
    }
    addedMainCount += 1;
  }

  for (const tpl of MARKETPLACE_SUBCATEGORIES) {
    const idKey = tpl.id.toLowerCase();
    const parentKey = (tpl.parentId || '').toLowerCase();
    if (existingIds.has(idKey)) continue;
    if (!parentKey || !existingIds.has(parentKey)) continue;

    const dupName = [tpl.labels.ar, tpl.labels.fr, tpl.labels.en].some((n) =>
      existingNameKeys.has(`${parentKey}::${normalizeNameKey(n)}`)
    );
    if (dupName) continue;

    const item = templateToCategoryItem(tpl);
    additions.push(item);
    existingIds.add(idKey);
    for (const n of [tpl.labels.ar, tpl.labels.fr, tpl.labels.en]) {
      existingNameKeys.add(`${parentKey}::${normalizeNameKey(n)}`);
    }
    addedSubCount += 1;
  }

  return {
    categories: [...safeExisting, ...additions],
    addedCount: additions.length,
    addedMainCount,
    addedSubCount,
  };
}
