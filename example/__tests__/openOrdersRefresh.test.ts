import {OpenOrdersRefresh} from '../openOrdersRefresh';

// When the Trade screen's open orders read again: one read at a time, a timed read only when it can show something
// new, and a log line only when the list changed.
describe('OpenOrdersRefresh', () => {
  it('reads one at a time, and once more after it when asked while it ran', () => {
    const refresh = new OpenOrdersRefresh();
    expect(refresh.begin()).toBe(true);
    expect(refresh.isLoading).toBe(true);
    expect(refresh.begin()).toBe(false);
    expect(refresh.begin()).toBe(false);
    // Asked twice while it ran: one more read, not two.
    expect(refresh.end(1)).toBe(true);
    expect(refresh.isLoading).toBe(false);
    expect(refresh.begin()).toBe(true);
    expect(refresh.end(0)).toBe(false);
  });

  it('makes a timed read due while the list shows an order or a trade runs, never while a read runs', () => {
    const refresh = new OpenOrdersRefresh();
    expect(refresh.isDue(false)).toBe(false);
    expect(refresh.isDue(true)).toBe(true);
    refresh.begin();
    expect(refresh.isDue(true)).toBe(false);
    refresh.end(2);
    expect(refresh.isDue(false)).toBe(true);
    // A failed read keeps the list as it was.
    refresh.begin();
    refresh.end(null);
    expect(refresh.isDue(false)).toBe(true);
    refresh.reset();
    expect(refresh.isDue(false)).toBe(false);
  });

  it('logs a line once, until it changes or a tap logs it', () => {
    const refresh = new OpenOrdersRefresh();
    expect(refresh.logLine('a')).toBe('a');
    expect(refresh.logLine('a')).toBeNull();
    expect(refresh.logLine('a', true)).toBe('a');
    expect(refresh.logLine('b')).toBe('b');
    expect(refresh.logLine('a')).toBe('a');
    refresh.reset();
    expect(refresh.logLine('a')).toBe('a');
  });

  it('names the count and the local time in the read line', () => {
    const at = new Date(2026, 11, 9, 7, 5, 3);
    expect(OpenOrdersRefresh.clock(at)).toBe('07:05:03');
    expect(OpenOrdersRefresh.readLine(0, at)).toBe('no open orders · read 07:05:03');
    expect(OpenOrdersRefresh.readLine(2, at)).toBe('2 open · read 07:05:03');
  });
});
