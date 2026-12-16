/** Deterministic Philippine Peso formatting: `₱1,336.50`. */
export function formatPeso(value: number | null | undefined): string {
  const amount = Number(value ?? 0);
  const sign = amount < 0 ? "-" : "";
  const [whole, frac] = Math.abs(amount).toFixed(2).split(".");
  return `${sign}₱${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac ?? "00"}`;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatTimestamp(value: string | null | undefined): string {
  return value ? value.slice(0, 16).replace("T", " ") : "—";
}
