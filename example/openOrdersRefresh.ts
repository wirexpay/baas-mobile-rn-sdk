/**
 * When the Trade screen's open orders read again. The list has its own state, apart from the screen's one call at a
 * time: it reads while Execute or Resume runs, so an order shows each status without a tap.
 */
export class OpenOrdersRefresh {
  /** How often the list reads while it shows an order or a trade runs. */
  static readonly intervalMs = 5_000;

  private loading = false;
  private again = false;
  private listed = 0;
  private lastLine: string | null = null;

  /** A read runs now. */
  get isLoading(): boolean {
    return this.loading;
  }

  /** True when a read may start now. While one runs, it asks for one more after it and answers false. */
  begin(): boolean {
    if (this.loading) {
      this.again = true;
      return false;
    }
    this.loading = true;
    return true;
  }

  /**
   * The read ended: `listed` is how many orders it showed, or null when it failed and the list stays as it was.
   * True when something asked for a read while this one ran: the caller starts it.
   */
  end(listed: number | null): boolean {
    this.loading = false;
    if (listed !== null) this.listed = listed;
    const asked = this.again;
    this.again = false;
    return asked;
  }

  /** A timed read is due: no read runs, and the list shows an order or a trade runs. */
  isDue(tradeRunning: boolean): boolean {
    return !this.loading && (this.listed > 0 || tradeRunning);
  }

  /** `line` for the log, or null when it is the line logged last. `force` logs it anyway: a tap. */
  logLine(line: string, force = false): string | null {
    if (!force && line === this.lastLine) return null;
    this.lastLine = line;
    return line;
  }

  /** A new config: the old list and its last log line are gone. A read that runs goes on. */
  reset(): void {
    this.listed = 0;
    this.lastLine = null;
  }

  /** `HH:mm:ss` of `at`, local time. */
  static clock(at: Date): string {
    return [at.getHours(), at.getMinutes(), at.getSeconds()].map((v) => String(v).padStart(2, '0')).join(':');
  }

  /** The line under the button after a read: how many orders, and when. */
  static readLine(listed: number, at: Date): string {
    return `${listed === 0 ? 'no open orders' : `${listed} open`} · read ${OpenOrdersRefresh.clock(at)}`;
  }
}
