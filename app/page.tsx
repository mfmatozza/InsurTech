import type { Metadata } from "next";
import { QuoteEntry } from "./quote-entry";
import { LandingHeader } from "./landing-header";

export const metadata: Metadata = {
  title: "InsurTech — Assicurazioni per le imprese",
  description:
    "Il broker assicurativo per le PMI italiane. Scopri cosa proteggere e quando rivedere le polizze della tua azienda.",
};

export default function HomePage() {
  return (
    <>
      <a className="skip-link" href="#contenuto">Vai al contenuto</a>

      <div className="opening" id="inizio" tabIndex={-1}>
        <LandingHeader />

        <main id="contenuto" tabIndex={-1}>
          <QuoteEntry companySearchEnabled={Boolean(process.env.OPENAPI_COMPANY_TOKEN?.trim())} />

          <section className="coverage-section" aria-labelledby="coperture">
            <div className="shell coverage-inner">
              <h2 id="coperture" tabIndex={-1}>Cosa vuoi<br /> proteggere?</h2>

              <div className="coverage-layout">
                <RiskMap />

                <ol className="coverage-index" role="list">
                  <li data-zone="1">
                    <h3><RiskNumber n={1} />Sedi e attrezzature</h3>
                    <p>Fabbricati, macchinari e scorte.</p>
                  </li>
                  <li data-zone="2">
                    <h3><RiskNumber n={2} />Danni a terzi</h3>
                    <p>Danni causati a persone o a beni altrui durante il lavoro.</p>
                  </li>
                  <li data-zone="3">
                    <h3><RiskNumber n={3} />Rischi informatici</h3>
                    <p>Attacchi, perdita di dati e interruzione dei sistemi.</p>
                  </li>
                </ol>
              </div>
            </div>
          </section>

          <section className="offer-section" aria-labelledby="il-broker">
            <div className="shell offer-inner">
              <h2 id="il-broker" tabIndex={-1}>Cosa confrontiamo oltre al prezzo?</h2>
              <div className="offer-comparison">
                <section className="offer-cost" aria-labelledby="alla-firma">
                  <h3 id="alla-firma">Quando firmi</h3>
                  <dl>
                    <div>
                      <dt>Premio</dt>
                      <dd>Quanto paghi per la copertura.</dd>
                    </div>
                  </dl>
                </section>
                <section className="offer-claim" aria-labelledby="al-sinistro">
                  <h3 id="al-sinistro">Se succede un danno</h3>
                  <dl>
                    <div>
                      <dt>Franchigia</dt>
                      <dd>Quanto resta a carico tuo.</dd>
                    </div>
                    <div>
                      <dt>Massimale</dt>
                      <dd>Fino a quanto può pagare la compagnia.</dd>
                    </div>
                    <div>
                      <dt>Esclusioni</dt>
                      <dd>Per quali danni la polizza non interviene.</dd>
                    </div>
                  </dl>
                </section>
              </div>
            </div>
          </section>

          <section className="renewal-section" aria-labelledby="polizze">
            <div className="shell renewal-inner">
              <div className="renewal-copy">
                <h2 id="polizze" tabIndex={-1}>Partiamo dalle polizze che hai già.</h2>
                <p>
                  Prima di chiedere nuove offerte, verifichiamo se le garanzie in corso
                  coprono ancora le sedi, i beni e le attività di oggi.
                </p>
                <a className="hero-action" href="#identificativo-azienda">
                  Richiedi una quotazione <span aria-hidden="true">→</span>
                </a>
              </div>
              <div className="renewal-kit">
                <h3>Prima del rinnovo, tieni a portata</h3>
                <ul role="list">
                  <li>La polizza in corso e le appendici</li>
                  <li>La data di scadenza</li>
                  <li>Cosa è cambiato nell’impresa dall’ultimo rinnovo</li>
                </ul>
              </div>
            </div>
          </section>

          <section className="faq-section" aria-labelledby="domande">
            <div className="shell faq-inner">
              <h2 id="domande" tabIndex={-1}>Domande frequenti.</h2>
              <div className="faq-list">
                <details className="disclosure">
                  <summary>Quali dati servono per iniziare?</summary>
                  <p>Parti dal sito web o dalla partita IVA. Poi ti chiediamo la ragione sociale e un recapito.</p>
                </details>
                <details className="disclosure">
                  <summary>Devo sapere già quale copertura mi serve?</summary>
                  <p>Puoi partire da ciò che vuoi proteggere o da una richiesta di un cliente. Il broker ti aiuta a individuare le garanzie da cercare.</p>
                </details>
                <details className="disclosure">
                  <summary>Chi decide il prezzo e le condizioni?</summary>
                  <p>Le compagnie valutano il rischio e formulano le offerte. Il broker le confronta con te.</p>
                </details>
              </div>
            </div>
          </section>
        </main>

        <footer className="site-footer">
          <div className="shell footer-inner">
            <div>
              <p className="wordmark">InsurTech</p>
              <p className="footer-description">Assicurazioni per le imprese.</p>
            </div>
            <nav aria-label="Esplora il sito">
              <a href="#coperture">Coperture</a>
              <a href="#il-broker">Il broker</a>
              <a href="#polizze">Polizze in corso</a>
              <a href="#domande">Domande frequenti</a>
            </nav>
            <a href="#inizio">Torna all’inizio</a>
          </div>
        </footer>
      </div>
    </>
  );
}

function RiskNumber({ n }: { n: number }) {
  return <span className="risk-number" aria-hidden="true">{n}</span>;
}

// Technical cutaway of a business site, read left to right in list order:
// production hall (1), loading bay (2), office with server room (3).
// The dashed network line links cloud, servers and machines: the risks are connected.
// Proportions match the list column beside it, so the box has no empty band.
function RiskMap() {
  const zones = [
    { n: 1, x: 34, y: 222, w: 238, h: 226, label: "Sedi e attrezzature" },
    { n: 2, x: 282, y: 352, w: 150, h: 96, label: "Danni a terzi" },
    { n: 3, x: 444, y: 160, w: 170, h: 192, label: "Rischi informatici" },
  ];
  return (
    <div className="coverage-plan" aria-hidden="true">
      <svg viewBox="0 40 640 430" focusable="false">
        <path className="map-net" d="M356 116V132M160 312V132H500V170" />
        <circle className="map-dot" cx="160" cy="132" r="3.5" />
        <circle className="map-dot" cx="356" cy="132" r="3.5" />
        <circle className="map-dot" cx="500" cy="132" r="3.5" />
        <g className="map-lines">
          {/* cloud */}
          <path d="M328 116h56a14 14 0 0 0 1-28 21 21 0 0 0-40-6 14 14 0 0 0-17 34z" />
          {/* ground */}
          <path d="M16 440H624" />

          {/* 1 · production hall */}
          <path d="M24 440V172l82 28v-28l82 28v-28l82 28v240" />
          <path d="M42 440V240M98 440V240M154 440V240M38 400h120M38 360h120M38 320h120M38 280h120M38 240h120" />
          <path d="M50 400v-28h38v28M106 400v-22h38v22M50 360v-20h38v20M106 360v-30h38v30M50 320v-26h38v26M106 320v-18h38v18M50 280v-22h38v22M106 280v-28h38v28M50 440v-30h38v30M106 440v-24h38v24" />
          <path d="M172 440v-76h88v76M180 364v-52h72v52M190 352v-30h30v30zM228 322h16v14h-16zM228 344h6M238 344h6M180 420h72" />

          {/* 2 · loading bay with carrier truck */}
          <path d="M270 344h174" />
          <path d="M292 430v-60h84v60zM376 430v-36h24l14 18v18z" />
          <path d="M384 400h12l8 12h-20zM300 384h68M300 398h68" />
          <circle cx="310" cy="434" r="8" />
          <circle cx="358" cy="434" r="8" />
          <circle cx="400" cy="434" r="8" />

          {/* 3 · office: servers, workstations, entrance */}
          <path d="M438 440V150h178v290M438 260h178M438 350h178M596 150v-20M590 136l6-5 6 5" />
          <path d="M454 252v-84h30v84zM492 252v-84h30v84zM454 188h30M454 208h30M454 228h30M492 188h30M492 208h30M492 228h30" />
          <path d="M536 228v-56h66v56zM544 216l12-14 12 8 14-18 12 10" />
          <path d="M452 330h150M462 330v20M592 330v20M466 320v-26h38v26zM542 320v-26h38v26zM485 320v10M561 320v10" />
          <path d="M548 440v-72h52v72M574 368v72M564 404v8M584 404v8" />
        </g>
        <g className="map-leds">
          <circle cx="476" cy="178" r="2.5" />
          <circle cx="476" cy="198" r="2.5" />
          <circle cx="514" cy="178" r="2.5" />
          <circle cx="514" cy="218" r="2.5" />
        </g>
        {zones.map(({ n, x, y, w, h, label }) => (
          <g key={n} className={`map-zone zone-${n}`}>
            <rect className="map-frame" x={x} y={y} width={w} height={h} rx="10" />
            <circle className="map-badge" cx={x} cy={y} r="13" />
            <text className="map-badge-text" x={x} y={y + 1}>{n}</text>
            <text className="map-label" x={x + 19} y={y + 1}>{label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
