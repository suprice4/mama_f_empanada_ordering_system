import type { Metadata } from "next";
import "./globals.css";

import { Navbar } from "@/components/layout/Navbar";

export const metadata: Metadata = {
  title: "Mama F Empanada",
  description: "Fresh homemade empanadas.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <Navbar />

        <main>{children}</main>
      </body>
    </html>
  );
}