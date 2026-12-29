"use client";

import { Toaster as SonnerToaster } from "sonner";
import { useThemeMode } from "@/lib/useThemeMode";

/// Global toast host. Styled with the BuyChat tokens in globals.css so feedback uses
/// the same warm surfaces, ink and accents as the rest of the app.
export function Toaster() {
  const theme = useThemeMode();
  return (
    <SonnerToaster
      position="top-center"
      theme={theme}
      closeButton
      offset={18}
      gap={10}
      toastOptions={{
        duration: 4200,
        className: "openshop-toast",
      }}
    />
  );
}
