"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

// Sends one page view per page shown, including navigations inside the app. The referrer and campaign
// only go with the first view: later views come from our own pages.
export function VisitTracker() {
  const path = usePathname();
  const first = useRef(true);

  useEffect(() => {
    if (path.startsWith("/admin")) return;
    const entry = first.current;
    first.current = false;
    fetch("/api/visite", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path,
        referrer: entry ? document.referrer : "",
        source: entry ? new URLSearchParams(window.location.search).get("utm_source") : null,
      }),
    }).catch(() => {});
  }, [path]);

  return null;
}
