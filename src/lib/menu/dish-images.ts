export interface DishImageMatch {
  src: string;
  alt: string;
  categoryLabel: string;
}

/**
 * Deterministic mapping from MessMate Indian vegetarian dish names
 * to locally stored optimized WebP thumbnails in public/images/dishes/.
 */
export function resolveDishThumbnail(dishName: string): DishImageMatch {
  const lower = dishName.trim().toLowerCase();

  if (
    lower.includes("dosa") ||
    lower.includes("uttapam")
  ) {
    return {
      src: "/images/dishes/dosa.webp",
      alt: `${dishName} served on a plate`,
      categoryLabel: "Dosa & Tiffin",
    };
  }

  if (lower.includes("idli") || lower.includes("vada")) {
    return {
      src: "/images/dishes/idli.webp",
      alt: `${dishName} with chutney and sambar`,
      categoryLabel: "Steamed Tiffin",
    };
  }

  if (
    lower.includes("upma") ||
    lower.includes("pongal") ||
    lower.includes("poha") ||
    lower.includes("avalakki") ||
    lower.includes("khichdi") ||
    lower.includes("peanuts")
  ) {
    return {
      src: "/images/dishes/poha-upma.webp",
      alt: `${dishName} in a bowl`,
      categoryLabel: "Breakfast Bowl",
    };
  }

  if (
    lower.includes("chapati") ||
    lower.includes("paratha") ||
    lower.includes("poori") ||
    lower.includes("papad")
  ) {
    return {
      src: "/images/dishes/chapati.webp",
      alt: `${dishName} freshly prepared`,
      categoryLabel: "Bread",
    };
  }

  if (
    lower.includes("pulao") ||
    lower.includes("biryani") ||
    lower.includes("rice") ||
    lower.includes("bath")
  ) {
    return {
      src: "/images/dishes/pulao-rice.webp",
      alt: `${dishName} rice dish`,
      categoryLabel: "Rice",
    };
  }

  if (
    lower.includes("sambar") ||
    lower.includes("rasam") ||
    lower.includes("dal") ||
    lower.includes("pappu")
  ) {
    return {
      src: "/images/dishes/sambar-dal.webp",
      alt: `${dishName} lentil preparation`,
      categoryLabel: "Dal & Sambar",
    };
  }

  if (
    lower.includes("raita") ||
    lower.includes("curd") ||
    lower.includes("buttermilk") ||
    lower.includes("chutney") ||
    lower.includes("banana") ||
    lower.includes("sweet")
  ) {
    return {
      src: "/images/dishes/raita-curd.webp",
      alt: `${dishName} accompaniment`,
      categoryLabel: "Accompaniment",
    };
  }

  // Sagu, Palya, Kurma, Chana Masala, Paneer Butter Masala, Fry, Kootu, Curry
  return {
    src: "/images/dishes/sabzi-curry.webp",
    alt: `${dishName} vegetarian curry`,
    categoryLabel: "Curry & Sabzi",
  };
}
