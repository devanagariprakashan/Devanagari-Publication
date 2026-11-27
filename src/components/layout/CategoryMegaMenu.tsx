"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  X,
  Phone,
  CheckCircle2,
  Grid,
} from "lucide-react";
import { DEFAULT_NAV_COLOR, DEFAULT_NAV_ICON, NAV_COLORS, NAV_GROUPS, NAV_ICONS } from "@/data/categoryNav";

export interface NavCategory {
  id: string;
  name: string;
  slug: string;
  hindi_name?: string | null;
  nav_group?: string | null;
  nav_icon?: string | null;
  nav_badge?: string | null;
  nav_color?: string | null;
}

interface CategoryMegaMenuProps {
  isOpen: boolean;
  onClose: () => void;
  categories: NavCategory[];
  bookCount: number;
  phone: string;
  whatsappUrl: string;
  freeShippingEnabled: boolean;
  freeShippingThreshold: number;
  onSelectSubCategory?: (href: string) => void;
}

export default function CategoryMegaMenu({
  isOpen,
  onClose,
  categories,
  bookCount,
  phone,
  whatsappUrl,
  freeShippingEnabled,
  freeShippingThreshold,
  onSelectSubCategory,
}: CategoryMegaMenuProps) {
  if (!isOpen) return null;

  const handleLinkClick = (href: string) => {
    if (onSelectSubCategory) {
      onSelectSubCategory(href);
    }
    onClose();
  };

  return (
    <>
      {/* SOLID WHITE FULL-WIDTH MEGA MENU CONTAINER */}
      <div
        className="megamenu-content absolute top-full left-0 w-full bg-white border-b border-gray-200/90 shadow-2xl shadow-black/10 z-[100] transition-all duration-200 animate-in fade-in slide-in-from-top-1"
        onMouseLeave={onClose}
      >
        <div className="max-w-[1450px] mx-auto px-4 sm:px-6 lg:px-8 py-5">
          {/* TOP SLIM HEADER STRIP */}
          <div className="flex items-center justify-between pb-3.5 mb-4 border-b border-gray-100">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-[#C61821] flex items-center justify-center text-white shadow-xs">
                <Grid className="w-3.5 h-3.5" />
              </div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs sm:text-sm font-bold text-gray-900 tracking-tight">
                  Shop by Categories &amp; Exams
                </h3>
                {bookCount > 0 && (
                  <span className="hidden sm:inline-flex text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-[#C61821] border border-red-100 uppercase tracking-wider">
                    {bookCount}+ Publications
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <Link
                href="/shop"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-[#C61821] text-xs font-bold transition-all active:scale-95"
              >
                <span>Browse Full Catalog</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer"
                aria-label="Close menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 3-COLUMN GRID: EXAMS | ACADEMIC | LEISURE (live from Admin → Categories) */}
          <div className="grid grid-cols-12 gap-5 lg:gap-6 items-start">
            {NAV_GROUPS.map((group) => {
              const items = categories.filter((category) => category.nav_group === group.id);
              return (
                <div key={group.id} className="col-span-4">
                  <div className="flex items-center gap-2 mb-3">
                    <span className="text-[11px] font-bold tracking-wider uppercase text-[#C61821]">
                      {group.label}
                    </span>
                    <span className="text-[10px] text-gray-400 font-devanagari font-normal hidden xl:inline">
                      ({group.hindiLabel})
                    </span>
                    <div className="h-px flex-1 bg-red-100" />
                  </div>

                  <div className="space-y-1">
                    {items.length === 0 && <p className="text-xs text-gray-400">None yet</p>}
                    {items.map((category) => {
                      const href = `/shop?category=${category.slug}`;
                      const Icon = NAV_ICONS[category.nav_icon ?? DEFAULT_NAV_ICON] ?? NAV_ICONS[DEFAULT_NAV_ICON];
                      const colors = NAV_COLORS[category.nav_color ?? DEFAULT_NAV_COLOR] ?? NAV_COLORS[DEFAULT_NAV_COLOR];
                      return (
                        <Link
                          key={category.id}
                          href={href}
                          onClick={() => handleLinkClick(href)}
                          className="group flex items-center justify-between p-2 rounded-xl hover:bg-red-50/70 border border-transparent hover:border-red-100/60 transition-all duration-150"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 pr-1">
                            <div className={`w-7 h-7 rounded-lg ${colors.iconBg} ${colors.iconColor} flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform shadow-2xs`}>
                              <Icon className="w-3.5 h-3.5" />
                            </div>
                            <div className="flex flex-col truncate">
                              <span className="text-[13px] font-semibold text-gray-800 group-hover:text-[#C61821] transition-colors leading-tight">
                                {category.name}
                              </span>
                              {category.hindi_name && (
                                <span className="text-[10.5px] text-gray-400 font-devanagari font-normal leading-normal pt-0.5 block truncate">
                                  {category.hindi_name}
                                </span>
                              )}
                            </div>
                          </div>

                          {category.nav_badge && (
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase tracking-wider shrink-0 ${colors.badgeColor}`}>
                              {category.nav_badge}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* SLIM FOOTER STRIP */}
          <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
            <div className="flex items-center gap-4">
              {freeShippingEnabled && (
                <span className="flex items-center gap-1.5 text-emerald-600 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Free Shipping on Orders Above ₹{freeShippingThreshold}
                </span>
              )}
            </div>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[#084C38] font-bold hover:underline flex items-center gap-1"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Helpline: {phone}</span>
            </a>
          </div>
        </div>
      </div>
    </>
  );
}
