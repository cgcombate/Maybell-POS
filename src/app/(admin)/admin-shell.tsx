"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  BarChart3,
  Boxes,
  LayoutDashboard,
  LogOut,
  Package,
  Settings,
  Users,
} from "lucide-react";

import { signOut } from "@/actions/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/inventory", label: "Inventory", icon: Package },
  { href: "/transfers", label: "Stock Transfers", icon: ArrowLeftRight },
  { href: "/users", label: "Users", icon: Users },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AdminShell({
  fullName,
  role,
  children,
}: {
  fullName: string;
  role: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const active = NAV.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );

  return (
    <div className="flex min-h-screen bg-slate-100">
      <aside className="flex w-56 shrink-0 flex-col bg-blue-800 text-white">
        <div className="flex h-12 items-center gap-2 border-b border-blue-900 px-3">
          <Boxes className="h-4 w-4 shrink-0" />
          <span className="text-sm font-semibold tracking-tight">Maybell POS</span>
        </div>
        <nav aria-label="Admin" className="flex-1 space-y-0.5 p-2">
          {NAV.map((item) => {
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-2 rounded-r border-l-2 px-2.5 py-1.5 text-sm transition-colors",
                  isActive
                    ? "border-white bg-blue-900 font-medium text-white"
                    : "border-transparent text-blue-100 hover:bg-blue-700 hover:text-white",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
          <h1 className="text-sm font-semibold text-slate-900">
            {active?.label ?? "Admin"}
          </h1>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs">
              <span className="font-medium text-slate-700">{fullName}</span>
              <Badge variant="info" className="uppercase">
                {role}
              </Badge>
            </div>
            <form action={signOut}>
              <Button type="submit" variant="secondary" size="sm">
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </Button>
            </form>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-4">{children}</main>
      </div>
    </div>
  );
}
