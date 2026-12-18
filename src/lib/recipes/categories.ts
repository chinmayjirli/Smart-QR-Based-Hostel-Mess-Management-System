export const INGREDIENT_DISPLAY_CATEGORIES = [
  "Vegetables",
  "Pulses & Grains",
  "Spices & Seasonings",
  "Other Ingredients",
] as const;

export type IngredientDisplayCategory = (typeof INGREDIENT_DISPLAY_CATEGORIES)[number];

const VEGETABLE_KEYWORDS = [
  "potato",
  "tomato",
  "onion",
  "carrot",
  "beans",
  "french beans",
  "peas",
  "green peas",
  "beetroot",
  "brinjal",
  "eggplant",
  "cabbage",
  "cauliflower",
  "cucumber",
  "drumstick",
  "moringa",
  "okra",
  "bhindi",
  "ladies finger",
  "pumpkin",
  "spinach",
  "palak",
  "chow chow",
  "vegetable",
  "vegetables",
  "mint",
  "coriander leaf",
  "lemon",
];

const PULSE_GRAIN_KEYWORDS = [
  "rice",
  "basmati",
  "sona masoori",
  "idli rice",
  "dosa rice",
  "raw rice",
  "poha",
  "flattened rice",
  "avalakki",
  "rava",
  "semolina",
  "vermicelli",
  "semiya",
  "wheat",
  "atta",
  "flour",
  "maida",
  "dal",
  "toor",
  "moong",
  "urad",
  "chana",
  "chickpea",
  "gram",
  "dalia",
  "soya",
  "soyabean",
  "batter",
];

const SPICE_SEASONING_KEYWORDS = [
  "spice",
  "masala",
  "mustard",
  "cumin",
  "turmeric",
  "chilli",
  "pepper",
  "peppercorn",
  "curry leaf",
  "curry leaves",
  "ginger",
  "garlic",
  "fennel",
  "cinnamon",
  "fenugreek",
  "bay leaf",
  "kasuri methi",
  "tamarind",
  "salt",
  "jaggery",
  "sugar",
  "tempering",
  "coriander",
  "cardamom",
];

/**
 * Deterministic display categorization helper for real DB recipe ingredients.
 * Never invents ingredients or alters quantities/units.
 */
export function categorizeIngredientForDisplay(
  ingredientName: string
): IngredientDisplayCategory {
  const lower = ingredientName.trim().toLowerCase();

  if (VEGETABLE_KEYWORDS.some((kw) => lower.includes(kw))) {
    return "Vegetables";
  }

  // Distinguish tempering spice phrases like "mustard & urad dal tempering" from base pulses
  if (
    lower.includes("tempering") ||
    SPICE_SEASONING_KEYWORDS.some((kw) => lower.includes(kw))
  ) {
    // Unless the primary base is clearly a grain/pulse flour/rice/dal without masala/tempering
    if (
      lower.includes("masala") ||
      lower.includes("tempering") ||
      lower.includes("spice") ||
      lower.includes("salt") ||
      lower.includes("powder") ||
      lower.includes("chilli") ||
      lower.includes("turmeric") ||
      lower.includes("cumin") ||
      lower.includes("tamarind") ||
      lower.includes("ginger") ||
      lower.includes("garlic") ||
      lower.includes("coriander") ||
      lower.includes("curry leaves") ||
      lower.includes("fenugreek") ||
      lower.includes("fennel") ||
      lower.includes("cinnamon") ||
      lower.includes("pepper") ||
      lower.includes("bay leaf") ||
      lower.includes("kasuri methi") ||
      lower.includes("sugar") ||
      lower.includes("jaggery")
    ) {
      return "Spices & Seasonings";
    }
  }

  if (PULSE_GRAIN_KEYWORDS.some((kw) => lower.includes(kw))) {
    return "Pulses & Grains";
  }

  if (SPICE_SEASONING_KEYWORDS.some((kw) => lower.includes(kw))) {
    return "Spices & Seasonings";
  }

  return "Other Ingredients";
}
