/** Saves and settings for a test page. They last until the page is left or reloaded. */
export function memoryStorage() {
  const memory = new Map()
  return {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: key => memory.delete(key),
  }
}
