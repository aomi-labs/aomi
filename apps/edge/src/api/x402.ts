/**
 * `/.well-known/x402` on the api host: the one paid resource of the One Aomi
 * pipeline. Running a program is free and returns Build previews; the bytes
 * of a Build are bought once per (Build id, digest) from
 * `POST /v1/builds/{id}/retrieve`, priced at the Build's outcome fee. The
 * 402 from that route carries the full x402 v2 challenge (networks, payTo,
 * amount); this document only tells a venue where to look.
 */

/** The discovery document for the api host at `origin` (`https://api.aomi.dev`). */
export function wellKnownX402(origin: string) {
  return {
    x402Version: 2,
    paths: {
      "/v1/builds/{id}/retrieve": {
        methods: ["POST"],
        resource: `${origin}/v1/builds/{id}/retrieve`,
        payment: {
          paymentProtocol: "x402 v2",
          asset: "USDC",
          pricing: "outcome",
          price:
            "The Build's outcome fee: metered gas (EVM) or compute units (Solana) at the published rate, shown as `price` on every Build preview. Charged once per Build id and digest; paying again returns the same result for free.",
          exampleRequest: { digest: "<the Build preview's 64-hex digest>" },
          paymentInstructions:
            "POST /v1/run (free) to get Build previews and a cap. POST {digest} to /v1/builds/{id}/retrieve with Authorization: Bearer <cap>; answer the 402 PAYMENT-REQUIRED challenge by retrying with PAYMENT-SIGNATURE. The 200 carries the unsigned transactions and a receipt, with PAYMENT-RESPONSE.",
        },
        quoteBound: true,
      },
    },
    docs: "https://aomi.dev/skill.md",
  };
}

/** The document as a response; HEAD gets the headers alone. */
export function x402Document(request: Request): Response {
  const response = Response.json(wellKnownX402(new URL(request.url).origin), {
    headers: { "cache-control": "public, max-age=300" },
  });
  return request.method === "HEAD" ? new Response(null, { headers: response.headers }) : response;
}
