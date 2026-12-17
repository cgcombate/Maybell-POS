"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  Boxes,
  Clock,
  Eye,
  LogOut,
  Minus,
  Pause,
  Play,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Store,
  Trash2,
  X,
} from "lucide-react";

import { signOut } from "@/actions/auth";
import {
  completeSale,
  getOtherBranchStock,
  getPosCatalog,
  getRecentBranchSales,
  getSaleReceipt,
  verifyAdminPin,
  voidSale,
} from "@/actions/sales";
import {
  closeShift,
  openShift,
  type ClosedShiftSummary,
  type ShiftView,
} from "@/actions/shifts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTimePHT, formatTimePHT } from "@/lib/datetime";
import { formatPeso, roundMoney } from "@/lib/format";
import { computeCartTotals, usePosCart } from "@/store/pos-cart";
import type { PaymentMethod } from "@/types/database";
import type { OtherBranchStock, PosProduct, RecentSale, SaleReceipt } from "@/types/pos";

import { ReceiptPaper } from "./receipt";

type StockFilter = "all" | "in" | "out";

const PAYMENT_OPTIONS: PaymentMethod[] = ["cash", "card", "ewallet", "other"];
const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  ewallet: "E-Wallet",
  other: "Other",
};

function parseAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
    >
      {message}
    </p>
  );
}

function NoticeBanner({ message }: { message: string }) {
  return (
    <p
      role="status"
      className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700"
    >
      {message}
    </p>
  );
}

export function PosWorkspace({
  profile,
  branch,
  initialShift,
  initialCatalog,
  initialOtherBranches,
  initialRecentSales,
  loadError,
}: {
  profile: { id: string; fullName: string; role: string };
  branch: { id: string; name: string; code: string; address: string | null };
  initialShift: ShiftView | null;
  initialCatalog: PosProduct[];
  initialOtherBranches: OtherBranchStock[];
  initialRecentSales: RecentSale[];
  loadError: string | null;
}) {
  const router = useRouter();

  const items = usePosCart((state) => state.items);
  const discount = usePosCart((state) => state.discount);
  const cartTax = usePosCart((state) => state.tax);
  const heldCarts = usePosCart((state) => state.heldCarts);
  const addItem = usePosCart((state) => state.addItem);
  const increment = usePosCart((state) => state.increment);
  const decrement = usePosCart((state) => state.decrement);
  const removeItem = usePosCart((state) => state.removeItem);
  const setDiscount = usePosCart((state) => state.setDiscount);
  const clearCart = usePosCart((state) => state.clearCart);
  const syncStock = usePosCart((state) => state.syncStock);
  const holdCart = usePosCart((state) => state.holdCart);
  const resumeCart = usePosCart((state) => state.resumeCart);
  const removeHeldCart = usePosCart((state) => state.removeHeldCart);

  const [shift, setShift] = useState<ShiftView | null>(initialShift);
  const [catalog, setCatalog] = useState<PosProduct[]>(initialCatalog);
  const [otherBranches, setOtherBranches] = useState<OtherBranchStock[]>(initialOtherBranches);
  const [recentSales, setRecentSales] = useState<RecentSale[]>(initialRecentSales);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StockFilter>("all");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [startingCash, setStartingCash] = useState("");
  const [gateError, setGateError] = useState<string | null>(null);
  const [gatePending, setGatePending] = useState(false);

  const [discountInput, setDiscountInput] = useState("");
  const [discountPin, setDiscountPin] = useState<string | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [tendered, setTendered] = useState("");
  const [checkoutPending, setCheckoutPending] = useState(false);
  const [refreshPending, setRefreshPending] = useState(false);

  const [discountPinOpen, setDiscountPinOpen] = useState(false);
  const [discountPinValue, setDiscountPinValue] = useState("");
  const [discountPinError, setDiscountPinError] = useState<string | null>(null);
  const [discountDraftAmount, setDiscountDraftAmount] = useState(0);
  const [pinPending, setPinPending] = useState(false);

  const [heldLabel, setHeldLabel] = useState("");

  const [receipt, setReceipt] = useState<SaleReceipt | null>(null);
  const [recentOpen, setRecentOpen] = useState(false);
  const [otherStockOpen, setOtherStockOpen] = useState(false);

  const [voidTarget, setVoidTarget] = useState<RecentSale | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidPin, setVoidPin] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidPending, setVoidPending] = useState(false);

  const [closeOpen, setCloseOpen] = useState(false);
  const [countedCash, setCountedCash] = useState("");
  const [closeError, setCloseError] = useState<string | null>(null);
  const [closePending, setClosePending] = useState(false);
  const [closeSummary, setCloseSummary] = useState<ClosedShiftSummary | null>(null);

  const searchRef = useRef<HTMLInputElement | null>(null);

  const totals = useMemo(
    () => computeCartTotals(items, cartTax, discount),
    [items, cartTax, discount],
  );

  const cartQty = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) map.set(item.productId, item.quantity);
    return map;
  }, [items]);

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return catalog.filter((product) => {
      if (filter === "in" && product.stock <= 0) return false;
      if (filter === "out" && product.stock > 0) return false;
      if (!term) return true;
      return (
        product.sku.toLowerCase().includes(term) ||
        (product.barcode ?? "").toLowerCase().includes(term) ||
        product.name.toLowerCase().includes(term)
      );
    });
  }, [catalog, search, filter]);

  const tenderedNumber = parseAmount(tendered);
  const changeDue =
    paymentMethod === "cash" && tenderedNumber != null && tenderedNumber > totals.total
      ? roundMoney(tenderedNumber - totals.total)
      : 0;

  // Rehydrate parked carts / cart from localStorage after mount.
  useEffect(() => {
    void usePosCart.persist.rehydrate();
  }, []);

  // Keep client state in sync with fresh server props after router.refresh().
  useEffect(() => setShift(initialShift), [initialShift]);
  useEffect(() => setCatalog(initialCatalog), [initialCatalog]);
  useEffect(() => setOtherBranches(initialOtherBranches), [initialOtherBranches]);
  useEffect(() => setRecentSales(initialRecentSales), [initialRecentSales]);

  // Refresh cart stock snapshots whenever the live catalog changes.
  useEffect(() => {
    const stockByProduct: Record<string, number> = {};
    for (const product of catalog) stockByProduct[product.id] = product.stock;
    syncStock(stockByProduct);
  }, [catalog, syncStock]);

  // Auto-focus the scan/search box whenever the register is unlocked.
  useEffect(() => {
    if (shift) searchRef.current?.focus();
  }, [shift]);

  const refreshData = useCallback(async () => {
    const [catalogResult, otherResult, recentResult] = await Promise.all([
      getPosCatalog(),
      getOtherBranchStock(),
      getRecentBranchSales(25),
    ]);
    if (catalogResult.ok) setCatalog(catalogResult.data);
    if (otherResult.ok) setOtherBranches(otherResult.data);
    if (recentResult.ok) setRecentSales(recentResult.data);
  }, []);

  const handleRefreshCatalog = useCallback(async () => {
    if (refreshPending) return;
    setRefreshPending(true);
    setError(null);
    await refreshData();
    setRefreshPending(false);
    setNotice("Catalog and stock refreshed.");
  }, [refreshPending, refreshData]);

  // -------------------------------------------------------------------------
  // Shift actions
  // -------------------------------------------------------------------------

  const handleOpenShift = useCallback(async () => {
    const starting = parseAmount(startingCash) ?? 0;
    if (starting < 0) {
      setGateError("Starting cash cannot be negative");
      return;
    }

    setGatePending(true);
    setGateError(null);
    const result = await openShift({ starting_cash: starting });
    setGatePending(false);

    if (!result.ok) {
      setGateError(result.error);
      return;
    }

    setShift(result.data);
    setStartingCash("");
    setCloseSummary(null);
    setNotice(`Shift opened with a ${formatPeso(result.data.starting_cash)} starting float.`);
  }, [startingCash]);

  const handleCloseShift = useCallback(async () => {
    const counted = parseAmount(countedCash);
    if (counted == null || counted < 0) {
      setCloseError("Enter the counted cash in the drawer");
      return;
    }

    setClosePending(true);
    setCloseError(null);
    const result = await closeShift({ counted_cash: counted });
    setClosePending(false);

    if (!result.ok) {
      setCloseError(result.error);
      return;
    }

    setShift(null);
    setCloseSummary(result.data);
    setCountedCash("");
    setDiscountPin(null);
    await refreshData();
    router.refresh();
  }, [countedCash, refreshData, router]);

  // -------------------------------------------------------------------------
  // Cart / catalog actions
  // -------------------------------------------------------------------------

  const handleAddProduct = useCallback(
    (product: PosProduct, qty = 1) => {
      const result = addItem(product, qty);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      setNotice(null);
    },
    [addItem],
  );

  const handleSearchKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== "Enter") return;
      event.preventDefault();

      const term = search.trim().toLowerCase();
      if (!term) return;

      const exact = catalog.find(
        (product) =>
          product.sku.toLowerCase() === term ||
          (product.barcode ?? "").toLowerCase() === term,
      );
      const target = exact ?? (filteredProducts.length === 1 ? filteredProducts[0] : null);

      if (!target) {
        setError(`No exact SKU or barcode match for "${search.trim()}"`);
        return;
      }

      const result = addItem(target, 1);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      setSearch("");
    },
    [search, catalog, filteredProducts, addItem],
  );

  const handleIncrement = useCallback(
    (productId: string) => {
      const result = increment(productId);
      if (!result.ok) setError(result.error);
      else setError(null);
    },
    [increment],
  );

  const handleHoldCart = useCallback(() => {
    const result = holdCart(heldLabel);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setHeldLabel("");
    setDiscountInput("");
    setDiscountPin(null);
    setError(null);
    setNotice("Cart held. Resume it from the parked carts strip.");
  }, [holdCart, heldLabel]);

  const handleResumeCart = useCallback(
    (id: string) => {
      const result = resumeCart(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const resumedDiscount = usePosCart.getState().discount;
      setDiscountInput(resumedDiscount > 0 ? resumedDiscount.toFixed(2) : "");
      setDiscountPin(null);
      setError(null);
      setNotice("Held cart resumed.");
    },
    [resumeCart],
  );

  // -------------------------------------------------------------------------
  // Discount PIN override
  // -------------------------------------------------------------------------

  const openDiscountPin = useCallback(() => {
    const amount = parseAmount(discountInput);
    if (amount == null || amount <= 0) {
      setError("Enter a discount amount greater than zero");
      return;
    }
    if (amount > totals.subtotal) {
      setError("Discount cannot exceed the subtotal");
      return;
    }
    setError(null);
    setDiscountDraftAmount(roundMoney(amount));
    setDiscountPinValue("");
    setDiscountPinError(null);
    setDiscountPinOpen(true);
  }, [discountInput, totals.subtotal]);

  const handleApplyDiscountPin = useCallback(async () => {
    setPinPending(true);
    setDiscountPinError(null);
    const result = await verifyAdminPin({ pin: discountPinValue });
    setPinPending(false);

    if (!result.ok) {
      setDiscountPinError(result.error);
      return;
    }

    setDiscount(discountDraftAmount);
    setDiscountPin(discountPinValue);
    setDiscountInput(discountDraftAmount.toFixed(2));
    setDiscountPinOpen(false);
    setDiscountPinValue("");
    setNotice(`Discount of ${formatPeso(discountDraftAmount)} approved by admin.`);
  }, [discountPinValue, discountDraftAmount, setDiscount]);

  const handleRemoveDiscount = useCallback(() => {
    setDiscount(0);
    setDiscountInput("");
    setDiscountPin(null);
  }, [setDiscount]);

  // -------------------------------------------------------------------------
  // Checkout
  // -------------------------------------------------------------------------

  const handleCheckout = useCallback(async () => {
    if (checkoutPending) return;
    if (!shift) {
      setError("Open a cash shift before completing a sale");
      return;
    }
    if (items.length === 0) {
      setError("Cart is empty");
      return;
    }
    if (totals.discount > 0 && !discountPin) {
      setError("Re-verify the admin PIN for the discount");
      return;
    }

    let amountTendered = totals.total;
    if (paymentMethod === "cash") {
      const parsed = parseAmount(tendered);
      if (parsed == null || parsed < totals.total) {
        setError("Cash tendered must be at least the total due");
        return;
      }
      amountTendered = roundMoney(parsed);
    }

    setCheckoutPending(true);
    setError(null);
    setNotice(null);

    const result = await completeSale({
      shift_id: shift.id,
      payment_method: paymentMethod,
      tax_amount: totals.tax,
      discount_amount: totals.discount,
      amount_tendered: amountTendered,
      admin_pin: totals.discount > 0 ? (discountPin ?? undefined) : undefined,
      items: items.map((item) => ({
        product_id: item.productId,
        quantity: item.quantity,
        unit_price: item.unitPrice,
      })),
    });

    if (!result.ok) {
      setCheckoutPending(false);
      setError(result.error);
      return;
    }

    clearCart();
    setDiscountPin(null);
    setDiscountInput("");
    setTendered("");
    setPaymentMethod("cash");
    setSearch("");

    await refreshData();
    const receiptResult = await getSaleReceipt(result.data.saleId);
    setCheckoutPending(false);

    if (receiptResult.ok) {
      setReceipt(receiptResult.data);
      setNotice(`Sale ${receiptResult.data.receipt_no} completed.`);
    } else {
      setNotice("Sale completed.");
    }
    router.refresh();
  }, [
    checkoutPending,
    shift,
    items,
    totals,
    discountPin,
    paymentMethod,
    tendered,
    clearCart,
    refreshData,
    router,
  ]);

  // Hardware/keyboard shortcuts: F2 focuses search, F9 completes the sale.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "F2") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (event.key === "F9") {
        event.preventDefault();
        const anyDialogOpen =
          Boolean(receipt) ||
          recentOpen ||
          otherStockOpen ||
          discountPinOpen ||
          closeOpen ||
          Boolean(voidTarget);
        if (!anyDialogOpen) void handleCheckout();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    handleCheckout,
    receipt,
    recentOpen,
    otherStockOpen,
    discountPinOpen,
    closeOpen,
    voidTarget,
  ]);

  // -------------------------------------------------------------------------
  // Receipts / void
  // -------------------------------------------------------------------------

  const openReceipt = useCallback(async (saleId: string) => {
    const result = await getSaleReceipt(saleId);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRecentOpen(false);
    setReceipt(result.data);
  }, []);

  const openVoidDialog = useCallback((sale: RecentSale) => {
    setRecentOpen(false);
    setVoidTarget(sale);
    setVoidReason("");
    setVoidPin("");
    setVoidError(null);
  }, []);

  const handleVoidSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!voidTarget) return;

      setVoidPending(true);
      setVoidError(null);
      const result = await voidSale({
        sale_id: voidTarget.id,
        reason: voidReason,
        admin_pin: voidPin,
      });

      if (!result.ok) {
        setVoidPending(false);
        setVoidError(result.error);
        return;
      }

      const voidedReceiptNo = voidTarget.receipt_no;
      if (receipt?.id === voidTarget.id) setReceipt(null);
      await refreshData();
      setVoidPending(false);

      setVoidTarget(null);
      setVoidReason("");
      setVoidPin("");
      setNotice(`Receipt ${voidedReceiptNo} voided. Stock restored.`);
      router.refresh();
    },
    [voidTarget, voidReason, voidPin, receipt, refreshData, router],
  );

  // -------------------------------------------------------------------------
  // Header
  // -------------------------------------------------------------------------

  const header = (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3">
      <div className="flex min-w-0 items-center gap-2">
        <Boxes className="h-4 w-4 shrink-0 text-blue-700" />
        <span className="whitespace-nowrap text-sm font-semibold text-slate-900">Maybell POS</span>
        <span className="hidden h-4 w-px bg-slate-200 sm:block" />
        <span className="flex min-w-0 items-center gap-1 text-xs font-medium text-slate-700">
          <Store className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span className="truncate">{branch.name}</span>
          <span className="font-mono text-[11px] text-slate-500">({branch.code})</span>
        </span>
        <span className="hidden truncate text-xs text-slate-500 md:inline">· {profile.fullName}</span>
        <Badge variant={profile.role === "admin" ? "info" : "neutral"} className="uppercase">
          {profile.role}
        </Badge>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {shift ? (
          <>
            <Badge variant="success" className="hidden lg:inline-flex">
              <Clock className="mr-1 h-3 w-3" />
              Shift {formatTimePHT(shift.opened_at)} · Float {formatPeso(shift.starting_cash)}
            </Badge>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setCloseError(null);
                setCloseSummary(null);
                setCountedCash("");
                setCloseOpen(true);
              }}
            >
              Close Shift
            </Button>
          </>
        ) : (
          <Badge variant="warning" className="hidden sm:inline-flex">
            No open shift
          </Badge>
        )}
        <Button size="sm" variant="secondary" onClick={() => setRecentOpen(true)}>
          <Receipt className="h-3.5 w-3.5" />
          Recent Receipts
        </Button>
        <form action={signOut}>
          <Button type="submit" size="sm" variant="secondary">
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </Button>
        </form>
      </div>
    </header>
  );

  // -------------------------------------------------------------------------
  // Shift gate
  // -------------------------------------------------------------------------

  if (!shift) {
    return (
      <div className="flex min-h-screen flex-col bg-slate-100">
        {header}
        <main className="flex flex-1 items-start justify-center px-4 py-10">
          <Card className="w-full max-w-sm">
            <CardHeader>
              <CardTitle>Open Cash Shift</CardTitle>
              <Badge variant="warning">Register locked</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-slate-600">
                Count the starting cash float for{" "}
                <span className="font-medium text-slate-900">{branch.name}</span> before ringing
                up sales.
              </p>
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
                Starting Cash Float (₱)
                <Input
                  autoFocus
                  inputMode="decimal"
                  value={startingCash}
                  onChange={(event) => setStartingCash(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void handleOpenShift();
                  }}
                  placeholder="0.00"
                  className="w-40 font-mono tabular-nums"
                />
              </label>
              {gateError ? <ErrorBanner message={gateError} /> : null}
              {closeSummary ? (
                <p
                  role="status"
                  className="rounded border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800"
                >
                  Previous shift closed — expected {formatPeso(closeSummary.expectedCash)}, counted{" "}
                  {formatPeso(closeSummary.countedCash)}, variance{" "}
                  {formatPeso(closeSummary.variance)}.
                </p>
              ) : null}
              <Button
                className="w-full"
                loading={gatePending}
                loadingText="Opening…"
                onClick={() => void handleOpenShift()}
              >
                Open Shift
              </Button>
              {error ? <ErrorBanner message={error} /> : null}
              {notice ? <NoticeBanner message={notice} /> : null}
            </CardContent>
          </Card>
        </main>
        <PrintArea receipt={receipt} />
        <ReceiptDialog receipt={receipt} onClose={() => setReceipt(null)} />
        <RecentReceiptsDialog
          open={recentOpen}
          onOpenChange={setRecentOpen}
          branchName={branch.name}
          recentSales={recentSales}
          onOpenReceipt={(id) => void openReceipt(id)}
          onOpenVoid={openVoidDialog}
        />
        <VoidDialog
          voidTarget={voidTarget}
          voidReason={voidReason}
          setVoidReason={setVoidReason}
          voidPin={voidPin}
          setVoidPin={setVoidPin}
          voidError={voidError}
          voidPending={voidPending}
          onClose={() => setVoidTarget(null)}
          onSubmit={handleVoidSubmit}
        />
        <CloseShiftDialog
          open={closeOpen}
          onOpenChange={(open) => {
            setCloseOpen(open);
            if (!open) setCloseError(null);
          }}
          shift={shift}
          closeSummary={closeSummary}
          countedCash={countedCash}
          setCountedCash={setCountedCash}
          closeError={closeError}
          closePending={closePending}
          onSubmit={() => void handleCloseShift()}
          onDone={() => setCloseOpen(false)}
        />
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Register
  // -------------------------------------------------------------------------

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      {header}

      <main className="flex-1 p-3">
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          {/* Left: Cart & checkout */}
          <Card className="flex min-w-0 flex-col overflow-hidden">
            <CardHeader>
              <CardTitle>Cart</CardTitle>
              <span className="text-xs tabular-nums text-slate-500">
                {totals.itemCount} item{totals.itemCount === 1 ? "" : "s"}
              </span>
            </CardHeader>
            <CardContent className="space-y-2 p-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Input
                  value={heldLabel}
                  onChange={(event) => setHeldLabel(event.target.value)}
                  placeholder="Hold label (optional)"
                  className="h-7 w-36 text-xs"
                  aria-label="Hold cart label"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={items.length === 0}
                  onClick={handleHoldCart}
                >
                  <Pause className="h-3.5 w-3.5" />
                  Hold Cart
                </Button>
                {heldCarts.length > 0 ? (
                  <span className="ml-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Parked
                  </span>
                ) : null}
                {heldCarts.map((held) => {
                  const heldQty = held.items.reduce((sum, item) => sum + item.quantity, 0);
                  return (
                    <span
                      key={held.id}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px]"
                    >
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-blue-700"
                        onClick={() => handleResumeCart(held.id)}
                        title={`Resume ${held.label}`}
                      >
                        <Play className="h-3 w-3" />
                        {held.label}
                        <span className="tabular-nums text-slate-500">({heldQty})</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Discard ${held.label}`}
                        className="text-slate-400 hover:text-rose-600"
                        onClick={() => removeHeldCart(held.id)}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
              </div>

              {items.length === 0 ? (
                <div className="flex h-36 flex-col items-center justify-center gap-1 rounded border border-dashed border-slate-300 text-xs text-slate-500">
                  <span>Cart is empty.</span>
                  <span>Scan a barcode or add a product from the catalog.</span>
                </div>
              ) : (
                <div className="max-h-[36vh] overflow-auto rounded border border-slate-200">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>SKU</TableHead>
                        <TableHead>Item</TableHead>
                        <TableHead className="text-center">Qty</TableHead>
                        <TableHead className="text-right">Unit Price</TableHead>
                        <TableHead className="text-right">Line Total</TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {items.map((item) => (
                        <TableRow key={item.productId}>
                          <TableCell className="font-mono text-xs text-slate-600">{item.sku}</TableCell>
                          <TableCell>
                            <div className="font-medium text-slate-900">{item.name}</div>
                            {item.quantity > item.available ? (
                              <Badge variant="warning">
                                Only {item.available} left in stock
                              </Badge>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center justify-center gap-1">
                              <Button
                                size="icon"
                                variant="secondary"
                                aria-label={`Decrease ${item.name}`}
                                onClick={() => decrement(item.productId)}
                              >
                                <Minus className="h-3 w-3" />
                              </Button>
                              <span className="w-7 text-center font-mono text-xs tabular-nums">
                                {item.quantity}
                              </span>
                              <Button
                                size="icon"
                                variant="secondary"
                                aria-label={`Increase ${item.name}`}
                                disabled={item.quantity >= item.available}
                                onClick={() => handleIncrement(item.productId)}
                              >
                                <Plus className="h-3 w-3" />
                              </Button>
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">
                            {formatPeso(item.unitPrice)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs font-medium tabular-nums">
                            {formatPeso(item.quantity * item.unitPrice)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Remove ${item.name}`}
                              onClick={() => removeItem(item.productId)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px]">
                <div className="space-y-2">
                  <div className="rounded border border-slate-200 bg-slate-50 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-700">Discount (₱)</span>
                      {discount > 0 ? (
                        discountPin ? (
                          <Badge variant="success">PIN approved</Badge>
                        ) : (
                          <Badge variant="warning">PIN required</Badge>
                        )
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <Input
                        inputMode="decimal"
                        value={discountInput}
                        onChange={(event) => setDiscountInput(event.target.value)}
                        placeholder="0.00"
                        className="w-28 font-mono text-xs tabular-nums"
                        disabled={discount > 0 && Boolean(discountPin)}
                        aria-label="Discount amount"
                      />
                      {discount > 0 && discountPin ? (
                        <Button size="sm" variant="secondary" onClick={handleRemoveDiscount}>
                          <X className="h-3.5 w-3.5" />
                          Remove
                        </Button>
                      ) : (
                        <Button size="sm" variant="secondary" onClick={openDiscountPin}>
                          Apply with PIN
                        </Button>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Manual discounts require an admin PIN override.
                    </p>
                  </div>

                  <div className="rounded border border-slate-200 bg-slate-50 p-2">
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
                        Payment
                        <Select
                          value={paymentMethod}
                          onChange={(event) =>
                            setPaymentMethod(event.target.value as PaymentMethod)
                          }
                          className="w-28"
                        >
                          {PAYMENT_OPTIONS.map((method) => (
                            <option key={method} value={method}>
                              {PAYMENT_LABELS[method]}
                            </option>
                          ))}
                        </Select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
                        Cash Tendered (₱)
                        <Input
                          inputMode="decimal"
                          value={
                            paymentMethod === "cash" ? tendered : totals.total.toFixed(2)
                          }
                          readOnly={paymentMethod !== "cash"}
                          onChange={(event) => setTendered(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") void handleCheckout();
                          }}
                          placeholder="0.00"
                          className="w-32 font-mono text-xs tabular-nums"
                        />
                      </label>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs font-medium text-slate-700">Change Due</span>
                        <span className="flex h-8 items-center rounded border border-slate-200 bg-white px-2 font-mono text-sm font-semibold tabular-nums text-slate-900">
                          {formatPeso(changeDue)}
                        </span>
                      </div>
                    </div>
                    {paymentMethod === "cash" &&
                    tendered.trim() !== "" &&
                    (tenderedNumber == null || tenderedNumber < totals.total) ? (
                      <p className="mt-1.5 text-[11px] text-amber-700">
                        Tendered cash is less than the total due.
                      </p>
                    ) : null}
                  </div>

                  {error ? <ErrorBanner message={error} /> : null}
                  {notice ? <NoticeBanner message={notice} /> : null}
                </div>

                <div className="flex flex-col justify-between gap-2 rounded border border-slate-200 bg-white p-2">
                  <dl className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Subtotal</dt>
                      <dd className="font-mono tabular-nums text-slate-900">
                        {formatPeso(totals.subtotal)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Discount</dt>
                      <dd className="font-mono tabular-nums text-slate-900">
                        -{formatPeso(totals.discount)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Tax</dt>
                      <dd className="font-mono tabular-nums text-slate-900">
                        {formatPeso(totals.tax)}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1 text-sm font-semibold">
                      <dt>Total</dt>
                      <dd className="font-mono tabular-nums">{formatPeso(totals.total)}</dd>
                    </div>
                  </dl>
                  <Button
                    className="w-full"
                    loading={checkoutPending}
                    loadingText="Processing…"
                    disabled={items.length === 0}
                    onClick={() => void handleCheckout()}
                  >
                    Complete Sale (F9)
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Right: Catalog & stock lookup */}
          <Card className="flex min-w-0 flex-col overflow-hidden">
            <CardHeader>
              <CardTitle>Catalog &amp; Stock</CardTitle>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={refreshPending}
                  loadingText="Refreshing…"
                  onClick={() => void handleRefreshCatalog()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh Catalog
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setOtherStockOpen(true)}>
                  <Store className="h-3.5 w-3.5" />
                  Other Branches&apos; Stock
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 p-2">
              {loadError ? <ErrorBanner message={loadError} /> : null}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative min-w-48 flex-1">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <Input
                    ref={searchRef}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder="Scan barcode or search SKU / name (F2)"
                    className="w-full pl-7 font-mono text-xs"
                    autoComplete="off"
                    aria-label="Search products or scan barcode"
                  />
                </div>
                <div className="flex items-center gap-1">
                  {(
                    [
                      { value: "all", label: "All" },
                      { value: "in", label: "In Stock" },
                      { value: "out", label: "Out of Stock" },
                    ] as const
                  ).map((option) => (
                    <Button
                      key={option.value}
                      size="sm"
                      variant={filter === option.value ? "primary" : "secondary"}
                      onClick={() => setFilter(option.value)}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="max-h-[62vh] overflow-auto rounded border border-slate-200">
                {filteredProducts.length === 0 ? (
                  <p className="px-3 py-8 text-center text-xs text-slate-500">
                    No products match the current filter.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Product</TableHead>
                        <TableHead className="text-right">Price</TableHead>
                        <TableHead className="text-right">Stock</TableHead>
                        <TableHead className="text-right">Add</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredProducts.map((product) => {
                        const inCart = cartQty.get(product.id) ?? 0;
                        const out = product.stock <= 0;
                        return (
                          <TableRow key={product.id} className={out ? "opacity-70" : undefined}>
                            <TableCell>
                              <div className="font-medium text-slate-900">{product.name}</div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {product.sku}
                                {product.barcode ? ` · ${product.barcode}` : ""}
                              </div>
                              <div className="text-[11px] text-slate-500">{product.categoryName}</div>
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums">
                              {formatPeso(product.selling_price)}
                            </TableCell>
                            <TableCell className="text-right">
                              {out ? (
                                <Badge variant="danger">Out of Stock</Badge>
                              ) : (
                                <span className="font-mono text-xs tabular-nums text-slate-700">
                                  {product.stock}{" "}
                                  <span className="text-[11px] text-slate-500">{product.unit}</span>
                                </span>
                              )}
                              {inCart > 0 ? (
                                <div className="text-[11px] tabular-nums text-blue-700">
                                  {inCart} in cart
                                </div>
                              ) : null}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={out}
                                onClick={() => handleAddProduct(product)}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Add
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </div>

              <p className="text-[11px] text-slate-500">
                Stock counts are read-only and refresh after every sale or void. Final stock
                checks happen atomically in the database at checkout.
              </p>
            </CardContent>
          </Card>
        </div>
      </main>

      <PrintArea receipt={receipt} />

      {/* Discount admin PIN dialog */}
      <Dialog
        open={discountPinOpen}
        onOpenChange={(open) => {
          setDiscountPinOpen(open);
          if (!open) setDiscountPinError(null);
        }}
        title="Admin PIN — Apply Discount"
        description={`Approve a ${formatPeso(discountDraftAmount)} discount on this sale.`}
      >
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void handleApplyDiscountPin();
          }}
        >
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
            Admin PIN
            <Input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={discountPinValue}
              onChange={(event) =>
                setDiscountPinValue(event.target.value.replace(/\D/g, "").slice(0, 8))
              }
              placeholder="4–8 digit PIN"
              className="w-40 font-mono tracking-widest"
            />
          </label>
          {discountPinError ? <ErrorBanner message={discountPinError} /> : null}
          <div className="flex justify-end gap-1.5">
            <Button variant="secondary" onClick={() => setDiscountPinOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={pinPending}
              loadingText="Verifying…"
              disabled={discountPinValue.length < 4}
            >
              Verify &amp; Apply
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Other branches stock dialog */}
      <Dialog
        open={otherStockOpen}
        onOpenChange={setOtherStockOpen}
        title="Other Branches' Stock"
        description="Read-only availability at sister branches."
        className="max-w-2xl"
      >
        {otherBranches.length === 0 ? (
          <p className="px-1 py-6 text-center text-xs text-slate-500">
            No other branches are configured.
          </p>
        ) : (
          <div className="max-h-[60vh] overflow-auto rounded border border-slate-200">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Product</TableHead>
                  {otherBranches.map((other) => (
                    <TableHead key={other.branchId} className="text-right">
                      {other.branchName}{" "}
                      <span className="font-mono text-[11px]">({other.branchCode})</span>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {catalog.map((product) => (
                  <TableRow key={product.id}>
                    <TableCell>
                      <div className="text-xs font-medium text-slate-900">{product.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{product.sku}</div>
                    </TableCell>
                    {otherBranches.map((other) => {
                      const qty = other.quantities[product.id] ?? 0;
                      return (
                        <TableCell
                          key={other.branchId}
                          className={`text-right font-mono text-xs tabular-nums ${
                            qty > 0 ? "text-slate-900" : "text-slate-400"
                          }`}
                        >
                          {qty}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Dialog>

      <RecentReceiptsDialog
        open={recentOpen}
        onOpenChange={setRecentOpen}
        branchName={branch.name}
        recentSales={recentSales}
        onOpenReceipt={(id) => void openReceipt(id)}
        onOpenVoid={openVoidDialog}
      />

      <VoidDialog
        voidTarget={voidTarget}
        voidReason={voidReason}
        setVoidReason={setVoidReason}
        voidPin={voidPin}
        setVoidPin={setVoidPin}
        voidError={voidError}
        voidPending={voidPending}
        onClose={() => setVoidTarget(null)}
        onSubmit={handleVoidSubmit}
      />

      <ReceiptDialog receipt={receipt} onClose={() => setReceipt(null)} />

      <CloseShiftDialog
        open={closeOpen}
        onOpenChange={(open) => {
          setCloseOpen(open);
          if (!open) setCloseError(null);
        }}
        shift={shift}
        closeSummary={closeSummary}
        countedCash={countedCash}
        setCountedCash={setCountedCash}
        closeError={closeError}
        closePending={closePending}
        onSubmit={() => void handleCloseShift()}
        onDone={() => setCloseOpen(false)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared sub-dialogs
// ---------------------------------------------------------------------------

function CloseShiftDialog({
  open,
  onOpenChange,
  shift,
  closeSummary,
  countedCash,
  setCountedCash,
  closeError,
  closePending,
  onSubmit,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shift: ShiftView | null;
  closeSummary: ClosedShiftSummary | null;
  countedCash: string;
  setCountedCash: (value: string) => void;
  closeError: string | null;
  closePending: boolean;
  onSubmit: () => void;
  onDone: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Close Cash Shift"
      description={
        shift
          ? `Opened ${formatDateTimePHT(shift.opened_at)} · Starting float ${formatPeso(shift.starting_cash)}`
          : closeSummary
            ? "Shift closed and reconciled."
            : undefined
      }
    >
      {closeSummary ? (
        <div className="space-y-3">
          <div className="space-y-1 rounded border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-600">Expected Cash</span>
              <span className="font-mono tabular-nums text-slate-900">
                {formatPeso(closeSummary.expectedCash)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Counted Cash</span>
              <span className="font-mono tabular-nums text-slate-900">
                {formatPeso(closeSummary.countedCash)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold">
              <span>Variance</span>
              <span
                className={`font-mono tabular-nums ${
                  closeSummary.variance === 0
                    ? "text-slate-900"
                    : closeSummary.variance > 0
                      ? "text-emerald-700"
                      : "text-rose-700"
                }`}
              >
                {formatPeso(closeSummary.variance)}
              </span>
            </div>
          </div>
          <div className="flex justify-end">
            <Button onClick={onDone}>Done</Button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
            Counted Cash in Drawer (₱)
            <Input
              inputMode="decimal"
              autoFocus
              value={countedCash}
              onChange={(event) => setCountedCash(event.target.value)}
              placeholder="0.00"
              className="w-40 font-mono tabular-nums"
            />
          </label>
          <p className="text-[11px] text-slate-500">
            Expected cash = starting float + completed cash sales on this shift. Voided sales are
            excluded.
          </p>
          {closeError ? <ErrorBanner message={closeError} /> : null}
          <div className="flex justify-end gap-1.5">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={closePending} loadingText="Closing…">
              Close Shift
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function PrintArea({ receipt }: { receipt: SaleReceipt | null }) {
  if (!receipt) return null;
  return (
    <div className="receipt-print">
      <ReceiptPaper receipt={receipt} />
    </div>
  );
}

function ReceiptDialog({
  receipt,
  onClose,
}: {
  receipt: SaleReceipt | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={Boolean(receipt)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Receipt"
      description={receipt ? `${receipt.receipt_no} · ${receipt.status}` : undefined}
      className="max-w-sm"
    >
      {receipt ? (
        <div className="space-y-3">
          <div className="mx-auto w-fit border border-slate-300 bg-white shadow-sm">
            <ReceiptPaper receipt={receipt} />
          </div>
          <div className="flex justify-end gap-1.5">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Button onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Print 80mm Receipt
            </Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}

function RecentReceiptsDialog({
  open,
  onOpenChange,
  branchName,
  recentSales,
  onOpenReceipt,
  onOpenVoid,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchName: string;
  recentSales: RecentSale[];
  onOpenReceipt: (saleId: string) => void;
  onOpenVoid: (sale: RecentSale) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Recent Receipts"
      description={`${branchName} — reprint or void recent sales.`}
      className="max-w-3xl"
    >
      {recentSales.length === 0 ? (
        <p className="px-1 py-6 text-center text-xs text-slate-500">
          No sales recorded at this branch yet.
        </p>
      ) : (
        <div className="max-h-[60vh] overflow-auto rounded border border-slate-200">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Receipt</TableHead>
                <TableHead>Time</TableHead>
                <TableHead>Cashier</TableHead>
                <TableHead className="text-right">Items</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recentSales.map((sale) => (
                <TableRow key={sale.id}>
                  <TableCell className="font-mono text-xs text-slate-700">
                    {sale.receipt_no}
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-600">
                    {formatDateTimePHT(sale.created_at)}
                  </TableCell>
                  <TableCell className="text-xs text-slate-600">{sale.cashierName}</TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums">
                    {sale.itemCount}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums">
                    {formatPeso(sale.total_amount)}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        sale.status === "voided"
                          ? "danger"
                          : sale.status === "completed"
                            ? "success"
                            : "warning"
                      }
                    >
                      {sale.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onOpenReceipt(sale.id)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Receipt
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={sale.status !== "completed"}
                        onClick={() => onOpenVoid(sale)}
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Void
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Dialog>
  );
}

function VoidDialog({
  voidTarget,
  voidReason,
  setVoidReason,
  voidPin,
  setVoidPin,
  voidError,
  voidPending,
  onClose,
  onSubmit,
}: {
  voidTarget: RecentSale | null;
  voidReason: string;
  setVoidReason: (value: string) => void;
  voidPin: string;
  setVoidPin: (value: string) => void;
  voidError: string | null;
  voidPending: boolean;
  onClose: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Dialog
      open={Boolean(voidTarget)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Void Sale"
      description={
        voidTarget
          ? `${voidTarget.receipt_no} · ${formatPeso(voidTarget.total_amount)} — stock is restored atomically.`
          : undefined
      }
    >
      <form className="space-y-3" onSubmit={onSubmit}>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
          Reason
          <Input
            autoFocus
            value={voidReason}
            onChange={(event) => setVoidReason(event.target.value)}
            placeholder="e.g. Wrong item rung up"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
          Admin PIN
          <Input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={voidPin}
            onChange={(event) => setVoidPin(event.target.value.replace(/\D/g, "").slice(0, 8))}
            placeholder="4–8 digit PIN"
            className="w-40 font-mono tracking-widest"
          />
        </label>
        {voidError ? <ErrorBanner message={voidError} /> : null}
        <div className="flex justify-end gap-1.5">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="danger"
            loading={voidPending}
            loadingText="Voiding…"
            disabled={voidReason.trim().length < 3 || voidPin.length < 4}
          >
            Void Sale
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
