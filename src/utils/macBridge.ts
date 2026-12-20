import { HapticStyle } from '../vite-env';

export function postNativeTheme(isDark: boolean): void {
  try {
    window.webkit?.messageHandlers?.theme?.postMessage(isDark);
  } catch {
    // Ignore outside macOS WKWebView
  }
}

export function postNativeZoom(scale: number): boolean {
  try {
    const handler = window.webkit?.messageHandlers?.zoom;
    if (handler) {
      handler.postMessage(scale);
      return true;
    }
  } catch {
    // Ignore outside macOS WKWebView
  }
  return false;
}

export function postNativeWindowDrag(): void {
  try {
    window.webkit?.messageHandlers?.windowDrag?.postMessage(true);
  } catch {
    // Ignore outside macOS WKWebView
  }
}

export function postNativeHaptic(style: HapticStyle): void {
  try {
    window.webkit?.messageHandlers?.haptic?.postMessage(style);
  } catch {
    // Ignore outside macOS WKWebView
  }
}
