"use client";

import { useEffect } from "react";
import { consumeAuthRedirect } from "@/lib/auth";

/// Consumes the OAuth callback redirect (`?auth=…&session=…`) once on mount: stores the
/// session token and strips the params from the URL so a refresh can't replay them.
export function AuthRedirectHandler() {
  useEffect(() => {
    consumeAuthRedirect();
  }, []);
  return null;
}
