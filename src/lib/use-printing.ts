import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

/** True while the page is being printed, when what only works on screen is left off the paper. */
export function usePrinting() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    // Printing starts as soon as this returns, so the page has to be ready by then.
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  return printing;
}
