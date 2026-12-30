// Which addresses the link check may ask (architecture §8.1): the rules, with no I/O. An editor types the
// address and the server asks it, so everything that is not plainly on the public internet is refused.
import { BlockList, isIP } from 'node:net';

const listOf = (type: 'ipv4' | 'ipv6', blocks: readonly (readonly [string, number])[]): BlockList => {
  const list = new BlockList();
  for (const [net, prefix] of blocks) list.addSubnet(net, prefix, type);
  return list;
};

/** IPv4 that is not public unicast (IANA's special-purpose registry), and one public address that is a cloud's own. */
const NOT_PUBLIC_4 = listOf('ipv4', [
  ['0.0.0.0', 8], // this network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, the clouds' metadata service
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relays
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, and broadcast
  ['168.63.129.16', 32], // Azure's platform service
]);

/** IPv6: only global unicast is let in, so everything that wraps or stands beside it (mapped, NAT64, local) is out. */
const GLOBAL_6 = listOf('ipv6', [['2000::', 3]]);
/** What in global unicast is no ordinary host. */
const NOT_PUBLIC_6 = listOf('ipv6', [
  ['2001::', 23], // protocol assignments: Teredo, benchmarking, ORCHID
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['3fff::', 20], // documentation
]);

/** Whether this is the text of an IP address that is public unicast. False for anything else, a name or a zone included. */
export function isPublicAddress(ip: string): boolean {
  if (ip.includes('%')) return false;
  const version = isIP(ip);
  if (version === 4) return !NOT_PUBLIC_4.check(ip, 'ipv4');
  return version === 6 && GLOBAL_6.check(ip, 'ipv6') && !NOT_PUBLIC_6.check(ip, 'ipv6');
}

export type LinkTarget = {
  /** The address to ask, without its fragment, which no server is sent. */
  url: URL;
  /** Its host as it is resolved: a name, or an IP address without brackets. */
  host: string;
};

/**
 * What an address asks for, or null when it is refused: http or https on its own default port, without a user name
 * or password, and not an IP address that isn't public. The URL parser gives every spelling of an IPv4 address (hex,
 * octal, one number, two parts) the same dotted form first, so none slips past the check. A name says nothing of
 * where it leads: what it resolves to is checked by the caller (ask.ts).
 */
export function linkTarget(address: string, base?: URL): LinkTarget | null {
  let url: URL;
  try {
    url = new URL(address, base);
  } catch {
    return null;
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.port !== '' || url.username !== '' || url.password !== '' || url.hostname === '') return null;
  url.hash = '';
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  if (isIP(host) !== 0 && !isPublicAddress(host)) return null;
  return { url, host };
}
