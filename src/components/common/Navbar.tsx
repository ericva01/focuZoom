"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { SignInButton, Show, UserButton, ClerkLoaded, ClerkLoading, ClerkFailed } from "@clerk/react";
import { Logo } from "@/components/common/Logo";
import { LanguageSwitcher } from "@/components/common/LanguageSwitcher";
import { useLanguage } from "@/context/LanguageContext";
import { useSiteCopy, container, GITHUB_URL } from "@/components/site/ui";

const linkClass = "rounded-full px-3 py-2 transition-colors hover:bg-white/[0.07] hover:text-studio-keydeep";
const currentClass = "rounded-full bg-white/[0.1] px-3 py-2 text-studio-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_4px_12px_-6px_rgba(0,0,0,0.55)]";

export function Navbar() {
  const pathname = usePathname() ?? "";
  const { t, localePath } = useLanguage();
  const copy = useSiteCopy().nav;
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const links = [
    { label: copy.features, path: "/features" },
    { label: copy.download, path: "/download" },
    { label: copy.about, path: "/about" },
  ];

  const signInLink = (
    <Link href={localePath("/sign-in")} className={linkClass}>
      {copy.signIn}
    </Link>
  );

  return (
    <header className="site-nav-shell relative z-40 pt-3 font-display lg:sticky lg:top-0">
      <a href="#main-content" className="website-skip-link">
        {t.nav.skipToContent}
      </a>
      <div className={container}>
      <div data-scrolled={scrolled} className="site-nav flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-2.5 pl-5 pr-2.5">
        <Link href={localePath("/")} aria-label="FucuFlow home" className="flex min-h-[44px] items-center">
          <Logo size="md" />
        </Link>

        <nav aria-label={copy.main} className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[17px]">
          {links.map((link) => {
            const current = pathname.includes(link.path);
            return (
              <Link
                key={link.path}
                href={localePath(link.path)}
                aria-current={current ? "page" : undefined}
                className={current ? currentClass : linkClass}
              >
                {link.label}
              </Link>
            );
          })}
          <a href={GITHUB_URL} target="_blank" rel="noreferrer" className={linkClass}>
            {copy.github}
          </a>

          <ClerkLoading>{signInLink}</ClerkLoading>
          <ClerkFailed>{signInLink}</ClerkFailed>
          <ClerkLoaded>
            <Show when="signed-out">
              <SignInButton mode="modal">
                <button type="button" className={linkClass}>
                  {copy.signIn}
                </button>
              </SignInButton>
            </Show>
            <Show when="signed-in">
              <UserButton />
            </Show>
          </ClerkLoaded>

          <LanguageSwitcher variant="navbar" />

          <Link
            href={localePath("/editor?create=true")}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.07] px-4 font-medium text-studio-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] transition-colors hover:bg-white/[0.16]"
            title="Create new video"
          >
            <span>+ Create</span>
          </Link>

          <Link
            href={localePath("/editor")}
            className="inline-flex min-h-[44px] items-center rounded-full bg-gradient-to-b from-brand-bright to-studio-key px-5 font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_22px_-8px_rgba(242,106,33,0.7)] transition-all hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_12px_28px_-8px_rgba(242,106,33,0.85)] hover:brightness-110"
          >
            {copy.openStudio}
          </Link>
        </nav>
      </div>
      </div>
    </header>
  );
}
