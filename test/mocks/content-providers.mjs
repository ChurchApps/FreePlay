import { mock } from "node:test";

// Names src/interfaces re-exports without `type` (types, plus values the app never calls in tests). An isolated
// transpile can't drop them, so every module standing in for the package must export them. Tests that load the
// real package spread these first: mock.module(..., { exports: { ...reexportedNames, ...real } }).
export const reexportedNames = Object.fromEntries([
  "ContentProviderAuthData", "ContentProviderConfig", "DeviceAuthorizationResponse", "DeviceFlowState",
  "DeviceFlowPollResult", "ContentFolder", "ContentFile", "ContentItem", "isContentFolder", "isContentFile",
  "ProviderInfo", "ProviderLogos", "ProviderCapabilities", "AuthType", "NetworkInstance", "Plan", "PlanSection",
  "PlanPresentation", "Instructions", "InstructionItem", "MediaLicenseStatus", "MediaLicenseResult", "DeviceFlowHelper",
  "FreeShowProvider", "freeShowServicesToInstances", "MessageFileInterface", "CurrentPlan", "ProviderManifest"
].map(name => [name, undefined]));
export const {
  ContentProviderAuthData, ContentProviderConfig, DeviceAuthorizationResponse, DeviceFlowState, DeviceFlowPollResult,
  ContentFolder, ContentFile, ContentItem, isContentFolder, isContentFile, ProviderInfo, ProviderLogos,
  ProviderCapabilities, AuthType, NetworkInstance, Plan, PlanSection, PlanPresentation, Instructions, InstructionItem,
  MediaLicenseStatus, MediaLicenseResult, DeviceFlowHelper, FreeShowProvider, freeShowServicesToInstances,
  MessageFileInterface, CurrentPlan, ProviderManifest
} = reexportedNames;

export const __tokenHelperMock = {
  isAuthValid: mock.fn(() => true),
  refreshToken: mock.fn(async () => null)
};

export const getProvider = mock.fn(() => null);
export const getAllProviders = mock.fn(() => []);
export const getAvailableProviders = mock.fn(() => []);
export const networkInstanceToAuth = mock.fn((instance) => ({
  access_token: instance.id,
  refresh_token: JSON.stringify(instance),
  token_type: "network",
  created_at: Math.floor(Date.now() / 1000),
  expires_in: 315360000,
  scope: "freeshow"
}));
// Same mapping the package does, so stored auth matches what the device would keep.
export const toAuthData = mock.fn((data, fallbacks = {}) => {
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
});
export const registerProvider = mock.fn();
export const unregisterProvider = mock.fn(() => true);
export const registerProviderFromConfig = mock.fn();
export const fetchProviderConfig = mock.fn();
export const hydrateCachedProviders = mock.fn(async () => ({ restored: false, loaded: [], skipped: [] }));
export const syncProviders = mock.fn(async () => ({ source: "bundled", offline: false, notModified: true, loaded: [], updated: [], skipped: [] }));
export const onProvidersChanged = mock.fn(() => () => {});
export const setMdnsScanner = mock.fn();
export const DEFAULT_MANIFEST_INDEX_URL = "https://churchapps.github.io/Packages/providers/v1/index.json";
export const getProviderConfig = mock.fn(() => null);
export const setProviderSecret = mock.fn();
// A constructor (`new TokenHelper()`), so a plain function rather than an arrow.
export const TokenHelper = mock.fn(function TokenHelper() { return __tokenHelperMock; });
