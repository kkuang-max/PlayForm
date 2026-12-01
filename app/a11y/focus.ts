import { useEffect, type DependencyList, type RefObject } from "react";

// Focus helpers for screen readers. Moving focus to a heading draws nothing (globals.css), so mouse, touch and hand
// users don't notice; VoiceOver users hear where they are.

let quiet = false;
/** True while our own code is moving focus (so the kiosk doesn't count it as a keyboard / screen reader user). */
export const isQuietFocus = () => quiet;

export function focusQuietly(el: HTMLElement | null | undefined) {
  if (!el) return;
  if (!el.matches("a[href], button, input, select, textarea, [tabindex]")) el.tabIndex = -1;
  quiet = true;
  try {
    el.focus({ preventScroll: true });
  } finally {
    quiet = false;
  }
}

/** Focus fell to <body> (the focused element was taken off the page). */
export const focusIsLost = () => {
  const a = document.activeElement;
  return !a || a === document.body || !a.isConnected;
};

/** After a view change, move focus to `ref` only if the change dropped it. */
export function useFocusWhenLost(ref: RefObject<HTMLElement | null>, deps: DependencyList, enabled = true) {
  useEffect(() => {
    if (enabled && focusIsLost()) focusQuietly(ref.current);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
