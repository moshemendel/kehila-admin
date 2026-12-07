// Mirrors kehila-app's services/businesses.ts — keep the keys and groups in sync.
import type { BusinessDepartment, BusinessType, FoodType, KosherCertificate } from '../types';

/** Meat / dairy / pareve — set on certificates and departments only. */
export const FOOD_TYPES: { key: FoodType; label: string }[] = [
  { key: 'meat', label: 'בשרי' },
  { key: 'dairy', label: 'חלבי' },
  { key: 'pareve', label: 'פרווה' },
];

/** What the active, unexpired certificates and the departments state. Same rule as the app. */
export function businessFoodTypes(r: { kosherCertificates?: KosherCertificate[]; departments?: BusinessDepartment[] }): FoodType[] {
  const today = new Date().toISOString().slice(0, 10);
  const found = new Set<FoodType>();
  for (const c of r.kosherCertificates ?? []) {
    if (!c.isActive || (c.validUntil && c.validUntil < today)) continue;
    c.foodTypes?.forEach(t => found.add(t));
  }
  for (const d of r.departments ?? []) d.foodTypes?.forEach(t => found.add(t));
  return FOOD_TYPES.map(t => t.key).filter(k => found.has(k));
}

export const BUSINESS_TYPES: { key: BusinessType; label: string }[] = [
  { key: 'serving', label: 'מסעדה / בית קפה' },
  { key: 'store', label: 'חנות מזון' },
  { key: 'catering', label: 'קייטרינג' },
  { key: 'hall', label: 'אולם אירועים' },
  { key: 'factory', label: 'מפעל' },
  { key: 'other', label: 'אחר (מלון, בילוי, מוסדות)' },
];

export const CATEGORY_LABELS: Record<string, string> = {
  pizza: 'פיצה', italian: 'איטלקי', burger: 'המבורגר', grill: 'שיפודים וגריל', shawarma: 'שווארמה',
  falafel: 'פלאפל וחומוס', asian: 'אסייתי וסושי', homefood: 'אוכל ביתי', fastfood: 'מזון מהיר',
  cafe: 'קפה', bakery: 'מאפייה', icecream: 'גלידה וקינוחים',
  butcher: 'אטליז', fish: 'דגים', produce: 'פירות וירקות', grocery: 'סופר ומכולת', deli: 'מעדנייה',
  prepared: 'אוכל מוכן', nuts: 'פיצוחים', wine: 'יין',
  vegan: 'טבעוני', vegetarian: 'צמחוני', glutenfree: 'ללא גלוטן',
};

const FOOD = ['pizza', 'italian', 'burger', 'grill', 'shawarma', 'falafel', 'asian', 'homefood', 'fastfood', 'fish', 'cafe', 'bakery', 'icecream'];
const STORE = ['butcher', 'fish', 'produce', 'grocery', 'deli', 'bakery', 'prepared', 'nuts', 'wine'];
export const DIET_CATEGORIES = ['vegan', 'vegetarian', 'glutenfree'];

export function kindCategoriesFor(types: BusinessType[]): string[] {
  return [...new Set(types.flatMap(t => t === 'store' ? STORE
    : t === 'serving' || t === 'catering' ? FOOD
    : [...FOOD, ...STORE]))];
}

/** A list that no longer contains businessType was left behind by an editor that
 *  only knows the single field, so that field wins. Same rule as the app. */
export function businessTypesOf(r: { businessType?: BusinessType; businessTypes?: BusinessType[] }): BusinessType[] {
  const main = r.businessType ?? 'serving';
  return r.businessTypes?.includes(main) ? r.businessTypes : [main];
}

/** meat/dairy/pareve once lived in `categories`: kept in the data, never shown. */
export const isLegacyFoodTypeKey = (k: string) => k === 'meat' || k === 'dairy' || k === 'pareve';

export const allCategoryKeys = (r: { categories?: string[]; category?: string }): string[] =>
  r.categories?.length ? r.categories : r.category ? [r.category] : [];

export const categoryText = (r: { categories?: string[]; category?: string }): string =>
  allCategoryKeys(r).filter(k => !isLegacyFoodTypeKey(k)).map(k => CATEGORY_LABELS[k] ?? k).join(', ');

/** Excel cell ("פיצה, טבעוני" or keys) → category keys; unknown words are dropped. */
export function parseCategories(cell: string): string[] {
  const byLabel = Object.fromEntries(Object.entries(CATEGORY_LABELS).map(([k, v]) => [v, k]));
  return cell.split(/[,;]/).map(w => w.trim()).map(w => byLabel[w] ?? (CATEGORY_LABELS[w] ? w : '')).filter(Boolean);
}

export const foodTypesText = (r: Parameters<typeof businessFoodTypes>[0]): string =>
  businessFoodTypes(r).map(k => FOOD_TYPES.find(t => t.key === k)!.label).join(', ');

export const businessTypesText = (r: Parameters<typeof businessTypesOf>[0]): string =>
  businessTypesOf(r).map(k => BUSINESS_TYPES.find(t => t.key === k)?.label ?? k).join(', ');
