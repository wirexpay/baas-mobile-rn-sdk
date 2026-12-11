/**
 * Who the Trade and Crypto screens act as, from the Config screen. The owner key signs. With no key, a pasted bearer
 * reads as its owner. The chain is the Config screen's, else the bearer's. The same rules as the iOS, Android and
 * Flutter examples.
 */
import type {Hex, TradeSigner} from '@wirexapp/mobile-sdk';

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
export const READ_ONLY = 'read-only: the set-up, a trade and a send need ownerKey on the Config screen';

/**
 * What a pasted bearer says about its user. The example reads the token's payload for convenience only. The
 * server checks the token, and the example never shows or logs the token itself.
 */
export interface BearerClaims {
  owner: string | null;
  account: string | null;
  chainId: string | null;
  companyId: string | null;
  /** Unix seconds. */
  expiresAt: number | null;
}

/* eslint-disable no-bitwise -- base64url and UTF-8 decoding work on bits */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** RFC 4648 base64url, with or without padding, or null when the text is not base64url. */
export const base64UrlBytes = (text: string): number[] | null => {
  const clean = text.replace(/[=]+$/, '');
  if (clean.length % 4 === 1) return null;
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) return null;
    buffer = ((buffer << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return out;
};

/** UTF-8 bytes as text. A broken sequence becomes U+FFFD. */
const utf8 = (bytes: number[]): string => {
  let text = '';
  for (let i = 0; i < bytes.length; ) {
    const lead = bytes[i];
    const size = lead < 0x80 ? 1 : lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 0;
    if (size === 0 || i + size > bytes.length) {
      text += '�';
      i += 1;
      continue;
    }
    let code = size === 1 ? lead : lead & (0xff >> (size + 1));
    for (let k = 1; k < size; k += 1) code = (code << 6) | (bytes[i + k] & 0x3f);
    text += String.fromCodePoint(code);
    i += size;
  }
  return text;
};

/* eslint-enable no-bitwise */

/** The claims of a JWT's payload, or null when the text is not a JWT with a JSON payload. */
export const bearerClaims = (bearer: string): BearerClaims | null => {
  const parts = bearer.split('.');
  if (parts.length !== 3) return null;
  const bytes = base64UrlBytes(parts[1]);
  if (!bytes) return null;
  let json: unknown;
  try {
    json = JSON.parse(utf8(bytes));
  } catch {
    return null;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const fields = json as Record<string, unknown>;
  const text = (key: string): string | null => {
    const value = fields[key];
    if (typeof value === 'string' && value) return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return null;
  };
  const owner = text('user_address');
  const account = text('user_account_address');
  const chainId = text('chain_id');
  const exp = fields.exp;
  return {
    owner: owner && ADDRESS.test(owner) ? owner : null,
    account: account && ADDRESS.test(account) ? account : null,
    chainId: chainId && /^\d+$/.test(chainId) ? chainId : null,
    companyId: text('company_id'),
    expiresAt: typeof exp === 'number' && exp > 0 ? exp : null,
  };
};

/**
 * The signer of a session with a bearer and no key. It has the bearer owner's address, so the SDK's reads find
 * that user's accounts. It refuses to sign: the set-up, a trade and a send need the owner key.
 */
export const readOnlySigner = (address: string): TradeSigner => ({
  address,
  signPersonal(_hash: Hex): Promise<Hex> {
    return Promise.reject(new Error(READ_ONLY));
  },
});

export interface TradeIdentity {
  /** Null when the config has no usable key and no bearer. */
  signer: TradeSigner | null;
  readOnly: boolean;
  chainId: string;
  claims: BearerClaims | null;
  bearerPasted: boolean;
  /** Why there is no signer, or null. */
  problem: string | null;
}

/**
 * The identity of the Config screen's values. `keySigner` makes the test signer of a key, or throws when the text
 * is not a key.
 */
export const tradeIdentity = (
  values: {bearer: string; ownerKey: string; chainId: string},
  keySigner: (keyText: string) => TradeSigner,
): TradeIdentity => {
  const bearer = values.bearer.trim();
  const keyText = values.ownerKey.trim();
  const claims = bearer ? bearerClaims(bearer) : null;
  const chainId = values.chainId.trim() || claims?.chainId || '';
  const base = {chainId, claims, bearerPasted: bearer !== ''};
  if (keyText) {
    try {
      return {...base, signer: keySigner(keyText), readOnly: false, problem: null};
    } catch {
      return {...base, signer: null, readOnly: false, problem: 'The owner key is not a 32-byte hex private key'};
    }
  }
  if (bearer) return {...base, signer: readOnlySigner(claims?.owner ?? ZERO_ADDRESS), readOnly: true, problem: null};
  return {...base, signer: null, readOnly: false, problem: 'Set the owner key, or a bearer, on the Config screen'};
};

/** The status lines: who signs or reads, and the pasted bearer. An address shows; a key or a token never does. */
export const identitySummary = (identity: TradeIdentity, nowSeconds: number = Date.now() / 1000): string[] => {
  const lines: string[] = [];
  if (identity.signer) lines.push(`${identity.readOnly ? 'read-only as' : 'signs as'} ${identity.signer.address}`);
  if (!identity.bearerPasted) return [...lines, 'bearer from the login with ownerKey'];
  const claims = identity.claims;
  if (!claims) return [...lines, 'bearer pasted; it is not a JWT, so the example reads nothing from it'];
  let line = 'bearer pasted';
  if (claims.expiresAt !== null) {
    const minutes = Math.floor((claims.expiresAt - nowSeconds) / 60);
    line += minutes > 0 ? ` · expires in ${Math.floor(minutes / 60)} h ${minutes % 60} min` : ' · EXPIRED: paste a new one';
  }
  lines.push(line);
  if (claims.owner && identity.signer && claims.owner.toLowerCase() !== identity.signer.address.toLowerCase()) {
    lines.push(`the key is not this bearer's owner (${claims.owner}): a trade fails with signer_mismatch`);
  }
  if (claims.chainId && claims.chainId !== identity.chainId) {
    lines.push(`the bearer is for chain ${claims.chainId}, not ${identity.chainId}`);
  }
  return lines;
};

/** The BaaS API host of the Config screen, trimmed. The example names no host of its own. */
export const configuredApiHost = (typed: string): string => {
  const host = typed.trim();
  if (!host) throw new Error('Set the BaaS API URL on the Config screen');
  return host;
};

/** A holdings bar: the name and the value in cents, or null when the SDK gives none. */
export interface HoldingsBar {
  name: string;
  cents: bigint | null;
}

/** The bars of an account: each holding, largest first, then the cash. A holding without a value goes last. */
/**
 * What the chart says when it has no bar to draw, or null when it has one. A holding with no USD value from the
 * SDK draws no bar, so "no holdings" would be wrong while the account holds a stock.
 */
export const holdingsNote = (bars: HoldingsBar[]): string | null => {
  if (bars.some((bar) => bar.cents !== null && bar.cents > 0n)) return null;
  const held = bars.filter((bar) => bar.name !== 'cash').length;
  if (held === 0) return 'no holdings and no cash yet';
  return `no USD value for ${held === 1 ? 'the holding' : `the ${held} holdings`}: the SDK gives none for ${held === 1 ? 'it' : 'them'}`;
};

/**
 * A holding's `valueCents` as cents. The SDK gives the USD value to the cent as decimal text, "182.72", whatever the
 * name says; anything else is null.
 */
export const usdCents = (text: string | null): bigint | null => {
  const match = text === null ? null : /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  return match ? BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0')) : null;
};

export const holdingsBars = (
  holdings: ReadonlyArray<{symbol: string; valueCents: string | null}>,
  cash: {units: string; decimals: number} | null,
): HoldingsBar[] => {
  const held = holdings
    .map((h) => ({name: h.symbol, cents: usdCents(h.valueCents)}))
    .sort((a, b) => {
      const x = a.cents ?? -1n;
      const y = b.cents ?? -1n;
      return x === y ? 0 : x > y ? -1 : 1;
    });
  let cashCents: bigint | null = null;
  if (cash && /^\d+$/.test(cash.units) && cash.decimals >= 0) {
    const units = BigInt(cash.units);
    cashCents = cash.decimals >= 2 ? units / 10n ** BigInt(cash.decimals - 2) : units * 10n ** BigInt(2 - cash.decimals);
  }
  return [...held, {name: 'cash', cents: cashCents}];
};

/** Cents as `12.34 USD`, or a dash. */
export const showUsd = (cents: bigint | null): string => {
  if (cents === null) return '— USD';
  const whole = cents / 100n;
  const rest = (cents % 100n).toString().padStart(2, '0');
  return `${whole}.${rest} USD`;
};
