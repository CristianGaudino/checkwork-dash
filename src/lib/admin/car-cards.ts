import { carName, priceLabel } from "@/lib/stock/format";
import type { Car } from "@/lib/stock/types";

// A car as the car picker shows it: small, so a page can send the whole stock. Its colour and registration tell two of the same model
// apart (#301). `hint` puts a reason on the card (worth a post).
export type CarCard = { slug: string; title: string; photo?: string; price: string; colour?: string; reg?: string; hint?: string };

export const carCards = (cars: Car[], hints: Map<string, string> = new Map()): CarCard[] =>
  cars.map((c) => ({
    slug: c.slug,
    title: carName(c),
    photo: c.photos[0]?.src,
    price: priceLabel(c),
    ...(c.colour && { colour: c.colour }),
    ...(c.reg && { reg: c.reg }),
    ...(hints.has(c.slug) && { hint: hints.get(c.slug) }),
  }));
