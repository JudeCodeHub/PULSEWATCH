import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PRODUCT_NAME } from "@pulsewatch/config";
import "./globals.css";

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: "API monitoring and incident management for small teams.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
