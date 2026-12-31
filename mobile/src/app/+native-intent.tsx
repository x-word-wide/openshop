import { payloadFromLink } from "../agreement-link";

/// Deep links: `openshop://sign#<payload>`, `https://buychat.ng/deal/new#<payload>`
/// and `?sign=` / `?payload=` links all open the approval card with the payload
/// pre-verified, instead of falling through to an unmatched route.
export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}) {
  const encoded = payloadFromLink(path);
  if (encoded) return `/account/agent?payload=${encodeURIComponent(encoded)}`;
  if (/(?:^|\/)(?:sign|deal\/new)(?:[?#/]|$)/i.test(path)) {
    return "/account/agent?missing=1";
  }
  return path;
}
