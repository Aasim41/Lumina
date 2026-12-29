import type { Metadata, Viewport } from "next";
import { Toaster } from 'react-hot-toast';

import "./globals.css";
import { GlobalBackHandler } from "@/components/GlobalBackHandler";
import { GlobalAutoTrackBridge } from "@/components/GlobalAutoTrackBridge";

export const metadata: Metadata = {
  title: "Lumina — Expense & Daily Budget Tracker",
  description: "Private on-device expense tracker, daily spend limit, and automatic SMS ledger.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/lumina_icon.webp", type: "image/webp" },
      { url: "/lumina_icon.png", type: "image/png" },
      { url: "/favicon.ico" },
    ],
    apple: "/lumina_icon.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Lumina",
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="bg-[#000000] overflow-x-hidden">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="preload"
          as="style"
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400..800&family=Space+Grotesk:wght@400..700&display=swap"
        />
        <noscript>
          <link
            href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400..800&family=Space+Grotesk:wght@400..700&display=swap"
            rel="stylesheet"
          />
        </noscript>
      </head>
      <body className="antialiased bg-[#000000] text-foreground min-h-screen overflow-x-hidden w-full">
        <GlobalBackHandler />
        <GlobalAutoTrackBridge />
        <main className="w-full max-w-md md:max-w-3xl lg:max-w-5xl mx-auto min-h-screen relative bg-[#000000] overflow-x-hidden">
          {children}
        </main>
        <Toaster 
          position="top-center"
          toastOptions={{
            style: {
              background: '#111114',
              color: '#f8fafc',
              border: '1px solid rgba(255,255,255,0.08)',
            }
          }}
        />
      </body>
    </html>
  );
}
