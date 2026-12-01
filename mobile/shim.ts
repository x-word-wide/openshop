/**
 * Polyfill for `InteractionManager`, which was removed from react-native core in
 * RN 0.88. The deprecated `@walletconnect/modal-react-native` → `react-native-modal`
 * chain still calls `InteractionManager.createInteractionHandle()` /
 * `clearInteractionHandle()`, which now throws at runtime in dev builds.
 *
 * This replaces the throwing getter with a no-op implementation (and a
 * `runAfterInteractions` shim for any other consumer), restoring the modal's
 * open/close lifecycle without reintroducing the removed scheduler.
 *
 * Imported FIRST in index.ts so it runs before any WalletConnect code loads.
 */
declare const require: (id: string) => any;

const reactNative = require('react-native') as Record<string, any>;

const interactionManager = {
  runAfterInteractions: (callback: () => void) => {
    if (typeof callback === 'function') setTimeout(callback, 0);
  },
  createInteractionHandle: () => 1,
  clearInteractionHandle: () => {},
};

Object.defineProperty(reactNative, 'InteractionManager', {
  configurable: true,
  enumerable: false,
  get: () => interactionManager,
});

export {};
