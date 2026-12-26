import { useLayoutEffect } from "react";

import { applyTheme } from "../theme/themeContext";
import Faq from "./Faq";
import Features from "./Features";
import FinalCta from "./FinalCta";
import Footer from "./Footer";
import FoundingOffer from "./FoundingOffer";
import Hero from "./Hero";
import HowItWorks from "./HowItWorks";
import Pricing from "./Pricing";
import Problem from "./Problem";
import Security from "./Security";
import TrustStrip from "./TrustStrip";

/** LabFlow's public page, on the platform's own address. It is always light. */
export function MarketingPage(): JSX.Element {
  useLayoutEffect(() => {
    const before = document.documentElement.getAttribute("data-theme");
    applyTheme("light");
    return () => {
      if (before === "dark") applyTheme("dark");
    };
  }, []);

  return (
    <>
      <Hero />
      <TrustStrip />
      <Problem />
      <HowItWorks />
      <Features />
      <Security />
      <FoundingOffer />
      <Pricing />
      <Faq />
      <FinalCta />
      <Footer />
    </>
  );
}
