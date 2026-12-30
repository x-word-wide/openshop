"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import SignInModal from "@/components/SignInModal";

const SignInContext = createContext<{ openSignIn: () => void }>({
  openSignIn: () => {},
});

/// Available on every page (including standalone ones like /deal/new), so no
/// button can ever point at a dead sign-in handler.
export function useSignIn() {
  return useContext(SignInContext);
}

export function SignInProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <SignInContext.Provider value={{ openSignIn: () => setOpen(true) }}>
      {children}
      <SignInModal open={open} onClose={() => setOpen(false)} />
    </SignInContext.Provider>
  );
}
