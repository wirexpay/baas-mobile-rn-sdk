import {createTrade, type Hex, type Trade, type TradeSigner} from '@wirexapp/mobile-sdk';
import {bytesToHex, hexToBytes} from '@noble/hashes/utils';

import {getBearer, getSecret, getSettings, type ExampleEnvironment} from './exampleConfig';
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

/** What a `Trade` is built from: a new one is made when this changes. */
export const tradeKey = (): string => {
  const identity = currentIdentity();
  const mode = identity.readOnly ? 'read-only' : 'key';
  return `${getSettings().environment}|${identity.chainId}|${identity.signer?.address ?? ''}|${mode}`;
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

/** `chainId`: the chain the Trade was built for, which the resume cap reads. */
export type BuiltTrade =
  | {key: string; environment: ExampleEnvironment; chainId: string; trade: Trade; error: null}
  | {key: string; environment: ExampleEnvironment; chainId: string; trade: null; error: string};

/** One `Trade` from the Config screen. The bearer is read per call, so a pasted one still wins. */
export const buildExampleTrade = (): BuiltTrade => {
  const key = tradeKey();
  const {environment} = getSettings();
  const identity = currentIdentity();
  const fail = (error: string): BuiltTrade => ({key, environment, chainId: identity.chainId, trade: null, error});
  if (!/^\d+$/.test(identity.chainId)) return fail('Set the chain id on the Config screen, or paste a bearer that names one');
  if (!identity.signer) return fail(identity.problem ?? 'Set the owner key, or a bearer, on the Config screen');
  try {
    const trade = createTrade({
      environment,
      chainId: Number(identity.chainId),
      tokenProvider: {accessToken: getBearer},
      signer: identity.signer,
    });
    return {key, environment, chainId: identity.chainId, trade, error: null};
  } catch (e) {
    return fail(errorLine(e));
  }
};

/** Where the catalog's prices come from: the BaaS API host and the Trade screen's bearer. Not an SDK call. */
export const marketRequest = async (): Promise<MarketRequest> => {
  const {baasApiUrl} = getSettings();
  return {baseUrl: configuredApiHost(baasApiUrl), bearer: await getBearer(), chainId: currentIdentity().chainId};
};
