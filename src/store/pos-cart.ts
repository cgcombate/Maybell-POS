"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { roundMoney } from "@/lib/format";
import type { PosProduct } from "@/types/pos";

export type CartItem = {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  /** Snapshot of branch stock taken from the catalog; never mutated here. */
  available: number;
};

export type HeldCart = {
  id: string;
  label: string;
  items: CartItem[];
  discount: number;
  heldAt: string;
};

export type CartMutation =
  | { ok: true }
  | { ok: false; error: string };

type CartState = {
  items: CartItem[];
  discount: number;
  tax: number;
  heldCarts: HeldCart[];
  addItem: (product: Pick<PosProduct, "id" | "sku" | "name" | "unit" | "selling_price" | "stock">, qty?: number) => CartMutation;
  setQuantity: (productId: string, quantity: number) => CartMutation;
  increment: (productId: string) => CartMutation;
  decrement: (productId: string) => void;
  removeItem: (productId: string) => void;
  setDiscount: (amount: number) => void;
  clearCart: () => void;
  syncStock: (stockByProduct: Record<string, number>) => void;
  holdCart: (label?: string) => CartMutation;
  resumeCart: (id: string) => CartMutation;
  removeHeldCart: (id: string) => void;
};

export type CartTotals = {
  itemCount: number;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
};

/** Pure totals helper shared by the UI and checkout. Server recomputes everything. */
export function computeCartTotals(
  items: CartItem[],
  tax: number,
  discount: number,
): CartTotals {
  const subtotal = roundMoney(
    items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
  );
  const effectiveDiscount = roundMoney(Math.min(Math.max(0, discount), subtotal));
  const effectiveTax = roundMoney(Math.max(0, tax));
  const total = Math.max(0, roundMoney(subtotal + effectiveTax - effectiveDiscount));

  return {
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal,
    discount: effectiveDiscount,
    tax: effectiveTax,
    total,
  };
}

function makeHeldId() {
  return `held-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function stockError(name: string, available: number, requested: number): CartMutation {
  if (available <= 0) {
    return { ok: false, error: `${name} is out of stock at this branch` };
  }
  if (requested > available) {
    return {
      ok: false,
      error: `Only ${available} left in stock for ${name}`,
    };
  }
  return { ok: false, error: `${name} cannot be added right now` };
}

export const usePosCart = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      discount: 0,
      tax: 0,
      heldCarts: [],

      addItem(product, qty = 1) {
        if (!Number.isInteger(qty) || qty <= 0) {
          return { ok: false, error: "Quantity must be a positive whole number" };
        }

        const existing = get().items.find((item) => item.productId === product.id);
        const nextQty = (existing?.quantity ?? 0) + qty;

        // Client-side guardrail only. process_sale re-checks stock under lock.
        if (nextQty > product.stock) {
          return stockError(product.name, product.stock, nextQty);
        }

        if (existing) {
          set({
            items: get().items.map((item) =>
              item.productId === product.id
                ? { ...item, quantity: nextQty, available: product.stock, unitPrice: product.selling_price }
                : item,
            ),
          });
          return { ok: true };
        }

        const item: CartItem = {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          unit: product.unit,
          unitPrice: product.selling_price,
          quantity: qty,
          available: product.stock,
        };
        set({ items: [...get().items, item] });
        return { ok: true };
      },

      setQuantity(productId, quantity) {
        const item = get().items.find((entry) => entry.productId === productId);
        if (!item) return { ok: false, error: "Item is not in the cart" };

        if (!Number.isInteger(quantity) || quantity <= 0) {
          return { ok: false, error: "Quantity must be at least 1" };
        }
        if (quantity > item.available) {
          return stockError(item.name, item.available, quantity);
        }

        set({
          items: get().items.map((entry) =>
            entry.productId === productId ? { ...entry, quantity } : entry,
          ),
        });
        return { ok: true };
      },

      increment(productId) {
        const item = get().items.find((entry) => entry.productId === productId);
        if (!item) return { ok: false, error: "Item is not in the cart" };
        return get().setQuantity(productId, item.quantity + 1);
      },

      decrement(productId) {
        const item = get().items.find((entry) => entry.productId === productId);
        if (!item) return;
        if (item.quantity <= 1) {
          get().removeItem(productId);
          return;
        }
        get().setQuantity(productId, item.quantity - 1);
      },

      removeItem(productId) {
        set({ items: get().items.filter((item) => item.productId !== productId) });
      },

      setDiscount(amount) {
        const value = Number.isFinite(amount) && amount > 0 ? roundMoney(amount) : 0;
        set({ discount: value });
      },

      clearCart() {
        set({ items: [], discount: 0 });
      },

      syncStock(stockByProduct) {
        const items = get().items;
        if (items.length === 0) return;
        let changed = false;
        const next = items.map((item) => {
          const stock = stockByProduct[item.productId];
          if (stock === undefined || stock === item.available) return item;
          changed = true;
          return { ...item, available: stock };
        });
        if (changed) set({ items: next });
      },

      holdCart(label) {
        const { items, discount, heldCarts } = get();
        if (items.length === 0) {
          return { ok: false, error: "Cart is empty — nothing to hold" };
        }

        const trimmed = label?.trim();
        const held: HeldCart = {
          id: makeHeldId(),
          label: trimmed || `Held ${heldCarts.length + 1}`,
          items,
          discount,
          heldAt: new Date().toISOString(),
        };

        set({ heldCarts: [...heldCarts, held], items: [], discount: 0 });
        return { ok: true };
      },

      resumeCart(id) {
        const { heldCarts, items, discount } = get();
        const target = heldCarts.find((held) => held.id === id);
        if (!target) return { ok: false, error: "Held cart not found" };

        // If the active cart has items, park it first so nothing is lost.
        let nextHeld = heldCarts;
        if (items.length > 0) {
          const parked: HeldCart = {
            id: makeHeldId(),
            label: `Parked ${heldCarts.length + 1}`,
            items,
            discount,
            heldAt: new Date().toISOString(),
          };
          nextHeld = [...heldCarts, parked];
        }

        set({
          heldCarts: nextHeld.filter((held) => held.id !== id),
          items: target.items,
          discount: target.discount,
        });
        return { ok: true };
      },

      removeHeldCart(id) {
        set({ heldCarts: get().heldCarts.filter((held) => held.id !== id) });
      },
    }),
    {
      name: "maybell-pos-cart",
      storage: createJSONStorage(() => localStorage),
      // Active cart and held slots survive reloads. Discounts are intentionally
      // not persisted: a PIN approval must be re-verified after a reload.
      // Hydration is triggered from the workspace effect so SSR and the first
      // client render stay identical.
      skipHydration: true,
      partialize: (state) => ({
        items: state.items,
        heldCarts: state.heldCarts,
      }),
    },
  ),
);
