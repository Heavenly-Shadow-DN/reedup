import 'fake-indexeddb/auto'
import { webcrypto } from 'node:crypto'

// jsdom даёт crypto.getRandomValues, но не subtle. Подставляем WebCrypto из Node.
if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', {
    value: webcrypto,
    configurable: true,
  })
}
