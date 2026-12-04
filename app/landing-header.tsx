"use client";

import { useEffect, useState } from "react";

export function LandingHeader() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const sync = () => setScrolled(window.scrollY > 0);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    return () => window.removeEventListener("scroll", sync);
  }, []);

  return (
    <header className="site-header landing-header" data-scrolled={scrolled}>
      <div className="shell header-inner">
        <a className="wordmark" href="/">InsurTech</a>
        <nav className="header-nav" aria-label="Navigazione principale">
          <a href="#coperture">Coperture</a>
          <a href="#il-broker">Il broker</a>
          <a href="#polizze">Polizze in corso</a>
          <a href="#domande">Domande frequenti</a>
        </nav>
        <a className="header-login" href="/accesso">Accedi</a>
      </div>
    </header>
  );
}
