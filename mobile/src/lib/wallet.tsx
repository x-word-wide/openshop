// Wallet + auth context.
//
// Four ways in, in this order:
//   1. Passkey  - Face ID protects a device key (Keychain / Keystore).
//   2. MetaMask - WalletConnect pairing URI deep-linked into MetaMask.
//   3. Trust    - same, into Trust Wallet.
//   4. WalletConnect - our own QR sheet, any wallet.
//
// Screens see one shape: { isConnected, address, client() }.

import "@walletconnect/react-native-compat";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Linking } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { UniversalProvider } from "@walletconnect/universal-provider";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { CHAIN_ID, WC_PROJECT_ID } from "../contracts";
import { localWalletClient, walletClientFor, type Address } from "./chain";

export type WalletKind = "passkey" | "metamask" | "trust" | "walletconnect";
export type WalletStatus = "idle" | "connecting" | "connected";

const PASSKEY_KEY = "openshop.passkey.privateKey";
const KIND_KEY = "openshop.wallet.kind";

const WC_NAMESPACES = {
  eip155: {
    chains: [`eip155:${CHAIN_ID}`],
    methods: [
      "eth_sendTransaction",
      "personal_sign",
      "eth_signTypedData_v4",
      "eth_sign",
    ],
    events: ["chainChanged", "accountsChanged"],
  },
};

const METADATA = {
  name: "BuyChat",
  description: "Programmable escrow on Base",
  url: "https://openshop.ng",
  icons: ["https://openshop.ng/icon.png"],
};

const DEEP_LINKS: Record<
  "metamask" | "trust",
  { native: string; universal: string; store: string }
> = {
  metamask: {
    native: "metamask://wc?uri=",
    universal: "https://metamask.app.link/wc?uri=",
    store: "https://metamask.io/download/",
  },
  trust: {
    native: "trust://wc?uri=",
    universal: "https://link.trustwallet.com/wc?uri=",
    store: "https://trustwallet.com/download",
  },
};

type WcProvider = Awaited<ReturnType<typeof UniversalProvider.init>>;

type WalletContextValue = {
  isConnected: boolean;
  address: Address | null;
  kind: WalletKind | null;
  status: WalletStatus;
  error: string | null;
  sheetVisible: boolean;
  qrUri: string | null;
  deepLinkFailed: boolean;
  open: () => void;
  close: () => void;
  connect: (kind: WalletKind) => Promise<void>;
  signOut: () => Promise<void>;
  clearError: () => void;
  showQr: () => void;
  client: () => ReturnType<typeof walletClientFor> | null;
};

const WalletContext = createContext<WalletContextValue | null>(null);

function addressFromSession(provider: WcProvider | null): Address | null {
  const accounts = provider?.session?.namespaces?.eip155?.accounts;
  if (!accounts || accounts.length === 0) return null;
  const last = accounts[0].split(":").pop();
  return (last as Address) ?? null;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<Address | null>(null);
  const [kind, setKind] = useState<WalletKind | null>(null);
  const [status, setStatus] = useState<WalletStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [qrUri, setQrUri] = useState<string | null>(null);
  const [deepLinkFailed, setDeepLinkFailed] = useState(false);

  const providerRef = useRef<WcProvider | null>(null);
  const kindRef = useRef<WalletKind | null>(null);
  const accountRef = useRef<ReturnType<typeof privateKeyToAccount> | null>(null);
  const cancelledRef = useRef(false);
  const deepLinkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /// Fire the pairing URI at MetaMask / Trust. Falls back to the QR already
  /// on screen if the app never answers within 4s.
  const openWalletDeepLink = useCallback(async (target: "metamask" | "trust", uri: string) => {
    const links = DEEP_LINKS[target];
    const encoded = encodeURIComponent(uri);
    setDeepLinkFailed(false);

    try {
      const nativeUrl = `${links.native}${encoded}`;
      const can = await Linking.canOpenURL(nativeUrl).catch(() => false);
      await Linking.openURL(can ? nativeUrl : `${links.universal}${encoded}`);
    } catch {
      setDeepLinkFailed(true);
    }

    if (deepLinkTimer.current) clearTimeout(deepLinkTimer.current);
    deepLinkTimer.current = setTimeout(() => setDeepLinkFailed(true), 4000);
  }, []);

  // One UniversalProvider for the whole app; restores the last session.
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const provider = await UniversalProvider.init({
          projectId: WC_PROJECT_ID,
          metadata: METADATA,
          logger: "error",
        });
        if (!mounted) return;
        providerRef.current = provider;

        provider.on("display_uri", (uri: string) => {
          setQrUri(uri);
          const current = kindRef.current;
          if (current === "metamask" || current === "trust") {
            openWalletDeepLink(current, uri);
          }
        });

        const restored = addressFromSession(provider);
        if (restored) {
          setAddress(restored);
          const saved = await SecureStore.getItemAsync(KIND_KEY);
          setKind((saved as WalletKind) ?? "walletconnect");
          setStatus("connected");
        }
      } catch {
        // No provider is not fatal - passkey still works.
      }
    })();
    return () => {
      mounted = false;
      if (deepLinkTimer.current) clearTimeout(deepLinkTimer.current);
    };
  }, [openWalletDeepLink]);

  const connectPasskey = useCallback(async () => {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    if (!hasHardware) throw new Error("This device has no biometric unlock.");

    const enrolled = await LocalAuthentication.isEnrolledAsync();
    if (!enrolled) throw new Error("Set up a screen lock or biometric unlock first.");

    let key = await SecureStore.getItemAsync(PASSKEY_KEY);
    const isNew = !key;

    const auth = await LocalAuthentication.authenticateAsync({
      promptMessage: isNew ? "BuyChat" : "Sign in to BuyChat",
      cancelLabel: "Cancel",
      fallbackLabel: "Use passcode",
      disableDeviceFallback: false,
    });
    if (!auth.success) throw new Error("Passkey cancelled.");

    if (!key) {
      key = generatePrivateKey();
      await SecureStore.setItemAsync(PASSKEY_KEY, key, {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
      });
    }

    const account = privateKeyToAccount(key as Hex);
    accountRef.current = account;
    kindRef.current = "passkey";
    setAddress(account.address);
    setKind("passkey");
    setStatus("connected");
    await SecureStore.setItemAsync(KIND_KEY, "passkey");
  }, []);

  const connectWalletConnect = useCallback(
    async (target: "metamask" | "trust" | "walletconnect") => {
      const provider = providerRef.current;
      if (!provider) throw new Error("WalletConnect is still starting. Try again.");

      kindRef.current = target;
      setQrUri(null);
      setDeepLinkFailed(false);

      // Reuse an approved session if one exists.
      const existing = addressFromSession(provider);
      if (existing) {
        kindRef.current = target;
        setAddress(existing);
        setKind(target);
        setStatus("connected");
        await SecureStore.setItemAsync(KIND_KEY, target);
        return;
      }

      await provider.connect({ namespaces: WC_NAMESPACES });

      if (cancelledRef.current) return;

      const addr = addressFromSession(provider);
      if (!addr) throw new Error("The wallet did not return an account.");

      setAddress(addr);
      setKind(target);
      setStatus("connected");
      setDeepLinkFailed(false);
      await SecureStore.setItemAsync(KIND_KEY, target);
    },
    [],
  );

  const connect = useCallback(
    async (target: WalletKind) => {
      setError(null);
      setStatus("connecting");
      cancelledRef.current = false;
      try {
        if (target === "passkey") {
          await connectPasskey();
        } else {
          await connectWalletConnect(target);
        }
        setSheetVisible(false);
        setQrUri(null);
      } catch (e: any) {
        const message = e?.shortMessage ?? e?.message ?? "Could not connect.";
        if (!/cancel/i.test(message)) setError(message);
      } finally {
        setStatus((s) => (s === "connected" ? s : "idle"));
      }
    },
    [connectPasskey, connectWalletConnect],
  );

  const signOut = useCallback(async () => {
    if (kindRef.current !== "passkey" && providerRef.current?.session) {
      await providerRef.current.disconnect().catch(() => {});
    }
    await SecureStore.deleteItemAsync(KIND_KEY);
    accountRef.current = null;
    setAddress(null);
    setKind(null);
    setStatus("idle");
    setError(null);
    setQrUri(null);
  }, []);

  const client = useCallback(() => {
    if (!address) return null;
    if (kind === "passkey") {
      return accountRef.current ? (localWalletClient(accountRef.current) as any) : null;
    }
    return providerRef.current ? walletClientFor(providerRef.current) : null;
  }, [address, kind]);

  const value = useMemo<WalletContextValue>(
    () => ({
      isConnected: Boolean(address),
      address,
      kind,
      status,
      error,
      sheetVisible,
      qrUri,
      deepLinkFailed,
      open: () => {
        setError(null);
        setSheetVisible(true);
      },
      close: () => {
        cancelledRef.current = true;
        setSheetVisible(false);
        setQrUri(null);
      },
      connect,
      signOut,
      clearError: () => setError(null),
      showQr: () => setQrUri(qrUri ?? ""),
      client,
    }),
    [address, kind, status, error, sheetVisible, qrUri, deepLinkFailed, connect, signOut, client],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

/// Biometric gate for approvals: Face ID / fingerprint (passcode fallback).
/// Returns true when the device has no biometric hardware (nothing to gate),
/// otherwise requires a successful authenticateAsync. Never throws.
export async function requireBiometric(promptMessage: string): Promise<boolean> {
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    if (!hasHardware) return true;
    const auth = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: "Cancel",
      fallbackLabel: "Use passcode",
      disableDeviceFallback: false,
    });
    return auth.success;
  } catch {
    return false;
  }
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside <WalletProvider>");
  return ctx;
}
