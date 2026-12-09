import Link from "next/link";

import { CartLink } from "@/components/cart/CartLink";

/**
 * The site header.
 *
 * The brand is a text wordmark, not an image. It used to be
 * `next/image src="/logo.png"`, and that file has never existed — `public/`
 * has been empty since the starter template was cleaned out, so every page
 * in the app was requesting a 404 and rendering a broken image.
 *
 * A wordmark is not a placeholder standing in for the real thing: it loads
 * instantly, scales, stays sharp on any screen, and is readable to a
 * screen reader without alt text. If a real logo arrives, drop it in
 * `public/` and swap this element — but nothing is waiting on that.
 */
const LINKS = [
  { href: "/", label: "Home" },
  { href: "/menu", label: "Menu" },
  { href: "/track-order", label: "Track Order" },
  { href: "/contact", label: "Contact" },
];

export function Navbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-orange-100 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-6 px-6">
        <Link href="/" className="flex shrink-0 flex-col leading-none">
          <span className="text-xl font-extrabold tracking-tight text-[#3D2418]">
            Mama F
          </span>
          <span className="text-sm font-semibold uppercase tracking-widest text-[#F47C20]">
            Empanada
          </span>
        </Link>

        <nav className="flex items-center gap-6 text-sm font-medium sm:gap-8">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="font-medium text-[#3D2418] transition-colors hover:text-[#F47C20]"
            >
              {link.label}
            </Link>
          ))}

          <CartLink />
        </nav>
      </div>
    </header>
  );
}
