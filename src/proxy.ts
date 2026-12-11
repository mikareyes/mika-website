import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";

/**
 * Server-side request log for AI guides.
 *
 * Most AI agents never run JavaScript, so posthog-js never sees them. When
 * someone pastes a guide URL into Claude or ChatGPT, the assistant fetches it
 * as `Claude-User` / `ChatGPT-User`, and that fetch was invisible. This sends
 * one `guide_request` event per guide request with the raw user agent, so
 * PostHog's bot classification (`$virt_traffic_type`, `$virt_bot_name`) can
 * split humans, on-behalf-of-user AI fetches and crawlers on the same footing.
 *
 * Humans are logged too, so the comparison is like-for-like. Only full
 * document requests reach this proxy: in-site client navigation and prefetches
 * are excluded by the matcher below, so human counts here mean "arrived from
 * outside the site". `$pageview` remains the main human metric.
 *
 * Privacy: no IP, a random distinct id per request, and no person profile.
 */

const GUIDE_PATH = /^\/ai\/([^/]+?)(\.md)?$/;

export function proxy(request: NextRequest, event: NextFetchEvent) {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  const match = GUIDE_PATH.exec(request.nextUrl.pathname);
  if (!token || !match || request.method !== "GET") {
    return NextResponse.next();
  }

  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";
  const headers = request.headers;

  event.waitUntil(
    fetch(`${host.replace(/\/$/, "")}/i/v0/e/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: token,
        event: "guide_request",
        distinct_id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        properties: {
          $process_person_profile: false,
          $raw_user_agent: headers.get("user-agent") ?? "",
          $current_url: request.nextUrl.href,
          $pathname: request.nextUrl.pathname,
          $referrer: headers.get("referer") ?? "$direct",
          guide_slug: match[1],
          format: match[2] ? "md" : "html",
          accept: headers.get("accept") ?? "",
        },
      }),
    }).catch(() => {
      // Analytics must never break or slow a guide request.
    }),
  );

  return NextResponse.next();
}

export const config = {
  matcher: [
    {
      // One path segment only: `/ai/<slug>` and `/ai/<slug>.md`, not the
      // `/ai` index or `/ai/<slug>/opengraph-image`.
      source: "/ai/:slug",
      missing: [
        { type: "header", key: "rsc" },
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
        { type: "header", key: "sec-purpose", value: ".*prefetch.*" },
      ],
    },
  ],
};
