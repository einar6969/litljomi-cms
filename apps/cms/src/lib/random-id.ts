/** A random name for something of a page's own, 96 bits: no secret. (`crypto.randomUUID` is missing where a page is not served over https, a phone on the local network, say.) */
export const randomId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join('');
