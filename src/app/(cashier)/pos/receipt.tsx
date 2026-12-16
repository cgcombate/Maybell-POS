import { formatPeso } from "@/lib/format";
import type { PaymentMethod, SaleStatus } from "@/types/database";
import type { SaleReceipt } from "@/types/pos";

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  ewallet: "E-Wallet",
  other: "Other",
};

const STATUS_LABELS: Record<SaleStatus, string> = {
  completed: "COMPLETED",
  voided: "VOIDED",
  pending: "PENDING",
};

function receiptDate(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-PH", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** 80mm thermal receipt layout. Plain black-on-white, monospace, no chrome. */
export function ReceiptPaper({ receipt }: { receipt: SaleReceipt }) {
  return (
    <div className="w-[80mm] bg-white p-2 font-mono text-[11px] leading-tight text-black">
      <div className="text-center">
        <div className="text-sm font-bold tracking-wide">MAYBELL POS</div>
        <div>
          {receipt.branchName} ({receipt.branchCode})
        </div>
        {receipt.branchAddress ? <div>{receipt.branchAddress}</div> : null}
      </div>

      <div className="my-1 border-t border-dashed border-black" />

      {receipt.status === "voided" ? (
        <div className="my-1 border border-black py-0.5 text-center font-bold tracking-widest">
          *** VOIDED ***
        </div>
      ) : null}

      <div className="flex justify-between gap-2">
        <span>Receipt</span>
        <span>{receipt.receipt_no}</span>
      </div>
      <div className="flex justify-between gap-2">
        <span>Date</span>
        <span>{receiptDate(receipt.created_at)}</span>
      </div>
      <div className="flex justify-between gap-2">
        <span>Cashier</span>
        <span>{receipt.cashierName}</span>
      </div>
      <div className="flex justify-between gap-2">
        <span>Status</span>
        <span>{STATUS_LABELS[receipt.status]}</span>
      </div>

      <div className="my-1 border-t border-dashed border-black" />

      <div className="space-y-1">
        {receipt.items.map((item, index) => (
          <div key={`${item.sku}-${index}`}>
            <div>{item.productName}</div>
            <div className="flex justify-between gap-2">
              <span>
                {item.quantity} x {formatPeso(item.unit_price)}
              </span>
              <span>{formatPeso(item.line_total)}</span>
            </div>
            {item.sku ? <div className="text-[10px]">SKU {item.sku}</div> : null}
          </div>
        ))}
      </div>

      <div className="my-1 border-t border-dashed border-black" />

      <div className="space-y-0.5">
        <div className="flex justify-between gap-2">
          <span>Subtotal</span>
          <span>{formatPeso(receipt.subtotal)}</span>
        </div>
        {receipt.discount_amount > 0 ? (
          <div className="flex justify-between gap-2">
            <span>Discount</span>
            <span>-{formatPeso(receipt.discount_amount)}</span>
          </div>
        ) : null}
        {receipt.tax_amount > 0 ? (
          <div className="flex justify-between gap-2">
            <span>Tax</span>
            <span>{formatPeso(receipt.tax_amount)}</span>
          </div>
        ) : null}
        <div className="flex justify-between gap-2 border-t border-black pt-0.5 text-xs font-bold">
          <span>TOTAL</span>
          <span>{formatPeso(receipt.total_amount)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Payment</span>
          <span>{PAYMENT_LABELS[receipt.payment_method]}</span>
        </div>
        {receipt.amount_tendered != null ? (
          <div className="flex justify-between gap-2">
            <span>Tendered</span>
            <span>{formatPeso(receipt.amount_tendered)}</span>
          </div>
        ) : null}
        {receipt.change_due != null ? (
          <div className="flex justify-between gap-2">
            <span>Change</span>
            <span>{formatPeso(receipt.change_due)}</span>
          </div>
        ) : null}
      </div>

      {receipt.status === "voided" && receipt.voidedByName ? (
        <>
          <div className="my-1 border-t border-dashed border-black" />
          <div>Voided — approved by {receipt.voidedByName}</div>
        </>
      ) : null}

      <div className="my-1 border-t border-dashed border-black" />
      <div className="text-center">
        <div>Thank you for shopping with us!</div>
        <div className="text-[10px]">This serves as your sales invoice.</div>
      </div>
    </div>
  );
}
