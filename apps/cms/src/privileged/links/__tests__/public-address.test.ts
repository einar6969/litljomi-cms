// Which addresses the link check may ask (links/public-address.ts; architecture §8.1). Exhaustive on purpose: this
// is what stands between a link an editor typed and whatever the server could reach that the public can't.
import { describe, expect, it } from 'vitest';
import { isPublicAddress, linkTarget } from '../public-address';

describe('isPublicAddress, IPv4', () => {
  // The first and the last of every block that is not public unicast, and the addresses just outside it.
  it.each([
    ['this network', '0.0.0.0', '0.255.255.255'],
    ['private 10/8', '10.0.0.0', '10.255.255.255'],
    ['carrier NAT', '100.64.0.0', '100.127.255.255'],
    ['loopback', '127.0.0.0', '127.255.255.255'],
    ['link-local, the metadata service among them', '169.254.0.0', '169.254.255.255'],
    ['private 172.16/12', '172.16.0.0', '172.31.255.255'],
    ['protocol assignments', '192.0.0.0', '192.0.0.255'],
    ['documentation 1', '192.0.2.0', '192.0.2.255'],
    ['6to4 relays', '192.88.99.0', '192.88.99.255'],
    ['private 192.168/16', '192.168.0.0', '192.168.255.255'],
    ['benchmarking', '198.18.0.0', '198.19.255.255'],
    ['documentation 2', '198.51.100.0', '198.51.100.255'],
    ['documentation 3', '203.0.113.0', '203.0.113.255'],
    ['multicast', '224.0.0.0', '239.255.255.255'],
    ['reserved and broadcast', '240.0.0.0', '255.255.255.255'],
  ])('refuses %s, from end to end', (_name, first, last) => {
    expect(isPublicAddress(first)).toBe(false);
    expect(isPublicAddress(last)).toBe(false);
  });

  it.each(['169.254.169.254', '169.254.170.2', '100.100.100.200', '192.0.0.192', '168.63.129.16'])('refuses the metadata address %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each([
    '1.0.0.0', '1.1.1.1', '8.8.8.8', '9.255.255.255', '11.0.0.0', '93.184.215.14', '100.63.255.255', '100.128.0.0', '126.255.255.255', '128.0.0.0',
    '169.253.255.255', '169.255.0.0', '172.15.255.255', '172.32.0.0', '191.255.255.255', '192.0.1.0', '192.0.3.0', '192.88.98.255', '192.88.100.0',
    '192.167.255.255', '192.169.0.0', '198.17.255.255', '198.20.0.0', '198.51.99.255', '198.51.101.0', '203.0.112.255', '203.0.114.0', '223.255.255.255',
    '168.63.129.15', '168.63.129.17',
  ])('takes the public %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });
});

describe('isPublicAddress, IPv6', () => {
  it.each([
    ['unspecified', '::'],
    ['loopback', '::1'],
    ['loopback, written out', '0:0:0:0:0:0:0:1'],
    ['IPv4-mapped loopback', '::ffff:127.0.0.1'],
    ['IPv4-mapped, in hex', '::ffff:7f00:1'],
    ['IPv4-mapped metadata', '::ffff:169.254.169.254'],
    ['IPv4-mapped, though the IPv4 is public', '::ffff:8.8.8.8'],
    ['IPv4-compatible', '::127.0.0.1'],
    ['IPv4-compatible, though public', '::8.8.8.8'],
    ['IPv4-translated', '::ffff:0:127.0.0.1'],
    ['NAT64 of a private address', '64:ff9b::10.0.0.1'],
    ['NAT64 of a public one', '64:ff9b::8.8.8.8'],
    ['local NAT64', '64:ff9b:1::1'],
    ['discard', '100::1'],
    ['Teredo', '2001::1'],
    ['Teredo, last', '2001:0:ffff:ffff:ffff:ffff:ffff:ffff'],
    ['benchmarking', '2001:2::1'],
    ['ORCHID', '2001:10::1'],
    ['ORCHIDv2', '2001:20::1'],
    ['protocol assignments, last', '2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff'],
    ['documentation', '2001:db8::1'],
    ['documentation, last', '2001:db8:ffff:ffff:ffff:ffff:ffff:ffff'],
    ['6to4 of a private address', '2002:a00:1::1'],
    ['6to4 of a public one', '2002:808:808::1'],
    ['documentation 3fff::/20', '3fff::1'],
    ['documentation 3fff::/20, last', '3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff'],
    ['segment routing', '5f00::1'],
    ['unique local fc00', 'fc00::1'],
    ['unique local fd00', 'fd12:3456:789a::1'],
    ['a metadata address', 'fd00:ec2::254'],
    ['link-local', 'fe80::1'],
    ['link-local with a zone', 'fe80::1%lo0'],
    ['a public address with a zone', '2606:4700:4700::1111%en0'],
    ['the old site-local', 'fec0::1'],
    ['multicast', 'ff02::1'],
    ['unassigned 4000::/3', '4000::1'],
    ['just below global unicast', '1fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff'],
  ])('refuses %s', (_name, ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each(['2000::1', '2001:200::1', '2001:4860:4860::8888', '2001:db7:ffff::1', '2001:db9::1', '2003::1', '2606:4700:4700::1111', '2A00:1450:4001:801::200E', '3ffe:ffff::1'])('takes the public %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });

  it.each(['', 'example.is', '127.1', '0x7f000001', '2130706433', '0177.0.0.1', '8.8.8', '8.8.8.8 ', '[::1]', '8.8.8.8:80', '1.2.3.4.5', '256.1.1.1'])('refuses %j, which is no address', (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });
});

describe('linkTarget', () => {
  it.each([
    ['http://example.is/', 'http://example.is/', 'example.is'],
    ['https://example.is:443/a?b=c', 'https://example.is/a?b=c', 'example.is'],
    ['http://example.is:80/', 'http://example.is/', 'example.is'],
    ['HTTPS://Exämple.IS/ð#kafli', 'https://xn--exmple-cua.is/%C3%B0', 'xn--exmple-cua.is'],
    ['http://93.184.215.14/x', 'http://93.184.215.14/x', '93.184.215.14'],
    ['http://[2606:4700:4700::1111]/', 'http://[2606:4700:4700::1111]/', '2606:4700:4700::1111'],
  ])('reads %s, and drops the fragment', (address, href, host) => {
    const target = linkTarget(address);
    expect(target?.url.href).toBe(href);
    expect(target?.host).toBe(host);
  });

  it.each([
    'ftp://example.is/', 'file:///etc/passwd', 'gopher://example.is/', 'data:text/html,x', 'javascript:alert(1)', 'mailto:a@example.is', 'tel:5551234', '/um-okkur', '//example.is/', 'example.is', '',
    'http://example.is:8080/', 'https://example.is:80/', 'http://example.is:443/', 'http://example.is:22/', 'https://example.is:0/',
    'https://user@example.is/', 'https://user:pass@example.is/', 'https://:pass@example.is/',
  ])('refuses %j', (address) => {
    expect(linkTarget(address)).toBeNull();
  });

  // The URL parser gives every way of writing an IPv4 address one form, and that form is what is checked.
  it.each([
    'http://127.0.0.1/', 'http://127.1/', 'http://127.0.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://0x7f.0.0.1/', 'http://0177.0.0.1/', 'http://017700000001/',
    'http://127.0.0.1./', 'http://%31%32%37.0.0.1/', 'http://１２７.０.０.１/', 'http://127。0。0。1/', 'http://0/', 'http://0.0.0.0/',
    'http://169.254.169.254/latest/meta-data/', 'http://2852039166/', 'http://0xa9fea9fe/', 'http://0251.0376.0251.0376/', 'http://169.254.43518/',
    'http://10.1/', 'http://0xa.0.0.1/', 'http://192.168.1/', 'http://3232235777/',
    'http://[::1]/', 'http://[::]/', 'http://[::ffff:127.0.0.1]/', 'http://[0:0:0:0:0:ffff:7f00:0001]/', 'http://[64:ff9b::7f00:1]/', 'http://[fd00:ec2::254]/', 'http://[fe80::1]/',
  ])('refuses %s, an address that is not public however it is written', (address) => {
    expect(linkTarget(address)).toBeNull();
  });

  it.each(['http://256.256.256.256/', 'http://0x100000000/', 'http://1.2.3.4.5/', 'http://[fe80::1%25lo0]/', 'http:///', 'http://exa mple.is/'])('refuses %s, which is no host', (address) => {
    expect(linkTarget(address)).toBeNull();
  });
});
