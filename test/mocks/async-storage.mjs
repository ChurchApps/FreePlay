// In-memory AsyncStorage, the subset of the package's jest mock the app uses (that one needs jest globals).
const storage = {};

const AsyncStorage = {
  getItem: async (key) => storage[key] || null,
  setItem: async (key, value) => { storage[key] = value; return null; },
  removeItem: async (key) => { delete storage[key]; return null; },
  multiRemove: async (keys) => { keys.forEach(k => delete storage[k]); return null; },
  getAllKeys: async () => Object.keys(storage),
  clear: async () => { Object.keys(storage).forEach(k => delete storage[k]); return null; }
};
export default AsyncStorage;
