import * as crypto from 'crypto';

export interface NetSuiteConfig {
  accountId: string;
  // OAuth 2.0 凭据
  clientId?: string;
  clientSecret?: string;
  // 向后兼容：OAuth 1.0a TBA 凭据
  consumerKey?: string;
  consumerSecret?: string;
  tokenId?: string;
  tokenSecret?: string;
  // 可选：直接指定 Bearer Token（用户自己生成好的）
  accessToken?: string;
  baseUrl?: string;
}

export class NetSuiteClient {
  private config: NetSuiteConfig;
  private baseUrl: string;
  private cachedToken: { token: string; expiresAt: number } | null = null;

  constructor(config?: Partial<NetSuiteConfig>) {
    const accountId = config?.accountId || process.env.NS_ACCOUNT_ID || '';
    this.config = {
      accountId,
      clientId: config?.clientId || process.env.NS_CLIENT_ID || '',
      clientSecret: config?.clientSecret || process.env.NS_CLIENT_SECRET || '',
      consumerKey: config?.consumerKey || process.env.NS_CONSUMER_KEY || '',
      consumerSecret: config?.consumerSecret || process.env.NS_CONSUMER_SECRET || '',
      tokenId: config?.tokenId || process.env.NS_TOKEN_ID || '',
      tokenSecret: config?.tokenSecret || process.env.NS_TOKEN_SECRET || '',
      accessToken: config?.accessToken || process.env.NS_ACCESS_TOKEN || '',
      baseUrl: config?.baseUrl || process.env.NS_BASE_URL || '',
    };

    const hasOAuth2 =
      (this.config.clientId && this.config.clientSecret) || this.config.accessToken;
    const hasOAuth1 =
      this.config.consumerKey &&
      this.config.consumerSecret &&
      this.config.tokenId &&
      this.config.tokenSecret;

    if (!accountId || (!hasOAuth2 && !hasOAuth1)) {
      throw new Error(
        'Missing NetSuite credentials. Provide either:\n' +
        '  OAuth 2.0: NS_CLIENT_ID + NS_CLIENT_SECRET (or NS_ACCESS_TOKEN)\n' +
        '  OAuth 1.0a: NS_CONSUMER_KEY + NS_CONSUMER_SECRET + NS_TOKEN_ID + NS_TOKEN_SECRET\n' +
        'And always: NS_ACCOUNT_ID'
      );
    }

    this.baseUrl = this.config.baseUrl || `https://${accountId}.suitetalk.api.netsuite.com`;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  private async getAccessToken(): Promise<string> {
    // 1. 直接提供的 token
    if (this.config.accessToken) {
      return this.config.accessToken;
    }

    // 2. 缓存未过期
    if (this.cachedToken && Date.now() < this.cachedToken.expiresAt - 60_000) {
      return this.cachedToken.token;
    }

    // 3. Client Credentials Flow
    // NetSuite OAuth 2.0 token endpoint:
    //   https://{accountId}.suitetalk.api.netsuite.com/services/oauth2/v1/token
    if (this.config.clientId && this.config.clientSecret) {
      const tokenUrl = `${this.baseUrl}/services/oauth2/v1/token`;
      const basicAuth = Buffer.from(
        `${this.config.clientId}:${this.config.clientSecret}`
      ).toString('base64');

      // NetSuite 要求 scope 参数指向当前账户的 REST API scope
      const scope = `rest_apis`;

      const response = await fetch(tokenUrl, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Cache-Control': 'no-cache',
        },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          scope,
        }).toString(),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `OAuth 2.0 token request failed: ${response.status} ${errorText}\n` +
          `URL: ${tokenUrl}\n` +
          `Hint: Make sure NS_ACCOUNT_ID is correct (try with/without -sb1 suffix for sandbox) ` +
          `and NS_CLIENT_ID/NS_CLIENT_SECRET match an OAuth 2.0 integration (not TBA).`
        );
      }

      const data = (await response.json()) as {
        access_token: string;
        expires_in: number;
        token_type: string;
      };

      this.cachedToken = {
        token: data.access_token,
        expiresAt: Date.now() + data.expires_in * 1000,
      };
      return data.access_token;
    }

    // 4. 回退到 OAuth 1.0a（旧的）
    throw new Error('No valid OAuth 2.0 credentials configured');
  }

  private async request<T = any>(
    method: string,
    path: string,
    body?: any,
    queryParams?: Record<string, string>
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const accessToken = await this.getAccessToken();

    const fullUrl = queryParams && Object.keys(queryParams).length > 0
      ? `${url}?${Object.entries(queryParams).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`
      : url;

    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Prefer: 'transient',
    };

    const options: RequestInit = { method, headers };
    if (body !== undefined) options.body = JSON.stringify(body);

    const response = await fetch(fullUrl, options);

    if (!response.ok) {
      const errorText = await response.text();
      let errorMessage = `NetSuite API error ${response.status}`;
      try {
        const errorJson = JSON.parse(errorText);
        if (errorJson['o:errorDetails']) {
          errorMessage += `: ${JSON.stringify(errorJson['o:errorDetails'])}`;
        } else if (errorJson.title) {
          errorMessage += `: ${errorJson.title}`;
        }
      } catch {
        if (errorText) errorMessage += `: ${errorText.substring(0, 500)}`;
      }
      throw new Error(errorMessage);
    }

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      return response.json() as Promise<T>;
    }
    return response.text() as unknown as Promise<T>;
  }

  async get<T = any>(path: string, queryParams?: Record<string, string>): Promise<T> {
    return this.request<T>('GET', path, undefined, queryParams);
  }

  async post<T = any>(path: string, body?: any, queryParams?: Record<string, string>): Promise<T> {
    return this.request<T>('POST', path, body, queryParams);
  }

  async patch<T = any>(path: string, body: any, queryParams?: Record<string, string>): Promise<T> {
    return this.request<T>('PATCH', path, body, queryParams);
  }

  async put<T = any>(path: string, body: any, queryParams?: Record<string, string>): Promise<T> {
    return this.request<T>('PUT', path, body, queryParams);
  }

  async delete<T = any>(path: string, queryParams?: Record<string, string>): Promise<T> {
    return this.request<T>('DELETE', path, undefined, queryParams);
  }

  async ping(): Promise<boolean> {
    try {
      await this.get('/services/rest/record/v1/subsidiary?limit=1');
      return true;
    } catch {
      return false;
    }
  }
}
