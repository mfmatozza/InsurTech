import { Resolver } from "node:dns/promises";
import * as http from "node:http";
import * as https from "node:https";
import { BlockList } from "node:net";
import { normalizeVatNumber, normalizeWebsite, type WebsiteVat } from "../../quote-company";

const maxPageBytes = 768 * 1024;
const privateAddresses = new BlockList();
for (const [prefix, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) {
  privateAddresses.addSubnet(prefix, bits);
}
for (const [prefix, bits] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) {
  privateAddresses.addSubnet(prefix, bits, "ipv6");
}
const ipv6Global = new BlockList();
ipv6Global.addSubnet("2000::", 3, "ipv6");

async function publicAddress(hostname: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const resolver = new Resolver({ timeout: 900, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const [ipv4, ipv6] = await Promise.allSettled([resolver.resolve4(hostname), resolver.resolve6(hostname)]);
    signal.throwIfAborted();
    return (ipv4.status === "fulfilled" && ipv4.value.find((ip) => !privateAddresses.check(ip))) ||
      (ipv6.status === "fulfilled" && ipv6.value.find((ip) =>
        ipv6Global.check(ip, "ipv6") && !privateAddresses.check(ip, "ipv6"))) || null;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

function retrievePage(url: URL, address: string, signal: AbortSignal) {
  type Page = { html: string } | { location: string } | null;
  return new Promise<Page>((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    // Connect to the checked DNS answer while preserving the original host and TLS identity.
    const request = transport.get({
      hostname: address,
      servername: url.hostname.replace(/\.$/, ""),
      path: url.pathname + url.search,
      agent: false,
      headers: { Host: url.host, Accept: "text/html", "Accept-Encoding": "identity" },
      signal,
    }, (response) => {
      response.on("error", reject);
      if ([301, 302, 303, 307, 308].includes(response.statusCode ?? 0) && response.headers.location) {
        resolve({ location: response.headers.location });
        response.destroy();
        return;
      }
      if (response.statusCode !== 200 || !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers["content-type"] ?? "")) {
        resolve(null);
        response.destroy();
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maxPageBytes) {
          resolve(null);
          response.destroy();
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => resolve({ html: Buffer.concat(chunks).toString("utf8") }));
    });
    request.on("error", reject);
  });
}

function siteHost(url: URL) {
  return url.hostname.replace(/^www\./, "").replace(/\.$/, "");
}

async function readPage(start: URL, site: URL, signal: AbortSignal) {
  let url = start;
  for (let redirects = 0; redirects <= 3; redirects++) {
    if (!normalizeWebsite(url.href) || siteHost(url) !== siteHost(site) ||
        (site.protocol === "https:" && url.protocol !== "https:")) return null;
    const address = await publicAddress(url.hostname, signal);
    if (!address) return null;
    const result = await retrievePage(url, address, signal);
    if (!result) return null;
    if ("html" in result) return { url, html: result.html };
    url = new URL(result.location, url);
  }
  return null;
}

function cleanText(value: string) {
  return value
    .replace(/&(?:nbsp|ensp|emsp|thinsp|amp);|&#(?:0*(?:32|160)|x0*(?:20|a0));/gi, " ")
    .replace(/&#(x[\da-f]{1,6}|\d{1,7});/gi, (_, entity: string) => {
      const codePoint = entity.toLowerCase().startsWith("x")
        ? Number.parseInt(entity.slice(1), 16) : Number(entity);
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : " ";
    });
}

function validWebsiteVat(value: string) {
  const vat = normalizeVatNumber(value);
  if (!vat || /^0+$/.test(vat)) return null;
  let total = 0;
  for (let index = 0; index < 10; index++) {
    const digit = Number(vat[index]);
    const doubled = digit * 2;
    total += index % 2 === 0 ? digit : doubled > 9 ? doubled - 9 : doubled;
  }
  return (10 - total % 10) % 10 === Number(vat[10]) ? vat : null;
}

function vatNumbers(html: string) {
  const markup = html.replace(/<!--[\s\S]*?-->/g, " ");
  const visibleText = cleanText(markup
    .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " "));
  const labels = /\b(?:part(?:ita)?\.?\s*iva|p\.?\s*i\.?(?:va)?|vat\s*(?:id|number|no\.?))[\s:.,–—-]*(?:(?:e|\/|&)\s*(?:codice\s+fiscale|c\.?\s*f\.?)[\s:.,–—-]*)?((?:IT\s*)?\d(?:[ \t]*\d){10})(?![ \t]*\d)/gi;
  const values = Array.from(visibleText.matchAll(labels), (match) => match[1]);
  for (const [, json] of markup.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    for (const [, vat] of json.matchAll(/"vatID"\s*:\s*"((?:IT\s*)?[\d ]+)"/gi)) values.push(vat);
  }
  return new Set(values.map(validWebsiteVat).filter((vat) => vat !== null));
}

function companyLinks(html: string, base: URL) {
  const links = new Map<string, URL>();
  for (const [anchor] of html.matchAll(/<a\b[^<>]*>/gi)) {
    const href = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(anchor);
    if (!href) continue;
    try {
      const path = (href[1] ?? href[2] ?? href[3]).replace(/&amp;/gi, "&");
      const url = new URL(path, base);
      url.hash = "";
      if (normalizeWebsite(url.href) && siteHost(url) === siteHost(base) &&
          url.href !== base.href && /contatt|contact|privacy|legal|impressum/i.test(url.pathname)) {
        links.set(url.href, url);
        if (links.size === 2) break;
      }
    } catch {
      continue;
    }
  }
  return [...links.values()];
}

export async function findWebsiteVat(origin: string, requestSignal: AbortSignal): Promise<WebsiteVat | null> {
  const site = new URL(origin);
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(4000)]);
  try {
    let home = await readPage(site, site, signal).catch(() => null);
    if (!home && !signal.aborted) {
      // Some sites have a valid certificate on only one of the two hostnames.
      const alternate = new URL(site);
      alternate.protocol = "https:";
      alternate.hostname = site.hostname.startsWith("www.")
        ? site.hostname.slice(4) : `www.${site.hostname}`;
      home = await readPage(alternate, site, signal);
    }
    if (!home) return null;
    const homeMatches = vatNumbers(home.html);
    if (homeMatches.size) {
      const [vatNumber] = homeMatches;
      return homeMatches.size === 1 ? { vatNumber, sourceUrl: home.url.href } : null;
    }

    const pages = await Promise.allSettled(companyLinks(home.html, home.url).map((url) => readPage(url, site, signal)));
    const matches = new Map<string, string>();
    for (const page of pages) {
      if (page.status !== "fulfilled" || !page.value) continue;
      for (const vat of vatNumbers(page.value.html)) matches.set(vat, page.value.url.href);
    }
    const [match] = matches;
    return matches.size === 1 ? { vatNumber: match[0], sourceUrl: match[1] } : null;
  } catch {
    return null;
  }
}
