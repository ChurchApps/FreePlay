import * as Sentry from "@sentry/react-native";

interface ApiConfig {
  keyName: string;
  url: string;
  jwt: string;
  permisssions: string[];
}

// Custom error class to ensure we always have a proper error code for React Native bridge
class ApiError extends Error {
  code: string;
  originalError?: Error;

  constructor(message: string, code: string = "API_ERROR", originalError?: Error) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.originalError = originalError;
  }
}

const JSON_ACCEPT = "application/json, text/plain, */*";

class HttpError extends Error {
  constructor(message: string, public code: string, public url: string, public status?: number) {
    super(message);
    this.name = "HttpError";
  }
}

class ApiHelperClass {
  public apiConfigs: ApiConfig[] = [];

  private getConfig(keyName: string): ApiConfig {
    const config = this.apiConfigs.find(c => c.keyName === keyName);
    if (!config) throw new ApiError(`API config not found: ${keyName}`, "CONFIG_NOT_FOUND");
    return config;
  }

  // Fetch with a timeout; non-2xx responses reject, JSON bodies are parsed (text otherwise)
  private async request(url: string, init: RequestInit): Promise<any> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);  // 30 second timeout to prevent ANR
    let response: Response;
    let text: string;
    try {
      response = await fetch(url, { ...init, signal: controller.signal });
      text = await response.text();
    } catch (error) {
      const timedOut = controller.signal.aborted;
      throw new HttpError(timedOut ? "timeout of 30000ms exceeded" : (error as Error)?.message || "Network request failed", timedOut ? "ECONNABORTED" : "ERR_NETWORK", url);
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) throw new HttpError(`Request failed with status code ${response.status}`, response.status < 500 ? "ERR_BAD_REQUEST" : "ERR_BAD_RESPONSE", url, response.status);
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  private handleError(error: unknown, context: string): never {
    // Ensure we always have a proper error with a code to prevent NullPointerException
    // in React Native's PromiseImpl.reject when error code is null
    if (error instanceof HttpError) {
      const code = error.code || "NETWORK_ERROR";
      const message = error.message || "Network request failed";

      // Log to Sentry with additional context
      Sentry.addBreadcrumb({
        category: "api",
        message: `API Error in ${context}: ${message}`,
        level: "error",
        data: {
          code,
          url: error.url,
          status: error.status
        }
      });

      throw new ApiError(message, code, error);
    }

    if (error instanceof Error) {
      throw new ApiError(error.message, "UNKNOWN_ERROR", error);
    }

    throw new ApiError(String(error), "UNKNOWN_ERROR");
  }

  async get(path: string, keyName: string): Promise<any> {
    try {
      const config = this.getConfig(keyName);
      return await this.request(config.url + path, { method: "GET", headers: { Accept: JSON_ACCEPT } });
    } catch (error) {
      this.handleError(error, `GET ${path}`);
    }
  }

  async getAnonymous(path: string, keyName: string, headers?: Record<string, string>): Promise<any> {
    try {
      const config = this.getConfig(keyName);
      return await this.request(config.url + path, { method: "GET", headers: { Accept: JSON_ACCEPT, ...headers } });
    } catch (error) {
      this.handleError(error, `GET_ANON ${path}`);
    }
  }

  async post(path: string, data: any, keyName: string, headers?: Record<string, string>): Promise<any> {
    try {
      const config = this.getConfig(keyName);
      const fullUrl = config.url + path;
      console.log("POST request to:", fullUrl);
      return await this.request(fullUrl, { method: "POST", headers: { Accept: JSON_ACCEPT, "Content-Type": "application/json", ...headers }, body: JSON.stringify(data) });
    } catch (error) {
      this.handleError(error, `POST ${path}`);
    }
  }
}

export const ApiHelper = new ApiHelperClass();
