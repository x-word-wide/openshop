/**
 * OpenShop mobile entry point.
 *
 * The shim must load FIRST: it polyfills `InteractionManager` (removed from
 * react-native core in RN 0.88) which the WalletConnect modal chain still
 * calls. Then hand off to Expo Router, which owns all navigation.
 *
 * `expo-router/entry` is required (not imported) so the LogBox filter below
 * runs before react-navigation evaluates its ImageBackground import and
 * prints a deprecation badge over the tab bar in development.
 */
import "./shim";
import { LogBox } from "react-native";

LogBox.ignoreLogs(["ImageBackground is deprecated"]);

// eslint-disable-next-line @typescript-eslint/no-require-imports
require("expo-router/entry");
