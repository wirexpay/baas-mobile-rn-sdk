import {clearDiag, diag, diagLines, diagTail, redact} from '../diagLog';

// What the Config screen's log box draws: the newest lines only, each cut short. Share keeps the whole log.
describe('diagTail', () => {
  beforeEach(() => clearDiag());

  it('keeps only the newest lines', () => {
    [1, 2, 3, 4, 5].forEach((n) => diag('app', `line ${n}`));

    const tail = diagTail(2, 300).split('\n');

    expect(tail).toHaveLength(2);
    expect(tail[0]).toMatch(/\[app\] line 4$/);
    expect(tail[1]).toMatch(/\[app\] line 5$/);
  });

  it('cuts a long line and marks the cut', () => {
    diag('sdk', 'x'.repeat(1000));

    const line = diagTail(10, 50);

    expect(line).toHaveLength(50 + ' …'.length);
    expect(line.endsWith(' …')).toBe(true);
  });

  it('keeps the whole log for Share', () => {
    diag('sdk', 'y'.repeat(1000));

    expect(diagLines().join('\n')).toContain('y'.repeat(1000));
  });

  it('draws nothing for an empty log', () => {
    expect(diagTail(200, 300)).toBe('');
  });
});

describe('redact', () => {
  it('keeps a key or a hash out of the diagnostic log', () => {
    expect(redact(`key 0x${'01'.repeat(32)} hash ${'ab'.repeat(32)}`)).toBe('key <hex> hash <hex>');
  });
});
