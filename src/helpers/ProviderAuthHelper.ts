import AsyncStorage from "@react-native-async-storage/async-storage";
import { ContentProviderAuthData, ContentProviderConfig, getProvider, toAuthData } from "@churchapps/content-providers";
import { UsageHelper } from "./UsageHelper";
import { readOAuthRelayError, refreshRelayToken, usesServerTokenExchange } from "./OAuthRelay";

// OAuth errors that mean this refresh token will never work again, so retrying is pointless.
const REFUSED_ERRORS = ["invalid_grant", "invalid_client", "unauthorized_client"];

type DeviceRefresh = { auth: ContentProviderAuthData | null; refused: boolean };

async function refreshOnDevice(config: ContentProviderConfig & { tokenUrl?: string; tokenEncoding?: "form" | "json" }, auth: ContentProviderAuthData): Promise<DeviceRefresh> {
  if (!auth.refresh_token) return { auth: null, refused: false };
  const fields: Record<string, string> = { grant_type: "refresh_token", refresh_token: auth.refresh_token, client_id: config.clientId };
  if (config.clientSecret) fields.client_secret = config.clientSecret;
  const isJson = config.tokenEncoding === "json";
  try {
    const response = await fetch(config.tokenUrl || `${config.oauthBase}/token`, {
      method: "POST",
      headers: { "Content-Type": isJson ? "application/json" : "application/x-www-form-urlencoded" },
      body: isJson ? JSON.stringify(fields) : new URLSearchParams(fields).toString()
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const refused = (response.status === 400 || response.status === 401) && REFUSED_ERRORS.includes(data?.error);
      console.warn(`[ProviderAuthHelper] Token refresh failed: ${response.status} ${data?.error || response.statusText}`);
      return { auth: null, refused };
    }
    if (!data?.access_token) return { auth: null, refused: false };
    const planTypeId = (auth as ContentProviderAuthData & { planTypeId?: string }).planTypeId;
    return { auth: toAuthData(data, { refreshToken: auth.refresh_token, scope: auth.scope, planTypeId }), refused: false };
  } catch {
    return { auth: null, refused: false };
  }
}

const AUTH_KEY_PREFIX = "provider_auth_";

export function authIsExpired(auth: ContentProviderAuthData | null | undefined, nowMs: number = Date.now()): boolean {
  if (!auth?.created_at || !auth.expires_in) return true;
  const lifetimeMs = auth.expires_in * 1000;
  const expiresAt = (auth.created_at + auth.expires_in) * 1000;
  const bufferMs = Math.min(5 * 60 * 1000, Math.floor(lifetimeMs / 10));
  return nowMs > expiresAt - bufferMs;
}

export class ProviderAuthHelper {
  private static refreshInflight = new Map<string, Promise<ContentProviderAuthData | null>>();

  static async getAuth(providerId: string): Promise<ContentProviderAuthData | null> {
    try {
      const key = AUTH_KEY_PREFIX + providerId;
      const data = await AsyncStorage.getItem(key);
      if (!data) return null;
      return JSON.parse(data) as ContentProviderAuthData;
    } catch (error) {
      console.error(`Error getting auth for provider ${providerId}:`, error);
      return null;
    }
  }

  static async setAuth(providerId: string, auth: ContentProviderAuthData): Promise<void> {
    try {
      const key = AUTH_KEY_PREFIX + providerId;
      await AsyncStorage.setItem(key, JSON.stringify(auth));
    } catch (error) {
      console.error(`Error setting auth for provider ${providerId}:`, error);
    }
  }

  static async clearAuth(providerId: string): Promise<void> {
    try {
      const key = AUTH_KEY_PREFIX + providerId;
      await AsyncStorage.removeItem(key);
    } catch (error) {
      console.error(`Error clearing auth for provider ${providerId}:`, error);
    }
  }

  private static CONNECTION_STATE_KEY = "provider_connection_states";

  static async setConnectionState(providerId: string, connected: boolean): Promise<void> {
    try {
      const states = await this.getConnectionStates();
      states[providerId] = connected;
      await AsyncStorage.setItem(this.CONNECTION_STATE_KEY, JSON.stringify(states));
      if (connected) UsageHelper.trackStep("first_provider_connected");
    } catch (error) {
      console.error(`Error setting connection state for provider ${providerId}:`, error);
    }
  }

  static async getConnectionStates(): Promise<Record<string, boolean>> {
    try {
      const data = await AsyncStorage.getItem(this.CONNECTION_STATE_KEY);
      return data ? JSON.parse(data) : {};
    } catch (error) {
      console.error("Error getting connection states:", error);
      return {};
    }
  }

  static async isConnected(providerId: string): Promise<boolean> {
    const provider = getProvider(providerId);
    if (!provider) return false;

    const states = await this.getConnectionStates();
    if (states[providerId] === false) return false;

    if (!provider.requiresAuth) {
      return states[providerId] === true;
    }

    const auth = await this.getAuth(providerId);
    if (!auth) return false;
    if (!authIsExpired(auth)) return true;

    const refreshed = await this.refreshIfNeeded(providerId);
    if (refreshed && !authIsExpired(refreshed)) return true;
    return states[providerId] === true;
  }

  static async refreshIfNeeded(providerId: string): Promise<ContentProviderAuthData | null> {
    const existing = ProviderAuthHelper.refreshInflight.get(providerId);
    if (existing) return existing;
    const pending = this.doRefreshIfNeeded(providerId).finally(() => { ProviderAuthHelper.refreshInflight.delete(providerId); });
    ProviderAuthHelper.refreshInflight.set(providerId, pending);
    return pending;
  }

  private static async doRefreshIfNeeded(providerId: string): Promise<ContentProviderAuthData | null> {
    const provider = getProvider(providerId);
    if (!provider) return null;

    const auth = await this.getAuth(providerId);
    if (!auth) return null;
    if (!authIsExpired(auth)) return auth;

    const result: DeviceRefresh = usesServerTokenExchange(providerId) ? { auth: await this.refreshViaRelay(providerId, auth), refused: false } : await refreshOnDevice(provider.config, auth);
    if (result.auth) {
      await this.setAuth(providerId, result.auth);
      return result.auth;
    }

    const latest = await this.getAuth(providerId);
    if (latest && latest.refresh_token !== auth.refresh_token && !authIsExpired(latest)) return latest;
    // The server refused this pairing for good: forget it so the screens ask to pair again instead of showing nothing.
    if (result.refused) {
      await this.clearAuth(providerId);
      await this.setConnectionState(providerId, false);
    }
    return null;
  }

  private static async refreshViaRelay(providerId: string, auth: ContentProviderAuthData): Promise<ContentProviderAuthData | null> {
    if (!auth.refresh_token) return null;
    try {
      return await refreshRelayToken(providerId, auth.refresh_token);
    } catch (error) {
      const relayError = readOAuthRelayError(error);
      console.error(`Token refresh failed for ${providerId}:`, relayError.error || (error as Error)?.message, relayError.error_description || "");
      return null;
    }
  }
}
