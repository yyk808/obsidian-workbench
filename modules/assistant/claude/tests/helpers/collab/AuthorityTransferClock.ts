/** The signed transfer fixtures have fixed August/September 2026 validity windows.
 * Keep real sockets, deadlines and timers running, shifting only the test's wall clock. */
export function useAuthorityTransferClock(): void {
  beforeEach(() => {
    jest.useFakeTimers({
      advanceTimers: true,
      doNotFake: [
        'hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate',
        'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout',
      ],
      now: Date.parse('2026-08-28T00:05:00.000Z'),
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });
}

// Real Git/TLS fixtures must use the host clock. Move the entire scenario together
// so signed timestamps, expiry intervals and explicit jumps retain their ordering.
export function transferTimeline(reference: string): (timestamp: string) => string {
  const offset = Date.now() - Date.parse(reference);
  return timestamp => new Date(Date.parse(timestamp) + offset).toISOString();
}
