/**
 * MobileCtaBar — Fixed bottom CTA bar for marketing landing page (<=768px).
 *
 * Appears when scrollY > 520 and hides when #demo enters the viewport.
 * Reuses the phone number already used in marketing/NotFound.tsx.
 */
import { useEffect, useState } from "react";
import styles from "./MobileCtaBar.module.css";

const PHONE_NUMBER = "923206744652";
const TEL_HREF = `tel:+${PHONE_NUMBER}`;
const WHATSAPP_HREF = `https://wa.me/${PHONE_NUMBER}`;
const SCROLL_THRESHOLD = 520;

export default function MobileCtaBar(): JSX.Element {
  const [pastThreshold, setPastThreshold] = useState(false);
  const [demoInView, setDemoInView] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onScroll = () => {
      setPastThreshold(window.scrollY > SCROLL_THRESHOLD);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    let observer: IntersectionObserver | null = null;
    const demoEl = document.getElementById("demo");
    if (demoEl && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          setDemoInView(Boolean(entry?.isIntersecting));
        },
        { threshold: 0.05 },
      );
      observer.observe(demoEl);
    }

    return () => {
      window.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, []);

  const visible = pastThreshold && !demoInView;

  return (
    <>
      <div className={styles.spacer} aria-hidden="true" />
      <nav
        aria-label="Mobile quick actions"
        aria-hidden={!visible}
        className={[styles.bar, visible ? styles.barVisible : ""]
          .filter(Boolean)
          .join(" ")}
      >
        <a
          href={TEL_HREF}
          tabIndex={visible ? undefined : -1}
          className={[styles.actionBtn, styles.callBtn].join(" ")}
        >
          Call
        </a>
        <a
          href={WHATSAPP_HREF}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={visible ? undefined : -1}
          className={[styles.actionBtn, styles.whatsappBtn].join(" ")}
        >
          WhatsApp
        </a>
        <a
          href="#demo"
          tabIndex={visible ? undefined : -1}
          className={[styles.actionBtn, styles.demoBtn].join(" ")}
        >
          Book a Demo
        </a>
      </nav>
    </>
  );
}
