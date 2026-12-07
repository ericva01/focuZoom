"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { Navbar } from "@/components/common/Navbar";
import { Footer } from "@/components/common/Footer";
import { useLanguage } from "@/context/LanguageContext";
import { useSiteCopy, container, btnPrimary, btnSecondary } from "@/components/site/ui";

const REVEAL_TARGETS = [
  "main h2",
  "main .site-glass",
  "main .site-glass-strong",
  "main .site-glass-dark",
  "main .site-reveal",
  "main tbody tr",
  "main ol > li",
  "main ul > li",
  "main [role='group'] > button",
].join(", ");

/** Fades panels in as they scroll into view and feeds the cursor position to the glass spotlight. */
function useSiteMotion(rootRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const onMove = (e: PointerEvent) => {
      const panel = (e.target as Element | null)?.closest?.(".site-glass, .site-glass-strong") as HTMLElement | null;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      panel.style.setProperty("--mx", `${e.clientX - rect.left}px`);
      panel.style.setProperty("--my", `${e.clientY - rect.top}px`);
    };
    const onLeave = (e: PointerEvent) => {
      const panel = (e.target as Element | null)?.closest?.(".site-glass, .site-glass-strong") as HTMLElement | null;
      if (panel && !panel.contains(e.relatedTarget as Node | null)) {
        panel.style.removeProperty("--mx");
        panel.style.removeProperty("--my");
      }
    };
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerout", onLeave);

    let observer: IntersectionObserver | null = null;
    let mutations: MutationObserver | null = null;
    let frame = 0;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!calm && "IntersectionObserver" in window) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              observer?.unobserve(entry.target);
            }
          }
        },
        { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
      );
      // Arms any panel not yet seen; runs again when content loads later (release lists, tables).
      const armed = new WeakSet<Element>();
      const scan = () => {
        const header = root.querySelector("main > section:first-child");
        const fresh = Array.from(root.querySelectorAll<HTMLElement>(REVEAL_TARGETS)).filter(
          (el) => !armed.has(el) && (!header?.contains(el) || el.matches(".site-glass, .site-glass-strong")),
        );
        // Stagger siblings that share a parent, so a row of cards ripples in.
        const seen = new Map<Element | null, number>();
        for (const el of fresh) {
          const i = seen.get(el.parentElement) ?? 0;
          seen.set(el.parentElement, i + 1);
          armed.add(el);
          el.classList.add("site-reveal");
          el.style.setProperty("--reveal-delay", `${Math.min(i, 8) * 70}ms`);
          observer!.observe(el);
        }
      };
      scan();
      root.classList.add("site-reveal-ready");
      const main = root.querySelector("main");
      if (main) {
        mutations = new MutationObserver(() => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(scan);
        });
        mutations.observe(main, { childList: true, subtree: true });
      }
    }

    return () => {
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerout", onLeave);
      observer?.disconnect();
      mutations?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [rootRef]);
}

/** Page frame for every marketing page: navbar, main landmark, footer. */
export function SiteShell({ children }: { children: ReactNode }) {
  const { isKhmer } = useLanguage();
  const rootRef = useRef<HTMLDivElement | null>(null);
  useSiteMotion(rootRef);
  return (
    <div ref={rootRef} data-lang={isKhmer ? "km" : "en"} className="website-ui flex min-h-screen flex-col font-serif text-lg leading-[1.6] text-studio-ink selection:bg-studio-key selection:text-white">
      <div className="site-aurora" aria-hidden="true">
        <span className="site-aurora__blob site-aurora__blob--orange" />
        <span className="site-aurora__blob site-aurora__blob--steel" />
        <span className="site-aurora__blob site-aurora__blob--peach" />
        <span className="site-aurora__blob site-aurora__blob--mint" />
        <span className="site-aurora__grid" />
        <span className="site-aurora__grain" />
      </div>
      <Navbar />
      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <Footer />
    </div>
  );
}

/** The site's one primary action, with the desktop download beside it. */
export function StudioActions() {
  const { localePath } = useLanguage();
  const copy = useSiteCopy().home;
  return (
    <div className="flex flex-wrap gap-3.5">
      <Link href={localePath("/editor")} className={btnPrimary}>
        {copy.openStudio}
      </Link>
      <Link href={localePath("/download")} className={btnSecondary}>
        {copy.downloadApp}
      </Link>
    </div>
  );
}

/** Closing band used at the foot of a page. */
export function ClosingAction({ title, large = false }: { title: string; large?: boolean }) {
  return (
    <section className={`${container} pb-24 pt-28`}>
      <div className="site-glass-strong site-sheen flex flex-col items-start gap-7 px-7 py-14 sm:px-14 sm:py-16">
      <h2
        className={`font-display font-normal tracking-[-0.025em] leading-[1.04] ${
          large ? "text-[clamp(2.5rem,5vw,4.5rem)]" : "text-[clamp(2.25rem,4.4vw,3.75rem)]"
        }`}
      >
        {title}
      </h2>
      <StudioActions />
      </div>
    </section>
  );
}
