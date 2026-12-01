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
  // Same mapping the package does, so stored auth matches what the device would keep.
  toAuthData: jest.fn((data, fallbacks = {}) => {
    const planTypeId = data.plan_type_id || fallbacks.planTypeId;
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token || fallbacks.refreshToken || "",
      token_type: data.token_type || "Bearer",
      created_at: Math.floor(Date.now() / 1000),
      expires_in: data.expires_in,
      scope: data.scope || fallbacks.scope || "",
      ...(planTypeId ? { planTypeId } : {})
    };
  }),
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
