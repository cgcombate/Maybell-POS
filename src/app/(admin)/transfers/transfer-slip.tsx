import { formatDateTimePHT } from "@/lib/datetime";
import { TRANSFER_STATUS_META } from "@/lib/transfer-status";
import type { TransferView } from "@/types/transfers";

/**
 * Printable warehouse manifest. Hidden on screen via `.transfer-slip-print`
 * in globals.css and revealed only under `@media print`.
 */
export function TransferSlip({ transfer }: { transfer: TransferView }) {
  const status = TRANSFER_STATUS_META[transfer.status];

  return (
    <div className="transfer-slip-print bg-white text-slate-900">
      <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
        <div>
          <h1 className="text-lg font-bold uppercase tracking-wide">Stock Transfer Manifest</h1>
          <p className="text-xs text-slate-600">Maybell POS · Internal Branch Transfer</p>
        </div>
        <div className="text-right">
          <div className="font-mono text-base font-bold">{transfer.referenceNo}</div>
          <div className="text-xs">Status: {status.label}</div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
        <div className="rounded border border-slate-400 p-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            From (Source)
          </div>
          <div className="mt-0.5 font-semibold">{transfer.fromBranchName}</div>
          <div className="font-mono text-slate-600">{transfer.fromBranchCode}</div>
        </div>
        <div className="rounded border border-slate-400 p-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            To (Destination)
          </div>
          <div className="mt-0.5 font-semibold">{transfer.toBranchName}</div>
          <div className="font-mono text-slate-600">{transfer.toBranchCode}</div>
        </div>
      </div>

      <table className="mt-3 w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className="border border-slate-400 px-2 py-1 text-left">SKU</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Product</th>
            <th className="border border-slate-400 px-2 py-1 text-right">Quantity</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Unit</th>
          </tr>
        </thead>
        <tbody>
          {transfer.items.map((item) => (
            <tr key={item.id}>
              <td className="border border-slate-400 px-2 py-1 font-mono">{item.sku}</td>
              <td className="border border-slate-400 px-2 py-1">{item.name}</td>
              <td className="border border-slate-400 px-2 py-1 text-right font-mono tabular-nums">
                {item.quantity}
              </td>
              <td className="border border-slate-400 px-2 py-1">{item.unit}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="border border-slate-400 px-2 py-1 font-semibold" colSpan={2}>
              Total
            </td>
            <td className="border border-slate-400 px-2 py-1 text-right font-mono font-semibold tabular-nums">
              {transfer.totalUnits}
            </td>
            <td className="border border-slate-400 px-2 py-1" />
          </tr>
        </tfoot>
      </table>

      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <div>
          <span className="font-semibold">Created by:</span> {transfer.createdByName}
        </div>
        <div>
          <span className="font-semibold">Created at:</span> {formatDateTimePHT(transfer.createdAt)}
        </div>
        <div>
          <span className="font-semibold">Dispatched at:</span>{" "}
          {formatDateTimePHT(transfer.dispatchedAt)}
        </div>
        <div>
          <span className="font-semibold">Received by:</span>{" "}
          {transfer.receivedByName ?? "—"}
        </div>
        <div>
          <span className="font-semibold">Received at:</span>{" "}
          {formatDateTimePHT(transfer.receivedAt)}
        </div>
      </div>

      {transfer.notes ? (
        <div className="mt-3 rounded border border-slate-400 p-2 text-xs">
          <span className="font-semibold">Notes:</span> {transfer.notes}
        </div>
      ) : null}

      <div className="mt-10 grid grid-cols-2 gap-8 text-xs">
        <div className="border-t border-slate-500 pt-1">Released by (Name / Signature / Date)</div>
        <div className="border-t border-slate-500 pt-1">
          Received by (Name / Signature / Date)
        </div>
      </div>
    </div>
  );
}
