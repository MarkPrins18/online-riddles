import { NextRequest } from "next/server";
import { publicPage } from "@/lib/analytics/publicPages";

export async function POST(request: NextRequest) {
  const id = process.env.GA4_MEASUREMENT_ID;
  const secret = process.env.GA4_API_SECRET;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!id || !/^G-[A-Z0-9]+$/.test(id) || !secret || !siteUrl) {
    return new Response(null, { status: 204 });
  }
  const site = new URL(siteUrl);
  if (request.headers.get("origin") !== site.origin ||
      request.headers.get("sec-fetch-site") !== "same-origin" ||
      !request.headers.get("content-type")?.startsWith("application/json") ||
      request.cookies.get("ors-analytics-consent")?.value !== "yes") {
    return new Response(null, { status: 403 });
  }

  const raw = await request.text();
  if (raw.length > 512) return new Response(null, { status: 413 });
  let input;
  try { input = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
  const page = publicPage(input?.pathname);
  if (!page || typeof input.clientId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.clientId) ||
      !Number.isSafeInteger(input.sessionId) || input.sessionId < 1) {
    return new Response(null, { status: 400 });
  }

  const endpoint = new URL("https://region1.google-analytics.com/mp/collect");
  endpoint.searchParams.set("measurement_id", id);
  endpoint.searchParams.set("api_secret", secret);
  try {
    const reply = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(2500),
      body: JSON.stringify({
        client_id: input.clientId,
        consent: { ad_user_data: "DENIED", ad_personalization: "DENIED" },
        events: [{
          name: "page_view",
          params: {
            page_location: new URL(page.path, site.origin).href,
            page_title: page.title,
            session_id: input.sessionId,
            engagement_time_msec: 1,
          },
        }],
      }),
    });
    return new Response(null, { status: reply.ok ? 204 : 502 });
  } catch {
    return new Response(null, { status: 502 });
  }
}
