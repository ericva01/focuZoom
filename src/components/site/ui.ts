"use client";

import { useLanguage } from "@/context/LanguageContext";
import { siteCopy } from "@/lib/i18n/siteCopy";

/** Website copy in the visitor's language. */
export function useSiteCopy() {
  const { locale } = useLanguage();
  return siteCopy[locale] ?? siteCopy.kh;
}

export const GITHUB_URL = "https://github.com/ericva01/focuZoom";

// Shared class recipes for the marketing site, so every page uses one scale.
export const container = "mx-auto w-full max-w-[1280px] px-5 sm:px-8 lg:px-16";
export const h1 = "font-display font-normal text-balance tracking-[-0.025em] leading-[1.03] text-[clamp(2.75rem,5.6vw,4.9rem)]";
export const pageTitle = "font-display font-normal text-balance tracking-[-0.025em] leading-[1.05] text-[clamp(2.5rem,5vw,4.5rem)]";
export const h2 = "font-display font-normal tracking-[-0.02em] leading-[1.1] text-[clamp(2rem,3.6vw,3rem)]";
export const h3 = "font-display font-medium text-2xl leading-tight";
export const lead = "text-xl leading-[1.55] text-studio-body";
export const body = "text-studio-body";
export const btnPrimary = "site-shine inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-gradient-to-b from-brand-bright to-studio-key px-7 font-display text-lg font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_12px_30px_-10px_rgba(242,106,33,0.7)] ring-1 ring-white/10 transition-all hover:-translate-y-0.5 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_18px_40px_-10px_rgba(242,106,33,0.85)] hover:brightness-110 active:translate-y-0";
export const btnSecondary = "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-7 font-display text-lg font-medium text-studio-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_10px_24px_-14px_rgba(0,0,0,0.6)] backdrop-blur-xl transition-all hover:-translate-y-0.5 hover:bg-white/[0.1] active:translate-y-0";
export const textLink = "underline decoration-studio-line underline-offset-[5px] hover:text-studio-keydeep";
