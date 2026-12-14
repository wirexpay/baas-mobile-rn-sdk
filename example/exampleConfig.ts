/**
 * The example's runtime configuration — everything you type into the running build on
 * the Config screen, so one binary exercises every surface without a rebuild.
 *
 * TWO tiers, on purpose:
 *   - `settings`  — non-secret integration parameters (environment, chainId, clientId, the demo card
 *                   id, the wallet quote). Safe to show and to prefill.
 *   - `secrets`   — the bearer, the step-up action token, the wallet checkout token, the owner key. Held in memory
 *                   ONLY, never logged, matching the SDK's own no-persistence promise. They reset when
 *                   the process dies; you re-enter them.
 *
 * Nothing here calls a backend. Each screen and the credential provider read through the getters so a
 * freshly typed value takes effect on the next call without remounting. In a real integration the host
 * mints these credentials from its own auth and the user's wallet; this example lets you paste them.
 */
import {Platform} from 'react-native';

import {describeUrl, diag} from './diagLog';
import {bearerFromKey, clearKeyLogin} from './keyLogin';
import {configuredApiHost} from './tradeIdentity';

import type {WirexActionScope, WirexCredentialProvider, WirexThemeMode} from '@wirexapp/mobile-sdk';

export type ExampleEnvironment = 'production' | 'test';

/** Non-secret integration parameters. Everything here is safe to display and prefill. */
export interface ExampleSettings {
  /** The SDK environment NAME. `test` maps to `testMode: true`; the SDK holds the hosts itself. */
  environment: ExampleEnvironment;
  /** `X-Chain-Id` — the chain the partner operates on. Wirex assigns it per integration. */
  chainId: string;
  /** `X-Company-Id` of the key login: the company the test user belongs to. */
  companyId: string;
  /** Optional partner id for the hosted wallet pages. Only set it if Wirex gave you one. */
  clientId: string;
  /** Identity headers. The backend accepts exactly one — email OR wallet. */
  userEmail: string;
  userWallet: string;
  /** The card the Reveal / Collect screens act on. */
  cardId: string;
  cardholderName: string;
  /** Wallet top-up quote the Checkout screen arms with. */
  walletAmount: string;
  walletCurrency: string;
  /** The estimate's provider NAME; the frame resolves its block from the provider config by it. */
  walletProvider: string;
  /** Wallet: the estimation id the Checkout arms with (from "Fetch estimate" or a seed link). */
  estimationId: string;
  /** 3DS: the orchestrator URL (`three_ds_state.url`) the 3DS screen starts with. A seed link can carry it. */
  threeDsUrl: string;
  /** The Wirex BaaS API base URL, for the "Fetch estimate" helper on the Wallet screen. Pricing a top-up
   *  is your BACKEND's job; the helper calls the documented BaaS API with your bearer so you can
   *  verify the token and get a real estimationId without a backend. Wirex gives you the base for your
   *  environment. Leave blank if you paste an estimationId instead. */
  baasApiUrl: string;
  /** DEV/TEST ONLY: draw the revealed PAN/CVV on the iOS Simulator (the SDK's secure capture layer
   *  renders blank there). Off by default; never ship it on to cardholders. */
  devDisableScreenProtection: boolean;
}

/** Secrets — memory only, never persisted, never logged. */
export interface ExampleSecrets {
  /** Wirex bearer for the signed-in user (`getAccessToken`). */
  bearer: string;
  /** A step-up token for card data / PIN (`getActionToken`). In a real integration this is the user's
   *  wallet signature, exchanged by your backend; here you paste one so the device needs no wallet. */
  actionToken: string;
  /** TOKEN MODE: the short-lived top-up token your backend minted for the quote. */
  checkoutToken: string;
  /** FOR TESTING ONLY: the test user's exported key. Signs the key login and each trade; never in a seed link. */
  ownerKey: string;
}

const DEFAULT_SETTINGS: ExampleSettings = {
  environment: 'test',
  chainId: '',
  companyId: '',
  clientId: '',
  userEmail: '',
  userWallet: '',
  cardId: '',
  cardholderName: '',
  walletAmount: '10.00',
  walletCurrency: 'EUR',
  walletProvider: '',
  estimationId: '',
  threeDsUrl: '',
  baasApiUrl: '',
  devDisableScreenProtection: false,
};

const settings: ExampleSettings = {...DEFAULT_SETTINGS};
const EMPTY_SECRETS: ExampleSecrets = {bearer: '', actionToken: '', checkoutToken: '', ownerKey: ''};
const secrets: ExampleSecrets = {...EMPTY_SECRETS};

const settingsListeners = new Set<() => void>();
const notify = (): void => settingsListeners.forEach((fn) => fn());

/** Subscribe to any settings/secrets change (the Config screen writes, others re-read). */
export const onConfigChange = (fn: () => void): (() => void) => {
  settingsListeners.add(fn);
  return () => settingsListeners.delete(fn);
};

export const getSettings = (): Readonly<ExampleSettings> => settings;
export const getSecret = (key: keyof ExampleSecrets): string => secrets[key];

export const setSetting = <K extends keyof ExampleSettings>(key: K, value: ExampleSettings[K]): void => {
  settings[key] = value;
  // The log carries the key and the length, never the value; a keystroke-by-keystroke edit is one line.
  if (key === 'environment') diag('config', `environment → ${String(value)}`);
  else if (key === 'devDisableScreenProtection') diag('config', `screen protection ${value ? 'DISABLED' : 'enabled'}`);
  else diag('config', `set ${key} = ${shownConfigValue(key, String(value))}`, `set:${key}`);
  notify();
};

export const setSecret = (key: keyof ExampleSecrets, value: string): void => {
  secrets[key] = value;
  diag('config', `set ${key} = ${shownConfigValue(key, value)}`, `set:${key}`);
  notify();
};

export const resetConfig = (): void => {
  Object.assign(settings, DEFAULT_SETTINGS);
  Object.assign(secrets, EMPTY_SECRETS);
  clearKeyLogin();
  diag('config', 'reset all');
  notify();
};

/** `test` everywhere but the production name. */
export const isTestMode = (): boolean => settings.environment !== 'production';

const SEED_SECRETS = new Set<string>(['bearer', 'actionToken', 'checkoutToken']);
/** The native examples name identity `wallet` / `email`; one seed link serves every platform. */
const SEED_ALIASES: Record<string, string> = {wallet: 'userWallet', email: 'userEmail', disableScreenProtection: 'devDisableScreenProtection'};

/** What a seed link did: the keys it set, or why it was refused. */
export type SeedResult = {applied: number; keys: string[]} | {rejected: string};

/** The schemes this example registers: the shared `wirexqa://` and its own `wirexqa-rn://`. */
const SEED_SCHEMES = ['wirexqa', 'wirexqa-rn'];

/**
 * Applies a `wirexqa://seed?d=<base64url(JSON)>` link — the deep link the example registers — from the
 * launch URL or from text pasted into the Config screen. Returns the keys it set, or why it refused the
 * text (another example's scheme, no `d`, undecodable, or an `ownerKey`). Any other key the Config holds
 * is applied, the bearer and action token included; the payload is one base64 param (no `&`/`+` to
 * mangle). A real integration
 * mints these from its own auth and the user's wallet; this only saves typing on a test device — every
 * value stays in memory only. Every outcome is logged, with key names only.
 */
export const applySeedLink = (url: string | null | undefined, source: 'url' | 'paste' = 'url'): SeedResult => {
  const text = (url ?? '').trim();
  const result = parseSeedLink(text);
  diag('link', `received ${describeUrl(text)} source=${source}`);
  diag(
    'link',
    'rejected' in result
      ? `rejected: ${result.rejected}`
      : `applied ${result.applied} values: ${result.keys.join(',')}`,
  );
  if (!('rejected' in result)) notify();
  return result;
};

const parseSeedLink = (text: string): SeedResult => {
  const parts = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)[^?#]*(?:\?([^#]*))?/i.exec(text);
  if (!parts) return {rejected: 'not a URL'};
  const [, scheme, host, query = ''] = parts;
  // `wirexqa-rn://` is this example's own scheme (iOS opens ONE app per scheme, so each example has one);
  // `wirexqa://` is the shared one every example also registers.
  if (!SEED_SCHEMES.includes(scheme.toLowerCase())) {
    return {rejected: `scheme '${scheme}' is not accepted by this example (accepts: ${SEED_SCHEMES.join(', ')})`};
  }
  if (host !== 'seed') return {rejected: `host is '${host}', expected seed`};
  const d = query.split('&').find((p) => p.startsWith('d='))?.slice(2);
  if (!d) return {rejected: 'no d= parameter'};
  const atob = (globalThis as unknown as {atob?: (data: string) => string}).atob;
  if (typeof atob !== 'function') return {rejected: 'atob is not available'};
  let decoded: string;
  try {
    const b64 = decodeURIComponent(d).replace(/-/g, '+').replace(/_/g, '/');
    decoded = atob(b64 + '=='.slice(0, (4 - (b64.length % 4)) % 4));
  } catch {
    return {rejected: 'base64 decode failed'};
  }
  let json: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(decoded);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {rejected: 'JSON parse failed: not an object'};
    json = parsed as Record<string, unknown>;
  } catch {
    // SECURITY: never the parser's message — it quotes the decoded payload, bearer included.
    return {rejected: `JSON parse failed: the link looks cut short (${text.length} chars, ${decoded.length} decoded) — copy the whole link again`};
  }
  // SECURITY: a link travels in chats and QR codes and a key never expires, so a link with one is refused whole.
  if (json.ownerKey != null && `${json.ownerKey}` !== '') {
    return {rejected: 'a seed link never carries ownerKey; set the key on the Config screen'};
  }
  const keys: string[] = [];
  for (const [rawKey, value] of Object.entries(json)) {
    const key = SEED_ALIASES[rawKey] ?? rawKey;
    if (applyValue(key, value)) keys.push(key);
  }
  return {applied: keys.length, keys};
};

/** Sets one known key from a seed link. Unknown keys and empty values are skipped. */
const applyValue = (key: string, value: unknown): boolean => {
  if (value == null || `${value}` === '') return false;
  if (SEED_SECRETS.has(key)) {
    secrets[key as keyof ExampleSecrets] = `${value}`;
    return true;
  }
  if (!(key in DEFAULT_SETTINGS)) return false;
  if (key === 'environment' && `${value}` !== 'production' && `${value}` !== 'test') return false;
  (settings as unknown as Record<string, unknown>)[key] = key === 'devDisableScreenProtection' ? `${value}` === 'true' : `${value}`;
  return true;
};
/** The Config screen's values a bearer comes from, taken at one moment. */
export interface BearerSnapshot {
  readonly bearer: string;
  readonly ownerKey: string;
  readonly baasApiUrl: string;
  readonly companyId: string;
  readonly chainId: string;
}

export const bearerSnapshot = (): BearerSnapshot => ({
  bearer: secrets.bearer,
  ownerKey: secrets.ownerKey,
  baasApiUrl: settings.baasApiUrl,
  companyId: settings.companyId,
  chainId: settings.chainId,
});

/**
 * A bearer from one snapshot: the pasted `bearer` wins; otherwise the owner key logs in through
 * `POST /api/v1/user/authorize` with the company id, the chain id and the BaaS API URL. A `Trade` or a `Crypto` keeps
 * the one of the snapshot it was built from, so a call that still runs after a Config change never sends the new
 * config's bearer to the old one's host.
 */
export const bearerFor =
  (snapshot: BearerSnapshot) =>
  async (): Promise<string> => {
    if (snapshot.bearer) return snapshot.bearer;
    if (!snapshot.ownerKey) throw new Error('Set a bearer, or an owner key with the company id, on the Config screen');
    return bearerFromKey({
      // The host comes from the Config screen only.
      baseUrl: configuredApiHost(snapshot.baasApiUrl),
      companyId: snapshot.companyId,
      chainId: snapshot.chainId,
      ownerKey: snapshot.ownerKey,
    });
  };

/** The bearer the Config screen gives now, for a call outside the SDK surfaces, such as the wallet estimate. */
export const getBearer = (): Promise<string> => bearerFor(bearerSnapshot())();

/** display amount (e.g. "10.00") → base-units string (amount * 10^decimals), without float loss. */
function toBaseUnits(amount: string, decimals: number): string {
  const [whole, frac = ''] = amount.split('.');
  const scaled = `${whole}${(frac + '0'.repeat(decimals)).slice(0, decimals)}`.replace(/^0+/, '');
  return scaled || '0';
}

/**
 * Prices a wallet top-up with the Wirex BaaS API — the step your BACKEND owns in a real integration.
 * The example calls it with the bearer from the Config screen so you can verify your token and get a real
 * `estimationId` without standing up a backend. This is NOT something the SDK does; the SDK consumes
 * the id your backend produces. Endpoints are the documented Wirex BaaS API.
 *
 * Needs on the Config screen: BaaS API URL, bearer, chain id, ONE identity (wallet or email), wallet
 * amount + currency.
 */
export async function fetchTopUpEstimate(): Promise<string> {
  const base = settings.baasApiUrl.replace(/\/+$/, '');
  // https only: the bearer goes to whatever is typed here. The chain id is required by the API.
  if (!/^https:\/\//.test(base)) throw new Error('Set an https BaaS API URL on the Config screen');
  if (!settings.chainId) throw new Error('Set the chain id on the Config screen');
  const bearer = await getBearer();
  const identity: Record<string, string> | null = settings.userWallet
    ? {'X-User-Wallet': settings.userWallet}
    : settings.userEmail
      ? {'X-User-Email': settings.userEmail}
      : null;
  if (!identity) throw new Error('Set a user wallet or email on the Config screen');
  const headers = {
    Authorization: `Bearer ${bearer}`,
    'X-Chain-Id': settings.chainId,
    ...identity,
    'Content-Type': 'application/json',
  };

  // 1) settlement token for the wallet currency — GET /api/v1/config/tokens (documented).
  const toksRes = await fetch(`${base}/api/v1/config/tokens`, {headers});
  if (!toksRes.ok) throw new Error(`GET /config/tokens → HTTP ${toksRes.status}`);
  const toksBody = (await toksRes.json()) as {data?: TokenRow[]} | TokenRow[];
  const tokens: TokenRow[] = Array.isArray(toksBody) ? toksBody : toksBody.data ?? [];
  const cur = settings.walletCurrency;
  const token = tokens.find(
    (t) => (t.equivalent_symbols ?? []).includes(cur) || (t.symbol ?? '').endsWith(cur),
  );
  if (!token) throw new Error(`no settlement token for ${cur}`);

  // 2) price the top-up — POST /api/v1/cards/topup/estimate (documented).
  const estRes = await fetch(`${base}/api/v1/cards/topup/estimate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      destination_amount: toBaseUnits(settings.walletAmount, token.decimals ?? 18),
      destination_token_address: token.address ?? token.contract_address,
      payment_method: Platform.OS === 'ios' ? 'apple_pay' : 'google_pay',
    }),
  });
  if (!estRes.ok) throw new Error(`POST /cards/topup/estimate → HTTP ${estRes.status}`);
  const est = (await estRes.json()) as {estimation_id: string};
  return est.estimation_id;
}

interface TokenRow {
  address?: string;
  contract_address?: string;
  symbol?: string;
  decimals?: number;
  equivalent_symbols?: string[];
}

/**
 * Appearance — the token map handed to the Reveal and Collect views, and the mode that map IS.
 *
 * Kept apart from `settings`/`secrets` and broadcast on its OWN channel (`onAppearanceChange`): a
 * restyle must re-render the native views WITHOUT tearing down a live reveal session or clearing a
 * half-typed collect form, so the field screens react to config changes (which rebuild) and to
 * appearance changes (which only re-read the prop) separately.
 *
 * ONE map, not a light/dark pair. The SDK resolves no theme — it draws the one document it is handed,
 * and a host that follows the device supplies a different document when its own screen flips.
 * `themeMode` only tells the SDK which built-in defaults an unset token falls through to.
 */
export type AppearanceTokens = Record<string, string | number>;

let appearanceTokens: AppearanceTokens = {};
let themeMode: WirexThemeMode = 'dark';

const appearanceListeners = new Set<() => void>();
const notifyAppearance = (): void => appearanceListeners.forEach((fn) => fn());

/** Subscribe to an appearance/theme change (the Appearance screen writes, the field screens re-read). */
export const onAppearanceChange = (fn: () => void): (() => void) => {
  appearanceListeners.add(fn);
  return () => appearanceListeners.delete(fn);
};

export const getAppearance = (): Readonly<AppearanceTokens> => appearanceTokens;
export const getThemeMode = (): WirexThemeMode => themeMode;

/** A preset button: replace the whole map outright — a merge would leave the previous preset's tokens on. */
export const setAppearance = (tokens: AppearanceTokens): void => {
  appearanceTokens = {...tokens};
  diag('config', `appearance replaced: ${Object.keys(tokens).length} tokens`);
  notifyAppearance();
};

/** A pasted document: merge, so a partial map tweaks the current one rather than replacing it. */
export const mergeAppearance = (tokens: AppearanceTokens): void => {
  appearanceTokens = {...appearanceTokens, ...tokens};
  diag('config', `appearance merged: ${Object.keys(tokens).join(',') || '(none)'}`);
  notifyAppearance();
};

/** Back to an empty map — every token falls through to the mode's own SDK default. */
export const resetAppearance = (): void => {
  appearanceTokens = {};
  diag('config', 'appearance reset');
  notifyAppearance();
};

export const setThemeMode = (mode: WirexThemeMode): void => {
  themeMode = mode;
  diag('config', `theme mode → ${mode}`);
  notifyAppearance();
};

/**
 * The credential provider the SDK calls. It reads the live config PER CALL, so a bearer or action
 * token pasted on the Config screen takes effect on the next reveal without a remount.
 *
 * A real integration mints these: `getAccessToken` from the partner's auth, `getActionToken` from the
 * user's wallet signature. The example lets you paste them so a device needs no backend or wallet.
 */
export const exampleCredentialProvider: WirexCredentialProvider = {
  async getAccessToken() {
    try {
      const token = await getBearer();
      diag('sdk', `credentials: getAccessToken → ${token.length} chars${secrets.bearer ? '' : ' (key login)'}`);
      return token;
    } catch (e) {
      diag('sdk', 'credentials: getAccessToken → MISSING');
      throw e;
    }
  },
  async getActionToken(scope: WirexActionScope) {
    const token = secrets.actionToken;
    diag('sdk', `credentials: getActionToken(${JSON.stringify(scope)}) → ${token ? `${token.length} chars` : 'MISSING'}`);
    if (!token) throw new Error('Set a step-up action token on the Config screen');
    return token;
  },
  // The backend accepts exactly ONE identity header — sending both X-User-Email and X-User-Wallet is a
  // 400. The SDK forwards whichever this returns, so expose only one: the wallet when set, else email.
  get userEmail() {
    return settings.userWallet ? undefined : settings.userEmail || undefined;
  },
  get userWallet() {
    return settings.userWallet || undefined;
  },
};

/**
 * What a Config value looks like in the log. A key shows its form only, a bearer its claims, any other value
 * itself with addresses and long tokens cut; spaces around a value are flagged, since they break a paste.
 */
export const shownConfigValue = (key: string, value: string): string => {
  const trimmed = value.trim();
  const spaces = trimmed === value ? '' : ' (spaces around the value)';
  const lower = key.toLowerCase();
  if (lower.includes('ownerkey') || lower.includes('privatekey')) {
    const hex = /^(0x)?[0-9a-fA-F]{64}$/.test(trimmed);
    return `<${value.length} chars, ${hex ? '64 hex' : 'NOT 64 hex'}${trimmed.startsWith('0x') ? ', 0x' : ''}>${spaces}`;
  }
  if (lower.includes('bearer') || lower.includes('actiontoken')) {
    const parts = trimmed.split('.');
    if (parts.length === 3) {
      try {
        const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(parts[1].length / 4) * 4, '=');
        const decode = (globalThis as unknown as {atob?: (text: string) => string}).atob;
        const claims = JSON.parse(decode ? decode(b64) : '') as Record<string, unknown>;
        const exp = typeof claims.exp === 'number' ? new Date(claims.exp * 1000).toISOString() : '?';
        return `<jwt ${value.length} chars iss=${String(claims.iss)} company=${String(claims.company_id ?? '-')} chain=${String(claims.chain_id ?? '-')} exp=${exp}>${spaces}`;
      } catch {
        // not a readable JWT: the size is all the log shows
      }
    }
    return `<${value.length} chars, not a JWT>${spaces}`;
  }
  // A checkout token is a secret whatever its shape: its length only.
  if (lower.includes('checkouttoken')) return `<${value.length} chars>${spaces}`;
  // The 3DS URL carries the backend's session in its query: its origin only, as the 3DS screen logs it.
  if (lower.includes('threedsurl')) return `${describeUrl(trimmed)}${spaces}`;
  // Personal data: its length only.
  if (lower.includes('email') || lower.includes('cardholder')) return `<${value.length} chars>${spaces}`;
  const shown = trimmed
    .replace(/0x[0-9a-fA-F]{40}/g, (a) => `${a.slice(0, 6)}…${a.slice(-4)}`)
    .replace(/[A-Za-z0-9+/_=-]{48,}/g, (a) => `<token ${a.length} chars>`);
  return `"${shown}"${spaces}`;
};
