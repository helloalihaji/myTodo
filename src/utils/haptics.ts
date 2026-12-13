type HapticStyle = 'selection' | 'light' | 'medium';

type WebkitHapticBridge = {
  messageHandlers?: {
    haptic?: { postMessage: (style: HapticStyle) => void };
  };
};

export function triggerHaptic(style: HapticStyle = 'selection') {
  try {
    const webkit = (window as unknown as { webkit?: WebkitHapticBridge }).webkit;
    webkit?.messageHandlers?.haptic?.postMessage(style);
  } catch {
    // Ignore outside macOS WKWebView
  }
}
