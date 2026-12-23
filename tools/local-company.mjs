// Ephemeral private test adapter. No Upstash credentials or persistent files.
export function memoryStore(now = Date.now) {
  const items = new Map();
  return {
    async command([op, key, value, mode, param, extra]) {
      if (!key.startsWith('tst:tripadvisor:company:34862508:')) throw Error('Unexpected key');
      const old = items.get(key);
      if (old?.end <= now()) {
        clearTimeout(old.timer);
        items.delete(key);
      }
      if (op === 'GET') return items.get(key)?.value ?? null;
      if (op !== 'SET' || !(mode === 'PXAT' || (mode === 'NX' && param === 'EX'))) throw Error('Unexpected command');
      if (mode === 'NX' && items.has(key)) return null;
      const end = mode === 'PXAT' ? param : now() + extra * 1000;
      if (!Number.isSafeInteger(end) || end <= now()) throw Error('Invalid expiry');
      clearTimeout(old?.timer);
      const timer = setTimeout(() => items.delete(key), Math.min(end-now(), 2147483647));
      timer.unref();
      items.set(key,{value, end, timer});
      return 'OK';
    },
  };
}
