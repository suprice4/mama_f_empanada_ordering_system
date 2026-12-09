import Link from "next/link";
import Image from "next/image";

import { CartLink } from "@/components/cart/CartLink";

export function Navbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-orange-100 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-6">
        <Link href="/" className="flex items-center">
            <Image
                src="/logo.png"
                alt="Mama F Empanada"
                width={72}
                height={72}
                priority
            />
        </Link>

        <nav className="flex items-center gap-8 text-sm font-medium">
          <Link
            href="/"
            className="font-medium text-[#3D2418] transition-colors hover:text-[#F47C20]"
          >
            Home
          </Link>

          <Link
            href="/menu"
            className="font-medium text-[#3D2418] transition-colors hover:text-[#F47C20]"
          >
            Menu
          </Link>

          <Link
            href="/track-order"
            className="font-medium text-[#3D2418] transition-colors hover:text-[#F47C20]"
          >
            Track Order
          </Link>

          <Link
            href="/contact"
            className="font-medium text-[#3D2418] transition-colors hover:text-[#F47C20]"
          >
            Contact
          </Link>

          <CartLink />
        </nav>
      </div>
    </header>
  );
}