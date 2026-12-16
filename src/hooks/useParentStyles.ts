import { useState, useEffect, useLayoutEffect } from "react";
import type { RefObject } from "react";
import {
  compositeOver,
  formatRgb,
  isNonTransparent,
  parseCssColor,
} from "../utils/color";
import type { RgbaColor } from "../utils/color";

export interface ParentStyles {
  backgroundColor?: string;
  fontFamily?: string;
  color?: string;
}

const DEFAULT_BACKDROP: RgbaColor = { r: 25, g: 25, b: 25, a: 1 };

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Custom hook to detect nearest non-transparent parent background color and font-family
 * from the host/parent DOM tree synchronously on layout, providing reliable fallbacks.
 */
export function useParentStyles(
  containerRef: RefObject<HTMLElement | null>,
  enabled: boolean = true,
  fallbackBg: string = "#191919",
  fallbackFont: string = "inherit"
): ParentStyles {
  const [styles, setStyles] = useState<ParentStyles>({
    backgroundColor: fallbackBg,
    fontFamily: fallbackFont,
    color: "inherit",
  });

  useIsomorphicLayoutEffect(() => {
    if (!enabled || typeof window === "undefined" || !containerRef.current) {
      return;
    }

    const element = containerRef.current;

    const detectStyles = () => {
      let parent: HTMLElement | null = element.parentElement;
      let opaqueBg: string | undefined = undefined;
      let detectedFont: string | undefined = undefined;
      let detectedColor: string | undefined = undefined;
      const translucentLayers: RgbaColor[] = [];
      let visitedBody = false;

      const collectBackground = (bg?: string): boolean => {
        if (!isNonTransparent(bg)) return false;
        const parsed = parseCssColor(bg);
        if (parsed && parsed.a < 1) {
          translucentLayers.push(parsed);
          return false;
        }
        opaqueBg = bg;
        return true;
      };

      while (parent && parent !== document.documentElement) {
        if (parent === document.body) {
          visitedBody = true;
        }
        try {
          const computed = window.getComputedStyle(parent);

          if (!detectedFont && computed.fontFamily && computed.fontFamily !== "") {
            detectedFont = computed.fontFamily;
          }

          if (!detectedColor && computed.color && isNonTransparent(computed.color)) {
            detectedColor = computed.color;
          }

          if (collectBackground(computed.backgroundColor)) {
            break; // Stop at nearest opaque parent node
          }
        } catch {
          break;
        }

        parent = parent.parentElement;
      }

      // Fallback to body / html background if no opaque ancestor was found
      if (!opaqueBg && typeof document !== "undefined") {
        try {
          const foundOnBody =
            !visitedBody &&
            document.body &&
            collectBackground(window.getComputedStyle(document.body).backgroundColor);
          if (!foundOnBody && document.documentElement) {
            collectBackground(
              window.getComputedStyle(document.documentElement).backgroundColor,
            );
          }
        } catch {
          // Fallback default
        }
      }

      let detectedBg: string | undefined = opaqueBg;
      if (translucentLayers.length > 0) {
        let composited =
          (detectedBg ? parseCssColor(detectedBg) : null) ??
          parseCssColor(fallbackBg) ??
          DEFAULT_BACKDROP;
        for (let i = translucentLayers.length - 1; i >= 0; i--) {
          composited = compositeOver(translucentLayers[i], composited);
        }
        detectedBg = formatRgb(composited);
      }

      const nextBg = detectedBg || fallbackBg;
      const nextFont = detectedFont || fallbackFont;
      const nextColor = detectedColor || "inherit";

      setStyles((prev) => {
        if (
          prev.backgroundColor === nextBg &&
          prev.fontFamily === nextFont &&
          prev.color === nextColor
        ) {
          return prev;
        }
        return {
          backgroundColor: nextBg,
          fontFamily: nextFont,
          color: nextColor,
        };
      });
    };

    let animationFrameId: number | null = null;
    const scheduleDetectStyles = () => {
      if (animationFrameId !== null) return;
      animationFrameId = requestAnimationFrame(() => {
        animationFrameId = null;
        detectStyles();
      });
    };

    // Synchronous layout detection
    detectStyles();

    window.addEventListener("resize", scheduleDetectStyles);

    const isStylesheetNode = (node: Node | EventTarget | null) =>
      node instanceof HTMLStyleElement || node instanceof HTMLLinkElement;

    // Observe root element for dynamic class/style mutations (e.g. host theme toggles)
    const observer = new MutationObserver((mutations) => {
      const relevant = mutations.some(
        (m) =>
          m.type === "childList" ||
          m.attributeName === "class" ||
          m.attributeName === "style" ||
          // href/media/disabled/rel only matter on stylesheet nodes, not on every <a href>
          isStylesheetNode(m.target)
      );
      if (relevant) scheduleDetectStyles();
    });

    if (element.parentElement) {
      observer.observe(element.parentElement, {
        attributes: true,
        attributeFilter: ["class", "style"],
      });
    }
    // childList catches hosts that switch themes by injecting or swapping <style>/<link> nodes instead of toggling classes
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "href", "media", "disabled", "rel"],
      childList: true,
      subtree: true,
    });

    // A new or re-pointed <link> only applies its styles once it has loaded; load does not bubble, so listen in the capture phase
    const onStylesheetLoad = (event: Event) => {
      if (event.target instanceof HTMLLinkElement && event.target.relList.contains("stylesheet")) scheduleDetectStyles();
    };
    document.addEventListener("load", onStylesheetLoad, true);

    return () => {
      window.removeEventListener("resize", scheduleDetectStyles);
      document.removeEventListener("load", onStylesheetLoad, true);
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
      }
      observer.disconnect();
    };
  }, [containerRef, enabled, fallbackBg, fallbackFont]);

  return styles;
}
