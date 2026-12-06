/**
 * Marketing 404 page — calm branded not-found screen for LabFlow.
 *
 * Reuses marketing Navbar & Footer and existing CTA links (/hero-preview#demo
 * and the existing support WhatsApp number). Zero illustrations, zero gradients,
 * 300ms fade-in only (disabled under prefers-reduced-motion).
 */
import Navbar from "./Navbar";
import Footer from "./Footer";
import styles from "./NotFound.module.css";

const WHATSAPP_URL = "https://wa.me/923206744652";
const BOOK_DEMO_HREF = "/hero-preview#demo";

export default function NotFound(): JSX.Element {
  return (
    <div className={styles.page}>
      <Navbar />

      <main className={styles.main}>
        <section className={styles.card} aria-labelledby="marketing-404-code">
          <h1 id="marketing-404-code" className={styles.code} dir="ltr">
            404
          </h1>
          <p className={styles.message}>
            We couldn&apos;t find that page on LabFlow.
          </p>
          <div className={styles.actions}>
            <a href={BOOK_DEMO_HREF} className={styles.primaryBtn}>
              Book a Demo
            </a>
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.secondaryBtn}
            >
              WhatsApp us
            </a>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
