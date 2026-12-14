import {createCrypto, type Crypto} from '@wirexapp/mobile-sdk';

import {bearerFor, bearerSnapshot, getSettings, type ExampleEnvironment} from './exampleConfig';
import {CRYPTO_HINTS} from './cryptoView';
import {currentIdentity, tradeKey} from './tradeSdk';
import {errorLine} from './tradeView';

export type BuiltCrypto =
  | {key: string; environment: ExampleEnvironment; crypto: Crypto; error: null}
  | {key: string; environment: ExampleEnvironment; crypto: null; error: string};

/**
 * One `Crypto` from the Config screen, keyed like `Trade`. Its token provider keeps the values of this moment: a change
 * builds another.
 */
export const buildExampleCrypto = (): BuiltCrypto => {
  const key = tradeKey();
  const {environment} = getSettings();
  const identity = currentIdentity();
  const fail = (error: string): BuiltCrypto => ({key, environment, crypto: null, error});
  if (!/^\d+$/.test(identity.chainId)) return fail('Set the chain id on the Config screen, or paste a bearer that names one');
  if (!identity.signer) return fail(identity.problem ?? 'Set the owner key, or a bearer, on the Config screen');
  try {
    const crypto = createCrypto({
      environment,
      chainId: Number(identity.chainId),
      tokenProvider: {accessToken: bearerFor(bearerSnapshot())},
      signer: identity.signer,
    });
    return {key, environment, crypto, error: null};
  } catch (e) {
    return fail(errorLine(e, CRYPTO_HINTS));
  }
};
