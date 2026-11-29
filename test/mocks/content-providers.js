const tokenHelperMock = {
  isAuthValid: jest.fn(() => true),
  refreshToken: jest.fn(async () => null)
};

module.exports = {
  __esModule: true,
  getProvider: jest.fn(() => null),
  getAllProviders: jest.fn(() => []),
  getAvailableProviders: jest.fn(() => []),
  networkInstanceToAuth: jest.fn((instance) => ({
    access_token: instance.id,
    refresh_token: JSON.stringify(instance),
    token_type: "network",
    created_at: Math.floor(Date.now() / 1000),
    expires_in: 315360000,
    scope: "freeshow"
  })),
  registerProvider: jest.fn(),
  unregisterProvider: jest.fn(() => true),
  registerProviderFromConfig: jest.fn(),
  fetchProviderConfig: jest.fn(),
  hydrateCachedProviders: jest.fn(async () => ({ restored: false, loaded: [], skipped: [] })),
  syncProviders: jest.fn(async () => ({ source: "bundled", offline: false, notModified: true, loaded: [], updated: [], skipped: [] })),
  onProvidersChanged: jest.fn(() => () => {}),
  setMdnsScanner: jest.fn(),
  DEFAULT_MANIFEST_INDEX_URL: "https://churchapps.github.io/Packages/providers/v1/index.json",
  getProviderConfig: jest.fn(() => null),
  setProviderSecret: jest.fn(),
  TokenHelper: jest.fn(() => tokenHelperMock),
  __tokenHelperMock: tokenHelperMock
};
