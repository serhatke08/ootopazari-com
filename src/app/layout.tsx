import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { NavSkeletonGate } from "@/components/NavSkeletonGate";
import { MobileBottomNavRoot } from "@/components/MobileBottomNavRoot";
import { SiteHeaderFallback, SiteMainShell } from "@/components/SiteListingChrome";
import { AppNavigationMemory } from "@/components/AppNavigationMemory";
import { AuthHashCatcher } from "@/components/AuthHashCatcher";
import { SiteSearchProvider } from "@/components/SiteSearchProvider";
import { AppDownloadPromoPopup } from "@/components/AppDownloadPromoPopup";
import { DealerCircleOverlay } from "@/components/bayi/DealerCircleReveal";
import { getSiteOrigin } from "@/lib/site-url";
import {
  SITE_DISPLAY_NAME,
  SITE_HOME_DESCRIPTION,
  SITE_HOME_OG_DESCRIPTION,
  SITE_HOME_TITLE,
  SITE_HOME_TWITTER_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_OG_IMAGE,
} from "@/lib/seo-brand";
import { ADSENSE_CLIENT_ID } from "@/lib/adsense";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
  colorScheme: "light",
  interactiveWidget: "overlays-content",
};

export const metadata: Metadata = {
  metadataBase: new URL(getSiteOrigin()),
  applicationName: SITE_DISPLAY_NAME,
  title: {
    default: SITE_HOME_TITLE,
    template: `%s | ${SITE_DISPLAY_NAME}`,
  },
  description: SITE_HOME_DESCRIPTION,
  keywords: [...SITE_KEYWORDS],
  // Canonical burada tanımlanmaz: alt sayfalar miras alıp ana sayfayı gösteriyordu.
  // Her sayfa kendi canonical adresini verir.
  openGraph: {
    type: "website",
    locale: "tr_TR",
    url: "/",
    siteName: SITE_DISPLAY_NAME,
    title: SITE_HOME_TITLE,
    description: SITE_HOME_OG_DESCRIPTION,
    images: [SITE_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_HOME_TITLE,
    description: SITE_HOME_TWITTER_DESCRIPTION,
    images: [SITE_OG_IMAGE.url],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? {
        verification: {
          google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
        },
      }
    : {}),
  appleWebApp: {
    title: SITE_DISPLAY_NAME,
    capable: true,
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/menu/pazar.png?v=20260413", sizes: "32x32", type: "image/png" },
      { url: "/menu/pazar.png?v=20260413", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/menu/pazar.png?v=20260413",
    apple: "/menu/pazar.png?v=20260413",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr" className="h-full antialiased">
      <head>
        <link
          rel="icon"
          href="/menu/pazar.png?v=20260413"
          type="image/png"
          sizes="32x32"
        />
        <link
          rel="shortcut icon"
          href="/menu/pazar.png?v=20260413"
          type="image/png"
        />
        <link
          rel="apple-touch-icon"
          href="/menu/pazar.png?v=20260413"
        />
        <meta name="google-adsense-account" content={ADSENSE_CLIENT_ID} />
      </head>
      <body className="flex min-h-full flex-col bg-zinc-50 text-zinc-900">
        <Script
          id="adsense-loader"
          src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT_ID}`}
          strategy="afterInteractive"
          crossOrigin="anonymous"
        />
        <SiteSearchProvider>
          <div className="site-app-shell flex min-h-full flex-1 flex-col">
          <Suspense fallback={null}>
            <AppNavigationMemory />
          </Suspense>
          <AuthHashCatcher />
          <Suspense fallback={<SiteHeaderFallback />}>
            <SiteHeader />
          </Suspense>
          <SiteMainShell>
            <main className="flex w-full shrink-0 flex-col bg-zinc-50">
              {children}
            </main>
            <SiteFooter loggedIn={false} hasListings={false} />
          </SiteMainShell>
          <NavSkeletonGate />
          <Suspense fallback={null}>
            <AppDownloadPromoPopup />
          </Suspense>
          <MobileBottomNavRoot />
          <DealerCircleOverlay />
          </div>
        </SiteSearchProvider>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
