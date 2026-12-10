"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Package,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import { adminLogin } from "@/actions/auth";

const HIGHLIGHTS = [
  { icon: Package, text: "Orders, shipments and refunds" },
  { icon: BookOpen, text: "Books, stock and pre-orders" },
  { icon: Ticket, text: "Coupons and customers" },
];

const inputClass =
  "w-full rounded-xl border border-stone-300 bg-white py-3 pl-11 text-sm text-stone-900 placeholder:text-stone-400 transition focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10";

export default function AdminLoginPage() {
  const [state, formAction, isPending] = useActionState(adminLogin, {});
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="flex min-h-screen bg-stone-50">
      {/* Brand panel (large screens) */}
      <aside className="relative hidden w-[46%] overflow-hidden bg-gradient-to-br from-brand-600 via-brand-700 to-brand-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <span
          aria-hidden
          className="pointer-events-none absolute -bottom-24 -right-10 select-none font-devanagari text-[26rem] font-bold leading-none text-white/[0.06]"
        >
          दे
        </span>
        <div aria-hidden className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-white/10 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <div className="rounded-2xl bg-white p-2 shadow-lg shadow-black/20">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/devanagari_logo.jpeg" alt="" className="h-12 w-12 object-contain" />
          </div>
          <div>
            <p className="font-serif text-xl font-bold leading-tight">Devanagari Publications</p>
            <p className="text-sm text-white/70">Store admin</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <h2 className="font-serif text-4xl font-bold leading-tight">
            Run your bookstore from one place.
          </h2>
          <ul className="mt-8 space-y-4">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-white/90">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/20">
                  <Icon className="h-4 w-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/60">
          © {new Date().getFullYear()} Devanagari Publications
        </p>
      </aside>

      {/* Sign-in form */}
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex flex-col items-center text-center lg:items-start lg:text-left">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/devanagari_logo.jpeg"
              alt="Devanagari"
              className="mb-6 h-20 w-20 rounded-2xl object-contain shadow-sm ring-1 ring-stone-200 lg:hidden"
            />
            <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Admin access
            </span>
            <h1 className="font-serif text-3xl font-bold text-stone-900">Welcome back</h1>
            <p className="mt-2 text-sm text-stone-500">Sign in to manage your store.</p>
          </div>

          {state.error && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-brand-700"
            >
              {state.error}
            </div>
          )}

          <form action={formAction} className="space-y-5">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-stone-700">
                Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="admin@example.com"
                  className={`${inputClass} pr-4`}
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-stone-700">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className={`${inputClass} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-100 hover:text-stone-700"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isPending}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-brand/25 transition hover:bg-brand-dark hover:shadow-brand/30 focus:outline-none focus:ring-4 focus:ring-brand/20 disabled:cursor-not-allowed disabled:opacity-75"
            >
              {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {isPending ? "Signing in..." : "Sign in"}
            </button>
          </form>

          <div className="mt-8 flex items-center justify-between border-t border-stone-200 pt-6 text-xs text-stone-500">
            <Link href="/" className="inline-flex items-center gap-1.5 font-medium transition hover:text-brand">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to store
            </Link>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3 w-3" />
              Secure sign-in
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
