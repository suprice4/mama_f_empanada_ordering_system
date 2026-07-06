import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Mama F Empanada",
  description: "Order freshly made homemade empanadas online.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}