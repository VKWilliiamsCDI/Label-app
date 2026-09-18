import type { Product } from "./products";

/**
 * Fertilizer tags — grades CDI sells on a plain fertilizer tag rather than a
 * brand label (bulk liquids, private-label grades, commodity blends).
 *
 * Add one `tag({...})` per product. Only the fields that differ from zero
 * need to be given; everything else defaults sensibly. Keep `id` stable —
 * prices in the `product_prices` table are keyed by it.
 *
 * Example:
 *   tag({ id: 'tag-10-34-0', name: '10-34-0 Ammonium Polyphosphate', grade: '10-34-0', type: 'starter',
 *         segment: 'ag', wt: 11.7, N: 10, P: 34, derived: 'Ammonium polyphosphate.', rates: 'Per label.' })
 */
export function tag(
  t: Partial<Product> & Pick<Product, "id" | "name" | "grade" | "type">,
): Product {
  return {
    brand: "Miscellaneous",
    segment: "ag",
    tno_equiv: null,
    wt: null,
    form: "liquid",
    N: 0,
    P: 0,
    K: 0,
    Ca: 0,
    Mg: 0,
    S: 0,
    Fe: 0,
    Mn: 0,
    Zn: 0,
    Cu: 0,
    B: 0,
    Mo: 0,
    Si: 0,
    n_urea: 0,
    n_amm: 0,
    n_nitrate: 0,
    n_srn: 0,
    humic: 0,
    fulvic: 0,
    molasses: 0,
    seaweed: 0,
    amino: 0,
    polyol: 0,
    bacillus: 0,
    chelate: "none",
    k_source: "none",
    s_source: "none",
    derived: "",
    desc: "",
    rates: "Per label.",
    src: "Fertilizer tag",
    ...t,
    listing: "tag",
  };
}

export const FERTILIZER_TAGS: Product[] = [
  // Add fertilizer tags here — see the example above.
];
