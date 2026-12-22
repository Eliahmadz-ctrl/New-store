import { useEffect, useRef, type RefObject } from "react";
import { gsap } from "gsap";

/** Keep content visible by default; motion is only an enhancement. */
export function useStorefrontMotion(
  enabled: boolean,
  heroRef: RefObject<HTMLElement | null>,
  gridRef: RefObject<HTMLElement | null>,
  products: readonly unknown[],
) {
  const revealedCards = useRef(new WeakSet<Element>());

  useEffect(() => {
    if (!enabled || !heroRef.current || typeof window.matchMedia !== "function") return;
    const hero = heroRef.current;
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(hero.querySelectorAll("[data-hero-reveal]"),
        { opacity: 0, y: 18 },
        { opacity: 1, y: 0, duration: 0.65, stagger: 0.1, ease: "power2.out", clearProps: "opacity,transform" },
      );
    });
    return () => media.revert();
  }, [enabled, heroRef]);

  useEffect(() => {
    if (!enabled || !gridRef.current || typeof window.matchMedia !== "function" || !window.IntersectionObserver) return;
    const grid = gridRef.current;
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", context => {
      const observer = new window.IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          const card = entry.target as HTMLElement;
          observer.unobserve(card);
          if (revealedCards.current.has(card)) return;
          revealedCards.current.add(card);
          // Never animate a card while a keyboard user is interacting with it.
          if (card.contains(document.activeElement)) return;
          context.add(() => {
            gsap.fromTo(card, { opacity: 0.6, y: 16 }, {
              opacity: 1, y: 0, duration: 0.5, ease: "power2.out", clearProps: "opacity,transform",
            });
          });
        });
      }, { threshold: 0.08 });
      grid.querySelectorAll("[data-product-card]").forEach(card => {
        if (!revealedCards.current.has(card)) observer.observe(card);
      });
      return () => observer.disconnect();
    });
    return () => media.revert();
  }, [enabled, gridRef, products]);
}
