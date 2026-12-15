import { MealType, RecipeStatus } from "@prisma/client";
import type { RecipeIngredientInput } from "@/lib/recipes/validation";

export const SAMPLE_UNVERIFIED_PREP_NOTE =
  "Sample unverified baseline — verify actual kitchen yields and approve as ADMIN before use in procurement.";

export interface SampleRecipeSpec {
  displayName: string;
  mealCategory: MealType;
  isVegetarian: true;
  status: typeof RecipeStatus.SAMPLE_UNVERIFIED;
  description: string;
  prepNotes: string;
  ingredients: readonly RecipeIngredientInput[];
}

const SAMPLE_SPECS_RAW: ReadonlyArray<{
  displayName: string;
  mealCategory: MealType;
  description: string;
  ingredients: readonly RecipeIngredientInput[];
}> = [
  {
    displayName: "Aloo Beans Palya",
    mealCategory: MealType.LUNCH,
    description: "Dry spiced potato and French beans stir-fry with mustard and coconut.",
    ingredients: [
      { name: "Potato", quantityPerServing: 45, unit: "g" },
      { name: "French Beans", quantityPerServing: 40, unit: "g" },
      { name: "Grated Coconut", quantityPerServing: 8, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 4, unit: "ml" },
      { name: "Mustard Seeds & Curry Leaves", quantityPerServing: 2, unit: "g" },
    ],
  },
  {
    displayName: "Aloo Matar Masala",
    mealCategory: MealType.DINNER,
    description: "North Indian onion-tomato gravy with potatoes and green peas.",
    ingredients: [
      { name: "Potato", quantityPerServing: 55, unit: "g" },
      { name: "Green Peas", quantityPerServing: 30, unit: "g" },
      { name: "Tomato", quantityPerServing: 30, unit: "g" },
      { name: "Onion", quantityPerServing: 25, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
    ],
  },
  {
    displayName: "Aloo Paratha",
    mealCategory: MealType.BREAKFAST,
    description: "Whole wheat flatbread stuffed with spiced mashed potatoes.",
    ingredients: [
      { name: "Whole Wheat Flour (Atta)", quantityPerServing: 85, unit: "g" },
      { name: "Potato", quantityPerServing: 70, unit: "g" },
      { name: "Onion", quantityPerServing: 15, unit: "g" },
      { name: "Cooking Oil / Ghee", quantityPerServing: 8, unit: "ml" },
      { name: "Coriander & Spice Mix", quantityPerServing: 3, unit: "g" },
    ],
  },
  {
    displayName: "Avalakki (Poha)",
    mealCategory: MealType.BREAKFAST,
    description: "Tempered flattened rice with turmeric, onions, and curry leaves.",
    ingredients: [
      { name: "Thick Poha (Flattened Rice)", quantityPerServing: 70, unit: "g" },
      { name: "Onion", quantityPerServing: 25, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
      { name: "Green Chilli & Curry Leaves", quantityPerServing: 3, unit: "g" },
      { name: "Turmeric & Salt", quantityPerServing: 2, unit: "g" },
    ],
  },
  {
    displayName: "Banana",
    mealCategory: MealType.BREAKFAST,
    description: "Fresh whole banana served as breakfast accompaniment.",
    ingredients: [{ name: "Banana (Yelakki / Robusta)", quantityPerServing: 1, unit: "pcs" }],
  },
  {
    displayName: "Beans Carrot Palya",
    mealCategory: MealType.LUNCH,
    description: "Steamed beans and carrot poriyal tempered with mustard and coconut.",
    ingredients: [
      { name: "French Beans", quantityPerServing: 35, unit: "g" },
      { name: "Carrot", quantityPerServing: 35, unit: "g" },
      { name: "Grated Coconut", quantityPerServing: 8, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 4, unit: "ml" },
    ],
  },
  {
    displayName: "Beans Palya",
    mealCategory: MealType.LUNCH,
    description: "Karnataka-style chopped green beans stir-fry with grated coconut.",
    ingredients: [
      { name: "French Beans", quantityPerServing: 65, unit: "g" },
      { name: "Grated Coconut", quantityPerServing: 10, unit: "g" },
      { name: "Onion", quantityPerServing: 15, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 4, unit: "ml" },
    ],
  },
  {
    displayName: "Beetroot Palya",
    mealCategory: MealType.LUNCH,
    description: "Finely chopped beetroot sautéed with mustard seeds and coconut.",
    ingredients: [
      { name: "Beetroot", quantityPerServing: 65, unit: "g" },
      { name: "Grated Coconut", quantityPerServing: 10, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 4, unit: "ml" },
      { name: "Mustard & Urad Dal Tempering", quantityPerServing: 2, unit: "g" },
    ],
  },
  {
    displayName: "Bisibele Bath",
    mealCategory: MealType.LUNCH,
    description: "Traditional Karnataka rice, toor dal, mixed vegetable, and spice medley.",
    ingredients: [
      { name: "Sona Masoori Rice", quantityPerServing: 70, unit: "g" },
      { name: "Toor Dal", quantityPerServing: 35, unit: "g" },
      { name: "Mixed Vegetables (Carrot, Beans, Peas)", quantityPerServing: 50, unit: "g" },
      { name: "Bisibele Bath Masala & Tamarind", quantityPerServing: 12, unit: "g" },
      { name: "Ghee / Cooking Oil", quantityPerServing: 8, unit: "ml" },
    ],
  },
  {
    displayName: "Boondi Raita",
    mealCategory: MealType.LUNCH,
    description: "Chilled whisked curd folded with crisp gram-flour boondi and cumin.",
    ingredients: [
      { name: "Fresh Curd", quantityPerServing: 80, unit: "ml" },
      { name: "Kara Boondi", quantityPerServing: 15, unit: "g" },
      { name: "Roasted Cumin & Salt", quantityPerServing: 2, unit: "g" },
    ],
  },
  {
    displayName: "Brinjal Palya",
    mealCategory: MealType.LUNCH,
    description: "Sautéed brinjal cubes cooked with regional spice powder and onions.",
    ingredients: [
      { name: "Brinjal (Eggplant)", quantityPerServing: 75, unit: "g" },
      { name: "Onion", quantityPerServing: 20, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
      { name: "Masala Powder & Curry Leaves", quantityPerServing: 4, unit: "g" },
    ],
  },
  {
    displayName: "Buttermilk",
    mealCategory: MealType.LUNCH,
    description: "Lightly spiced churned buttermilk with ginger, coriander, and salt.",
    ingredients: [
      { name: "Curd", quantityPerServing: 45, unit: "ml" },
      { name: "Chilled Water", quantityPerServing: 120, unit: "ml" },
      { name: "Ginger, Coriander & Salt", quantityPerServing: 3, unit: "g" },
    ],
  },
  {
    displayName: "Cabbage Palya",
    mealCategory: MealType.LUNCH,
    description: "Shredded cabbage sautéed with green chillies, split dal, and coconut.",
    ingredients: [
      { name: "Cabbage", quantityPerServing: 70, unit: "g" },
      { name: "Grated Coconut", quantityPerServing: 8, unit: "g" },
      { name: "Chana Dal & Mustard Tempering", quantityPerServing: 4, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 4, unit: "ml" },
    ],
  },
  {
    displayName: "Chana Masala",
    mealCategory: MealType.DINNER,
    description: "Chickpeas simmered in tangy spiced onion-tomato gravy.",
    ingredients: [
      { name: "Kabuli Chana (Dry Chickpeas)", quantityPerServing: 45, unit: "g" },
      { name: "Tomato", quantityPerServing: 35, unit: "g" },
      { name: "Onion", quantityPerServing: 25, unit: "g" },
      { name: "Chana Masala & Ginger-Garlic", quantityPerServing: 6, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
    ],
  },
  {
    displayName: "Chapati",
    mealCategory: MealType.LUNCH,
    description: "Soft whole wheat flatbread served alongside lunch and dinner curries.",
    ingredients: [
      { name: "Whole Wheat Flour (Atta)", quantityPerServing: 70, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 4, unit: "ml" },
      { name: "Salt", quantityPerServing: 1, unit: "g" },
    ],
  },
  {
    displayName: "Chutney",
    mealCategory: MealType.BREAKFAST,
    description: "South Indian coconut and roasted gram chutney tempered with mustard.",
    ingredients: [
      { name: "Fresh Coconut", quantityPerServing: 25, unit: "g" },
      { name: "Roasted Gram (Dalia)", quantityPerServing: 12, unit: "g" },
      { name: "Green Chilli & Ginger", quantityPerServing: 3, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 2, unit: "ml" },
    ],
  },
  {
    displayName: "Coconut Chutney",
    mealCategory: MealType.BREAKFAST,
    description: "Fresh ground white coconut chutney with curry leaf tempering.",
    ingredients: [
      { name: "Fresh Coconut", quantityPerServing: 30, unit: "g" },
      { name: "Roasted Gram (Dalia)", quantityPerServing: 10, unit: "g" },
      { name: "Green Chilli & Curry Leaves", quantityPerServing: 3, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 2, unit: "ml" },
    ],
  },
  {
    displayName: "Cucumber Raita",
    mealCategory: MealType.DINNER,
    description: "Cool diced cucumber mixed into lightly salted curd.",
    ingredients: [
      { name: "Fresh Curd", quantityPerServing: 75, unit: "ml" },
      { name: "Cucumber", quantityPerServing: 35, unit: "g" },
      { name: "Roasted Cumin & Salt", quantityPerServing: 2, unit: "g" },
    ],
  },
  {
    displayName: "Curd",
    mealCategory: MealType.LUNCH,
    description: "Plain fresh set curd served per portion.",
    ingredients: [{ name: "Fresh Set Curd", quantityPerServing: 90, unit: "ml" }],
  },
  {
    displayName: "Dal",
    mealCategory: MealType.LUNCH,
    description: "Mild home-style boiled toor dal tempered with cumin and turmeric.",
    ingredients: [
      { name: "Toor Dal", quantityPerServing: 35, unit: "g" },
      { name: "Tomato", quantityPerServing: 15, unit: "g" },
      { name: "Cooking Oil / Ghee", quantityPerServing: 3, unit: "ml" },
      { name: "Turmeric & Cumin Seeds", quantityPerServing: 2, unit: "g" },
    ],
  },
  {
    displayName: "Dal Fry",
    mealCategory: MealType.DINNER,
    description: "Toor and moong dal tempered with browned onions, garlic, and tomatoes.",
    ingredients: [
      { name: "Toor & Moong Dal", quantityPerServing: 40, unit: "g" },
      { name: "Onion", quantityPerServing: 20, unit: "g" },
      { name: "Tomato", quantityPerServing: 20, unit: "g" },
      { name: "Cooking Oil / Ghee", quantityPerServing: 5, unit: "ml" },
      { name: "Cumin, Garlic & Spice Mix", quantityPerServing: 4, unit: "g" },
    ],
  },
  {
    displayName: "Dal Palak",
    mealCategory: MealType.LUNCH,
    description: "Nutritious yellow lentils cooked with fresh chopped spinach leaves.",
    ingredients: [
      { name: "Toor Dal", quantityPerServing: 35, unit: "g" },
      { name: "Spinach (Palak)", quantityPerServing: 45, unit: "g" },
      { name: "Tomato & Garlic", quantityPerServing: 15, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 4, unit: "ml" },
    ],
  },
  {
    displayName: "Dal Tadka",
    mealCategory: MealType.LUNCH,
    description: "Yellow dal finished with sizzling cumin, garlic, and dried red chilli tempering.",
    ingredients: [
      { name: "Toor Dal", quantityPerServing: 38, unit: "g" },
      { name: "Onion & Tomato", quantityPerServing: 25, unit: "g" },
      { name: "Cooking Oil / Ghee", quantityPerServing: 5, unit: "ml" },
      { name: "Cumin, Garlic & Red Chilli", quantityPerServing: 3, unit: "g" },
    ],
  },
  {
    displayName: "Drumstick Sambar",
    mealCategory: MealType.LUNCH,
    description: "South Indian lentil stew simmered with drumsticks and tamarind.",
    ingredients: [
      { name: "Toor Dal", quantityPerServing: 28, unit: "g" },
      { name: "Drumstick (Moringa)", quantityPerServing: 40, unit: "g" },
      { name: "Tomato & Onion", quantityPerServing: 25, unit: "g" },
      { name: "Sambar Powder & Tamarind", quantityPerServing: 8, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 3, unit: "ml" },
    ],
  },
  {
    displayName: "Green Peas Masala",
    mealCategory: MealType.DINNER,
    description: "Green peas simmered in spiced cashew-tomato-onion masala.",
    ingredients: [
      { name: "Green Peas", quantityPerServing: 60, unit: "g" },
      { name: "Tomato", quantityPerServing: 35, unit: "g" },
      { name: "Onion", quantityPerServing: 25, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
      { name: "Garam Masala & Cashew Paste", quantityPerServing: 6, unit: "g" },
    ],
  },
  {
    displayName: "Idli",
    mealCategory: MealType.BREAKFAST,
    description: "Steamed fermented rice and urad dal cakes.",
    ingredients: [
      { name: "Idli Rice", quantityPerServing: 75, unit: "g" },
      { name: "Urad Dal", quantityPerServing: 25, unit: "g" },
      { name: "Fenugreek Seeds & Salt", quantityPerServing: 2, unit: "g" },
    ],
  },
  {
    displayName: "Jeera Rice",
    mealCategory: MealType.DINNER,
    description: "Fragrant steamed rice tempered with cumin seeds and whole spices.",
    ingredients: [
      { name: "Basmati / Sona Masoori Rice", quantityPerServing: 95, unit: "g" },
      { name: "Ghee / Cooking Oil", quantityPerServing: 5, unit: "ml" },
      { name: "Cumin Seeds & Bay Leaf", quantityPerServing: 3, unit: "g" },
    ],
  },
  {
    displayName: "Ladies Finger Fry",
    mealCategory: MealType.LUNCH,
    description: "Crisp sautéed bhindi tossed with turmeric, chilli, and coriander powder.",
    ingredients: [
      { name: "Okra (Bhindi)", quantityPerServing: 75, unit: "g" },
      { name: "Onion", quantityPerServing: 15, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 7, unit: "ml" },
      { name: "Spice Mix & Salt", quantityPerServing: 3, unit: "g" },
    ],
  },
  {
    displayName: "Lemon Rice",
    mealCategory: MealType.DINNER,
    description: "Tangy South Indian tempered rice with fresh lemon juice and peanuts.",
    ingredients: [
      { name: "Sona Masoori Rice", quantityPerServing: 95, unit: "g" },
      { name: "Lemon Juice", quantityPerServing: 12, unit: "ml" },
      { name: "Roasted Peanuts", quantityPerServing: 10, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
      { name: "Turmeric, Mustard & Curry Leaves", quantityPerServing: 3, unit: "g" },
    ],
  },
  {
    displayName: "Masala Dosa",
    mealCategory: MealType.BREAKFAST,
    description: "Crisp fermented crepe filled with spiced turmeric potato bhaji.",
    ingredients: [
      { name: "Dosa Rice & Urad Batter Dry Mix", quantityPerServing: 85, unit: "g" },
      { name: "Potato", quantityPerServing: 65, unit: "g" },
      { name: "Onion", quantityPerServing: 20, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 8, unit: "ml" },
      { name: "Curry Leaves & Mustard Tempering", quantityPerServing: 3, unit: "g" },
    ],
  },
  {
    displayName: "Medu Vada",
    mealCategory: MealType.BREAKFAST,
    description: "Deep-fried savoury urad dal lentil doughnuts seasoned with pepper and curry leaves.",
    ingredients: [
      { name: "Urad Dal", quantityPerServing: 45, unit: "g" },
      { name: "Cooking Oil (Frying Absorption)", quantityPerServing: 10, unit: "ml" },
      { name: "Peppercorn, Ginger & Curry Leaves", quantityPerServing: 3, unit: "g" },
    ],
  },
  {
    displayName: "Mixed Vegetable Curry",
    mealCategory: MealType.DINNER,
    description: "Seasonal mixed vegetables cooked in spiced coconut-tomato gravy.",
    ingredients: [
      { name: "Mixed Vegetables (Potato, Carrot, Beans, Cauliflower)", quantityPerServing: 90, unit: "g" },
      { name: "Onion & Tomato", quantityPerServing: 35, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
      { name: "Curry Masala & Coriander", quantityPerServing: 5, unit: "g" },
    ],
  },
  {
    displayName: "Mixed Vegetable Sambar",
    mealCategory: MealType.LUNCH,
    description: "Hearty sambar loaded with pumpkin, carrot, beans, and brinjal.",
    ingredients: [
      { name: "Toor Dal", quantityPerServing: 28, unit: "g" },
      { name: "Mixed Sambar Vegetables", quantityPerServing: 45, unit: "g" },
      { name: "Sambar Powder & Tamarind", quantityPerServing: 8, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 3, unit: "ml" },
    ],
  },
  {
    displayName: "Onion Raita",
    mealCategory: MealType.DINNER,
    description: "Sliced onions and coriander folded into chilled seasoned curd.",
    ingredients: [
      { name: "Fresh Curd", quantityPerServing: 75, unit: "ml" },
      { name: "Onion", quantityPerServing: 25, unit: "g" },
      { name: "Coriander & Salt", quantityPerServing: 2, unit: "g" },
    ],
  },
  {
    displayName: "Paneer Butter Masala",
    mealCategory: MealType.DINNER,
    description: "Cottage cheese cubes simmered in rich creamy tomato-butter gravy.",
    ingredients: [
      { name: "Fresh Paneer", quantityPerServing: 65, unit: "g" },
      { name: "Tomato", quantityPerServing: 50, unit: "g" },
      { name: "Butter & Fresh Cream", quantityPerServing: 12, unit: "g" },
      { name: "Cashew Nuts", quantityPerServing: 8, unit: "g" },
      { name: "Kasuri Methi & Garam Masala", quantityPerServing: 4, unit: "g" },
    ],
  },
  {
    displayName: "Papad",
    mealCategory: MealType.DINNER,
    description: "Crisp roasted or fried lentil papad accompaniment.",
    ingredients: [{ name: "Urad Papad", quantityPerServing: 1, unit: "pcs" }],
  },
  {
    displayName: "Peanuts",
    mealCategory: MealType.BREAKFAST,
    description: "Crisp roasted groundnuts served as breakfast protein accompaniment.",
    ingredients: [{ name: "Raw Peanuts (Groundnuts)", quantityPerServing: 25, unit: "g" }],
  },
  {
    displayName: "Pongal",
    mealCategory: MealType.BREAKFAST,
    description: "Warm comfort porridge of rice and moong dal tempered with ghee, pepper, and cashews.",
    ingredients: [
      { name: "Raw Rice", quantityPerServing: 65, unit: "g" },
      { name: "Yellow Moong Dal", quantityPerServing: 25, unit: "g" },
      { name: "Ghee", quantityPerServing: 8, unit: "ml" },
      { name: "Black Pepper, Cumin & Cashew", quantityPerServing: 5, unit: "g" },
    ],
  },
  {
    displayName: "Poori",
    mealCategory: MealType.BREAKFAST,
    description: "Puffed golden deep-fried whole wheat bread served hot.",
    ingredients: [
      { name: "Whole Wheat Flour (Atta)", quantityPerServing: 80, unit: "g" },
      { name: "Cooking Oil (Frying Absorption)", quantityPerServing: 12, unit: "ml" },
      { name: "Salt", quantityPerServing: 1, unit: "g" },
    ],
  },
  {
    displayName: "Potato Fry",
    mealCategory: MealType.LUNCH,
    description: "Crispy pan-roasted potato cubes with turmeric, chilli, and curry leaves.",
    ingredients: [
      { name: "Potato", quantityPerServing: 75, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 7, unit: "ml" },
      { name: "Chilli, Turmeric & Mustard Seeds", quantityPerServing: 3, unit: "g" },
    ],
  },
  {
    displayName: "Potato Sagu",
    mealCategory: MealType.BREAKFAST,
    description: "Karnataka-style mild spiced potato-pea stew paired with poori.",
    ingredients: [
      { name: "Potato", quantityPerServing: 65, unit: "g" },
      { name: "Onion & Green Peas", quantityPerServing: 30, unit: "g" },
      { name: "Roasted Gram & Coconut Paste", quantityPerServing: 10, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 5, unit: "ml" },
    ],
  },
  {
    displayName: "Pumpkin Palya",
    mealCategory: MealType.LUNCH,
    description: "Sweet-and-savoury yellow pumpkin stir-fry with jaggery and coconut.",
    ingredients: [
      { name: "Yellow Pumpkin", quantityPerServing: 75, unit: "g" },
      { name: "Grated Coconut", quantityPerServing: 8, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 4, unit: "ml" },
      { name: "Jaggery & Mustard Tempering", quantityPerServing: 4, unit: "g" },
    ],
  },
  {
    displayName: "Rasam",
    mealCategory: MealType.LUNCH,
    description: "Tangy pepper-cumin tomato tamarind broth.",
    ingredients: [
      { name: "Tomato", quantityPerServing: 25, unit: "g" },
      { name: "Tamarind Pulp", quantityPerServing: 5, unit: "g" },
      { name: "Rasam Powder & Garlic", quantityPerServing: 4, unit: "g" },
      { name: "Ghee / Cooking Oil", quantityPerServing: 2, unit: "ml" },
    ],
  },
  {
    displayName: "Rava Dosa",
    mealCategory: MealType.BREAKFAST,
    description: "Crisp lacy semolina and rice flour crepe speckled with cumin and onions.",
    ingredients: [
      { name: "Bombay Rava (Semolina)", quantityPerServing: 55, unit: "g" },
      { name: "Rice Flour & Maida", quantityPerServing: 35, unit: "g" },
      { name: "Onion & Green Chilli", quantityPerServing: 20, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 9, unit: "ml" },
    ],
  },
  {
    displayName: "Rice",
    mealCategory: MealType.LUNCH,
    description: "Steamed Sona Masoori rice served hot for lunch and dinner.",
    ingredients: [{ name: "Sona Masoori Rice", quantityPerServing: 120, unit: "g" }],
  },
  {
    displayName: "Sambar",
    mealCategory: MealType.LUNCH,
    description: "Classic South Indian toor dal and vegetable lentil stew.",
    ingredients: [
      { name: "Toor Dal", quantityPerServing: 28, unit: "g" },
      { name: "Mixed Vegetables (Onion, Carrot, Tomato)", quantityPerServing: 35, unit: "g" },
      { name: "Sambar Powder & Tamarind", quantityPerServing: 8, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 3, unit: "ml" },
    ],
  },
  {
    displayName: "Semiya Upma",
    mealCategory: MealType.BREAKFAST,
    description: "Roasted vermicelli cooked with vegetables, mustard seeds, and curry leaves.",
    ingredients: [
      { name: "Roasted Vermicelli (Semiya)", quantityPerServing: 75, unit: "g" },
      { name: "Mixed Vegetables (Carrot, Beans, Peas)", quantityPerServing: 30, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
      { name: "Mustard, Cashew & Curry Leaves", quantityPerServing: 4, unit: "g" },
    ],
  },
  {
    displayName: "Set Dosa",
    mealCategory: MealType.BREAKFAST,
    description: "Soft spongy fermented rice-poha pancakes served in a set.",
    ingredients: [
      { name: "Dosa Rice", quantityPerServing: 70, unit: "g" },
      { name: "Urad Dal & Thin Poha", quantityPerServing: 30, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
    ],
  },
  {
    displayName: "Soyabean Masala",
    mealCategory: MealType.DINNER,
    description: "Protein-rich soya chunks simmered in spiced onion-tomato gravy.",
    ingredients: [
      { name: "Soya Chunks (Dry)", quantityPerServing: 40, unit: "g" },
      { name: "Tomato", quantityPerServing: 35, unit: "g" },
      { name: "Onion", quantityPerServing: 25, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
      { name: "Garam Masala & Ginger-Garlic", quantityPerServing: 5, unit: "g" },
    ],
  },
  {
    displayName: "Sweet",
    mealCategory: MealType.LUNCH,
    description: "Sunday special vegetarian Indian sweet portion (Kesari Bath / Gulab Jamun).",
    ingredients: [
      { name: "Fine Semolina / Khoya Premix", quantityPerServing: 35, unit: "g" },
      { name: "Sugar", quantityPerServing: 30, unit: "g" },
      { name: "Ghee & Cardamom Cashews", quantityPerServing: 8, unit: "ml" },
    ],
  },
  {
    displayName: "Tomato Bath",
    mealCategory: MealType.DINNER,
    description: "Spiced South Indian tomato pulao cooked with mint and whole spices.",
    ingredients: [
      { name: "Sona Masoori Rice", quantityPerServing: 95, unit: "g" },
      { name: "Tomato", quantityPerServing: 50, unit: "g" },
      { name: "Onion", quantityPerServing: 25, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 7, unit: "ml" },
      { name: "Vangi / Bath Masala & Mint", quantityPerServing: 6, unit: "g" },
    ],
  },
  {
    displayName: "Tomato Chutney",
    mealCategory: MealType.DINNER,
    description: "Tangy sautéed tomato-chilli-garlic chutney paired with dosa.",
    ingredients: [
      { name: "Tomato", quantityPerServing: 45, unit: "g" },
      { name: "Onion", quantityPerServing: 15, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 3, unit: "ml" },
      { name: "Dried Red Chilli & Chana Dal", quantityPerServing: 3, unit: "g" },
    ],
  },
  {
    displayName: "Tomato Pappu",
    mealCategory: MealType.LUNCH,
    description: "Andhra-style tangy tomato toor dal tempered with garlic and curry leaves.",
    ingredients: [
      { name: "Toor Dal", quantityPerServing: 38, unit: "g" },
      { name: "Tomato", quantityPerServing: 40, unit: "g" },
      { name: "Tamarind & Chilli Powder", quantityPerServing: 4, unit: "g" },
      { name: "Cooking Oil / Ghee", quantityPerServing: 4, unit: "ml" },
    ],
  },
  {
    displayName: "Veg Biryani",
    mealCategory: MealType.LUNCH,
    description: "Aromatic layered basmati rice cooked with mixed vegetables and biryani spices.",
    ingredients: [
      { name: "Basmati Rice", quantityPerServing: 100, unit: "g" },
      { name: "Mixed Vegetables (Carrot, Beans, Peas, Potato)", quantityPerServing: 65, unit: "g" },
      { name: "Curd", quantityPerServing: 20, unit: "ml" },
      { name: "Cooking Oil / Ghee", quantityPerServing: 10, unit: "ml" },
      { name: "Biryani Spices, Mint & Onion", quantityPerServing: 20, unit: "g" },
    ],
  },
  {
    displayName: "Vegetable Curry",
    mealCategory: MealType.DINNER,
    description: "Home-style spiced seasonal vegetable curry.",
    ingredients: [
      { name: "Mixed Vegetables", quantityPerServing: 85, unit: "g" },
      { name: "Onion & Tomato", quantityPerServing: 30, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 5, unit: "ml" },
      { name: "Coriander & Curry Spice", quantityPerServing: 4, unit: "g" },
    ],
  },
  {
    displayName: "Vegetable Khichdi",
    mealCategory: MealType.DINNER,
    description: "Comfort one-pot rice, moong dal, and diced vegetable khichdi.",
    ingredients: [
      { name: "Sona Masoori Rice", quantityPerServing: 70, unit: "g" },
      { name: "Yellow Moong Dal", quantityPerServing: 35, unit: "g" },
      { name: "Mixed Vegetables (Carrot, Peas, Beans)", quantityPerServing: 45, unit: "g" },
      { name: "Ghee / Cooking Oil", quantityPerServing: 6, unit: "ml" },
      { name: "Cumin & Turmeric", quantityPerServing: 2, unit: "g" },
    ],
  },
  {
    displayName: "Vegetable Kootu",
    mealCategory: MealType.LUNCH,
    description: "Mild South Indian stew of bottle gourd/chayote with moong dal and coconut.",
    ingredients: [
      { name: "Moong / Chana Dal", quantityPerServing: 30, unit: "g" },
      { name: "Mixed Vegetables (Chow Chow, Carrot, Pumpkin)", quantityPerServing: 60, unit: "g" },
      { name: "Grated Coconut & Cumin", quantityPerServing: 10, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 3, unit: "ml" },
    ],
  },
  {
    displayName: "Vegetable Kurma",
    mealCategory: MealType.DINNER,
    description: "Creamy coconut, cashew, and fennel-spiced mixed vegetable kurma.",
    ingredients: [
      { name: "Mixed Vegetables (Potato, Carrot, Beans, Peas)", quantityPerServing: 80, unit: "g" },
      { name: "Fresh Coconut & Cashew Paste", quantityPerServing: 18, unit: "g" },
      { name: "Onion & Tomato", quantityPerServing: 30, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
      { name: "Fennel, Cinnamon & Kurma Spices", quantityPerServing: 4, unit: "g" },
    ],
  },
  {
    displayName: "Vegetable Poha",
    mealCategory: MealType.BREAKFAST,
    description: "Flattened rice cooked with peas, carrots, onions, and peanuts.",
    ingredients: [
      { name: "Thick Poha", quantityPerServing: 70, unit: "g" },
      { name: "Mixed Vegetables (Onion, Carrot, Peas)", quantityPerServing: 35, unit: "g" },
      { name: "Peanuts", quantityPerServing: 8, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 6, unit: "ml" },
    ],
  },
  {
    displayName: "Vegetable Pulao",
    mealCategory: MealType.DINNER,
    description: "Fragrant steamed spiced rice cooked with green peas, carrots, and whole spices.",
    ingredients: [
      { name: "Basmati / Sona Masoori Rice", quantityPerServing: 100, unit: "g" },
      { name: "Mixed Vegetables (Carrot, Beans, Peas)", quantityPerServing: 50, unit: "g" },
      { name: "Ghee / Cooking Oil", quantityPerServing: 8, unit: "ml" },
      { name: "Whole Garam Masala & Onion", quantityPerServing: 15, unit: "g" },
    ],
  },
  {
    displayName: "Vegetable Sagu",
    mealCategory: MealType.BREAKFAST,
    description: "Karnataka mixed vegetable coconut-poppy seed gravy served with Set Dosa.",
    ingredients: [
      { name: "Mixed Vegetables (Carrot, Potato, Beans, Peas)", quantityPerServing: 75, unit: "g" },
      { name: "Grated Coconut & Roasted Gram Paste", quantityPerServing: 15, unit: "g" },
      { name: "Onion", quantityPerServing: 20, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 5, unit: "ml" },
    ],
  },
  {
    displayName: "Vegetable Upma",
    mealCategory: MealType.BREAKFAST,
    description: "Warm semolina upma cooked with green peas, carrots, and curry leaf tempering.",
    ingredients: [
      { name: "Bombay Rava (Semolina)", quantityPerServing: 75, unit: "g" },
      { name: "Mixed Vegetables (Carrot, Beans, Peas)", quantityPerServing: 35, unit: "g" },
      { name: "Cooking Oil / Ghee", quantityPerServing: 7, unit: "ml" },
      { name: "Mustard, Urad Dal & Ginger", quantityPerServing: 4, unit: "g" },
    ],
  },
  {
    displayName: "Vegetable Uttapam",
    mealCategory: MealType.BREAKFAST,
    description: "Thick savoury fermented pancake topped with finely chopped onions, carrots, and tomatoes.",
    ingredients: [
      { name: "Dosa Batter Dry Grain Equivalent", quantityPerServing: 85, unit: "g" },
      { name: "Onion, Tomato & Carrot Topping", quantityPerServing: 35, unit: "g" },
      { name: "Cooking Oil", quantityPerServing: 7, unit: "ml" },
    ],
  },
];

export const SAMPLE_14_DAY_VEG_RECIPES: readonly SampleRecipeSpec[] = SAMPLE_SPECS_RAW.map(
  (spec) => ({
    ...spec,
    isVegetarian: true as const,
    status: RecipeStatus.SAMPLE_UNVERIFIED,
    prepNotes: SAMPLE_UNVERIFIED_PREP_NOTE,
  })
);
