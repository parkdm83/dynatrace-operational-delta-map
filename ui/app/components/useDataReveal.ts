import { useEffect, useRef } from "react";

export function useDataReveal(change: unknown) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!element?.animate || preference.matches) return;

    const animation = element.animate([
      { opacity: 0.55, transform: "translateY(7px)" },
      { opacity: 1, transform: "translateY(0)" },
    ], { duration: 310, easing: "cubic-bezier(.2,.75,.25,1)" });
    const stop = () => animation.cancel();
    preference.addEventListener("change", stop);
    return () => {
      stop();
      preference.removeEventListener("change", stop);
    };
  }, [change]);

  return ref;
}
