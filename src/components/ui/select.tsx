import type { SelectHTMLAttributes } from "react";

import { cn } from "./cn";

const BASE =
  "h-8 rounded border border-slate-300 bg-white px-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 disabled:bg-slate-50 disabled:text-slate-500";

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(BASE, className)} {...props} />;
}
