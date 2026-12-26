export const VALID_DIETS = ["veg", "nonveg", "jain", "eggetarian"] as const;
export type Diet = (typeof VALID_DIETS)[number];

export const VALID_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;
export type Allergen = (typeof VALID_ALLERGENS)[number];

export const VALID_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;
export type City = (typeof VALID_CITIES)[number];

const CITY_ALIASES: Record<string, City> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  ncr: "Delhi",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
  poona: "Pune",
};

const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg",
  vegetarian: "veg",
  nonveg: "nonveg",
  "non-veg": "nonveg",
  "non_veg": "nonveg",
  "non vegetarian": "nonveg",
  jain: "jain",
  egg: "eggetarian",
  eggetarian: "eggetarian",
  eggitarian: "eggetarian",
};

const ALLERGEN_ALIASES: Record<string, Allergen> = {
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  egg: "egg",
  eggs: "egg",
  gluten: "gluten",
  wheat: "gluten",
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  tree_nuts: "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nuts: "tree_nut",
};

export function normalizeCity(input: string): City | null {
  const key = input.trim().toLowerCase();
  return CITY_ALIASES[key] ?? null;
}

export function normalizeDiet(input: string): Diet | null {
  const key = input.trim().toLowerCase();
  return DIET_ALIASES[key] ?? null;
}

export function normalizeAllergen(input: string): Allergen | null {
  const key = input.trim().toLowerCase();
  return ALLERGEN_ALIASES[key] ?? null;
}

export function normalizeAllergens(inputs: string[]): { valid: Allergen[]; invalid: string[] } {
  const validSet = new Set<Allergen>();
  const invalid: string[] = [];
  for (const raw of inputs) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const norm = normalizeAllergen(raw);
    if (norm) validSet.add(norm);
    else invalid.push(raw);
  }
  return { valid: [...validSet].sort(), invalid };
}
