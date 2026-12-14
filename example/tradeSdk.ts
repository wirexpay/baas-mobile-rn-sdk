import {createTrade, type Hex, type Trade, type TradeSigner} from '@wirexapp/mobile-sdk';
import {keccak_256} from '@noble/hashes/sha3';
import {bytesToHex, hexToBytes, utf8ToBytes} from '@noble/hashes/utils';

import {bearerFor, bearerSnapshot, getSecret, getSettings, type ExampleEnvironment} from './exampleConfig';
import {isOwnerKeyShaped, ownerAddress, parseOwnerKey, signPersonalHash} from './testSigner';
import type {MarketRequest} from './marketData';
import {configuredApiHost, tradeIdentity, type TradeIdentity} from './tradeIdentity';
import {errorLine} from './tradeView';

/** The key's address, or '' when there is no valid key. */
export const ownerKeyAddress = (keyText: string): string => {
  if (!isOwnerKeyShaped(keyText)) return '';
  try {
    return ownerAddress(parseOwnerKey(keyText));
  } catch {
    return '';
  }
};

/** The Config screen's identity: the key signs; a bearer alone reads. */
export const currentIdentity = (): TradeIdentity =>
  tradeIdentity(
    {bearer: getSecret('bearer'), ownerKey: getSecret('ownerKey'), chainId: getSettings().chainId},
    createTestSigner,
  );

/** A short hash of the bearer, so the key tells two bearers apart without holding either. */
const fingerprint = (text: string): string => (text ? bytesToHex(keccak_256(utf8ToBytes(text))).slice(0, 16) : '');

/**
 * What a `Trade` or a `Crypto` is built from: a new one is made when this changes. The company, the host and the
 * bearer are part of it, because the surface's token provider keeps the ones it was built with.
 */
export const tradeKey = (): string => {
  const identity = currentIdentity();
  const mode = identity.readOnly ? 'read-only' : 'key';
  const {environment, companyId, baasApiUrl} = getSettings();
  return [environment, identity.chainId, identity.signer?.address ?? '', mode, companyId, baasApiUrl.trim(), fingerprint(getSecret('bearer'))].join('|');
};

/** FOR TESTING ONLY: signs each 32-byte hash the SDK hands over with the test user's key. */
export const createTestSigner = (keyText: string): TradeSigner => {
  const key = parseOwnerKey(keyText);
  return {
    address: ownerAddress(key),
    async signPersonal(hash: Hex): Promise<Hex> {
      if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error('signPersonal takes a 0x hex 32-byte hash');
      return `0x${bytesToHex(signPersonalHash(key, hexToBytes(hash.slice(2))))}`;
    },
  };
};

/**
 * `chainId`: the chain the Trade was built for, which the caps read. `bearer`: its own token provider, bound to the
 * Config screen's values when it was built. `baasApiUrl`: the host its key login and the market reads use.
 */
type BuiltTradeBase = {key: string; environment: ExampleEnvironment; chainId: string; baasApiUrl: string; bearer: () => Promise<string>};
export type BuiltTrade = (BuiltTradeBase & {trade: Trade; error: null}) | (BuiltTradeBase & {trade: null; error: string});

/** One `Trade` from the Config screen. Its token provider keeps the values of this moment: a change builds another. */
export const buildExampleTrade = (): BuiltTrade => {
  const key = tradeKey();
  const {environment, baasApiUrl} = getSettings();
  const identity = currentIdentity();
  const bearer = bearerFor(bearerSnapshot());
  const base: BuiltTradeBase = {key, environment, chainId: identity.chainId, baasApiUrl, bearer};
  const fail = (error: string): BuiltTrade => ({...base, trade: null, error});
  if (!/^\d+$/.test(identity.chainId)) return fail('Set the chain id on the Config screen, or paste a bearer that names one');
  if (!identity.signer) return fail(identity.problem ?? 'Set the owner key, or a bearer, on the Config screen');
  try {
    const trade = createTrade({
      environment,
      chainId: Number(identity.chainId),
      tokenProvider: {accessToken: bearer},
      signer: identity.signer,
    });
    return {...base, trade, error: null};
  } catch (e) {
    return fail(errorLine(e));
  }
};

/** Where the catalog's prices come from: the host and the bearer of the Trade in use. Not an SDK call. */
export const marketRequest = async (built: Pick<BuiltTrade, 'baasApiUrl' | 'bearer' | 'chainId'>): Promise<MarketRequest> => ({
  baseUrl: configuredApiHost(built.baasApiUrl),
  bearer: await built.bearer(),
  chainId: built.chainId,
});
