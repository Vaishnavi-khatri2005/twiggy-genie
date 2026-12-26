import type { Allergen, Diet } from "../utils/normalizers.js";

export interface DishSafetySubject {
  id: string;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  allergens: Allergen[];
}

export interface DietaryCheckResult {
  allowed: boolean;
  dietViolation: string | null;
  allergenViolations: Allergen[];
  reasons: string[];
}

export function checkDishSafety(
  dish: DishSafetySubject,
  userDiet: Diet,
  userAllergens: Allergen[]
): DietaryCheckResult {
  let dietViolation: string | null = null;
  const reasons: string[] = [];

  if (userDiet === "veg" && dish.vegType !== "veg") {
    dietViolation = `Dish '${dish.name}' (${dish.vegType}) violates vegetarian diet`;
    reasons.push(dietViolation);
  } else if (userDiet === "jain" && (dish.vegType !== "veg" || !dish.jainFriendly)) {
    dietViolation = `Dish '${dish.name}' is not Jain-friendly`;
    reasons.push(dietViolation);
  } else if (userDiet === "eggetarian" && dish.vegType === "nonveg") {
    dietViolation = `Dish '${dish.name}' (nonveg) violates eggetarian diet`;
    reasons.push(dietViolation);
  }

  const allergenSet = new Set(userAllergens);
  const allergenViolations = dish.allergens.filter((a) => allergenSet.has(a));
  if (allergenViolations.length > 0) {
    reasons.push(
      `Dish '${dish.name}' contains restricted allergen(s): ${allergenViolations.join(", ")}`
    );
  }

  return {
    allowed: dietViolation === null && allergenViolations.length === 0,
    dietViolation,
    allergenViolations,
    reasons,
  };
}
