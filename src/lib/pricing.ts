import { useQuery } from "@tanstack/react-query";
import { useAuth } from "./auth";
import { getSupabase } from "./supabase";
import type { ListPrice } from "./price-request.functions";

export interface ProductPrice extends ListPrice {
  product_id: string;
}

/**
 * Partner list prices from the `product_prices` table (see supabase/migrations).
 * Returns an empty map when the table doesn't exist yet or the rep is signed out,
 * so the catalog simply shows "Request a price" everywhere.
 */
export function usePrices() {
  const { status } = useAuth();
  const query = useQuery({
    queryKey: ["product_prices"],
    enabled: status === "signed-in",
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<ProductPrice[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("product_prices")
        .select("product_id, price, unit, effective_date, notes")
        .order("unit");
      if (error) {
        console.warn("product_prices unavailable:", error.message);
        return [];
      }
      return (data ?? []).map((r) => ({
        product_id: String(r.product_id),
        price: Number(r.price),
        unit: String(r.unit),
        effective_date: r.effective_date ? String(r.effective_date) : null,
        notes: r.notes ? String(r.notes) : null,
      }));
    },
  });
  const byProduct = new Map<string, ProductPrice[]>();
  for (const row of query.data ?? []) {
    const list = byProduct.get(row.product_id) ?? [];
    list.push(row);
    byProduct.set(row.product_id, list);
  }
  return { byProduct, loading: query.isLoading };
}

export const formatPrice = (p: ListPrice) => `$${p.price.toFixed(2)} ${p.unit}`;
