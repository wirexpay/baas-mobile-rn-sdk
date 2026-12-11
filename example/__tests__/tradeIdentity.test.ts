import {
  base64UrlBytes,
  bearerClaims,
  configuredApiHost,
  holdingsBars,
  holdingsNote,
  usdCents,
  identitySummary,
  READ_ONLY,
  showUsd,
  tradeIdentity,
} from '../tradeIdentity';

/** An unsigned JWT with the payload given. The example reads claims and never checks a signature. */
const jwt = (payload: Record<string, unknown>): string =>
  `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.c2ln`;

const ADDRESS_ONE = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
// A stand-in for the test signer: the identity only needs its address.
const keySigner = (keyText: string) => {
  if (keyText !== 'key-one') throw new Error('not a key');
  return {address: ADDRESS_ONE, signPersonal: async () => '0x' as `0x${string}`};
};

describe('tradeIdentity', () => {
  it('decodes base64url and refuses what is not base64url', () => {
    expect(base64UrlBytes('SGVsbG8')).toEqual([...Buffer.from('Hello')]);
    expect(base64UrlBytes('SGVsbG8=')).toEqual([...Buffer.from('Hello')]);
    expect(base64UrlBytes('a')).toBeNull();
    expect(base64UrlBytes('a+bc')).toBeNull();
  });

  it('reads the owner, the chain and the expiry from a bearer', () => {
    const claims = bearerClaims(
      jwt({user_address: ADDRESS_ONE, user_account_address: `0x${'0'.repeat(39)}2`, chain_id: 8453, company_id: 'c', exp: 2_000_000_000, name: 'Zoë'}),
    );
    expect(claims).toEqual({owner: ADDRESS_ONE, account: `0x${'0'.repeat(39)}2`, chainId: '8453', companyId: 'c', expiresAt: 2_000_000_000});
    expect(bearerClaims('not-a-jwt')).toBeNull();
    expect(bearerClaims(jwt({chain_id: '84 53'}))?.chainId).toBeNull();
  });

  it('reads only as the bearer owner when there is no key', async () => {
    const identity = tradeIdentity({bearer: jwt({user_address: ADDRESS_ONE, chain_id: '8453'}), ownerKey: '', chainId: ''}, keySigner);
    expect(identity.readOnly).toBe(true);
    expect(identity.signer?.address).toBe(ADDRESS_ONE);
    expect(identity.chainId).toBe('8453');
    await expect(identity.signer!.signPersonal(`0x${'ab'.repeat(32)}`)).rejects.toThrow(READ_ONLY);
  });

  it('signs with the key, keeps the typed chain, and names what does not match', () => {
    const identity = tradeIdentity(
      {bearer: jwt({user_address: `0x${'0'.repeat(39)}9`, chain_id: '8453', exp: 1_000_000_600}), ownerKey: 'key-one', chainId: '5042'},
      keySigner,
    );
    expect(identity.readOnly).toBe(false);
    expect(identity.chainId).toBe('5042');
    expect(identitySummary(identity, 1_000_000_000)).toEqual([
      `signs as ${ADDRESS_ONE}`,
      'bearer pasted · expires in 0 h 10 min',
      `the key is not this bearer's owner (0x${'0'.repeat(39)}9): a trade fails with signer_mismatch`,
      'the bearer is for chain 8453, not 5042',
    ]);
    expect(tradeIdentity({bearer: '', ownerKey: 'bad', chainId: ''}, keySigner).problem).toBe('The owner key is not a 32-byte hex private key');
    expect(tradeIdentity({bearer: '', ownerKey: '', chainId: ''}, keySigner).signer).toBeNull();
  });

  it('takes the BaaS API URL of the Config screen, and refuses an empty one', () => {
    expect(configuredApiHost(' https://api.example.com ')).toBe('https://api.example.com');
    expect(() => configuredApiHost('  ')).toThrow('Set the BaaS API URL on the Config screen');
  });

  it('sorts the holdings by value and ends with the cash', () => {
    const bars = holdingsBars(
      // The SDK's valueCents is USD to the cent as decimal text.
      [{symbol: 'AAPL', valueCents: '12.34'}, {symbol: 'ETH', valueCents: null}, {symbol: 'TSLA', valueCents: '999.99'}],
      {units: '2500000', decimals: 6},
    );
    expect(bars.map((b) => b.name)).toEqual(['TSLA', 'AAPL', 'ETH', 'cash']);
    expect(bars.map((b) => b.cents)).toEqual([99999n, 1234n, null, 250n]);
    expect(bars[3].cents).toBe(250n);
    expect(showUsd(1234n)).toBe('12.34 USD');
    expect(showUsd(5n)).toBe('0.05 USD');
    expect(showUsd(null)).toBe('— USD');
  });

  it('reads the SDK value as USD to the cent', () => {
    expect(usdCents('182.72')).toBe(18272n);
    expect(usdCents('0.92')).toBe(92n);
    expect(usdCents('5')).toBe(500n);
    expect(usdCents('1.5')).toBe(150n);
    expect(usdCents('1.234')).toBeNull();
    expect(usdCents(null)).toBeNull();
  });

  it('says why the chart is empty: no holdings, or holdings with no USD value', () => {
    const none = holdingsBars([], {units: '0', decimals: 6});
    expect(holdingsNote(none)).toBe('no holdings and no cash yet');
    // An Arc account: one stock, no value from the SDK, no cash.
    const unvalued = holdingsBars([{symbol: 'AMZNC', valueCents: null}], {units: '0', decimals: 6});
    expect(holdingsNote(unvalued)).toBe('no USD value for the holding: the SDK gives none for it');
    expect(holdingsNote(holdingsBars([{symbol: 'A', valueCents: null}, {symbol: 'B', valueCents: null}], null))).toBe(
      'no USD value for the 2 holdings: the SDK gives none for them',
    );
    expect(holdingsNote(holdingsBars([{symbol: 'A', valueCents: '0.92'}], null))).toBeNull();
    // An Arc account with two stocks and their values.
    expect(holdingsBars([{symbol: 'AMZNC', valueCents: '0.92'}, {symbol: 'KOC', valueCents: '4.9'}], null).map((b) => b.cents)).toEqual([490n, 92n, null]);
  });
});
