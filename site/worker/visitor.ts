/**
 * Who the visitor is, for rate limits and counting: the IP address and country Cloudflare reports for the request.
 * Neither is ever stored. The IP address is used for rate limits and, scrambled, for counting visitors (count.ts).
 */

/** The visitor's IP address. */
export const visitorIp = (req: Request) => req.headers.get("cf-connecting-ip") ?? "unknown";
/** The visitor's country code. */
export const visitorCountry = (req: Request) => (req as Request & { cf?: { country?: string } }).cf?.country ?? "unknown";
