import * as crypto from 'crypto';

export interface NetSuiteConfig {
  accountId: string;
  consumerKey: string;
  consumerSecret: string;
  tokenId: string;
  tokenSecret: string;
  baseUrl?: string;
}

export class NetSuiteClient {
  private config: NetSuiteConfig;
  private baseUrl: string;

  constructor(config?: Partial<NetSuiteConfig>) {
    const accountId = config?.accountId || process.env.NS_ACCOUNT_ID || '';
    this.config = {
      accountId,
      consumerKey: config?.consumerKey || process.env.NS_CONSUMER_KEY || '',
      consumerSecret: config?.consumerSecret || process.env.NS_CONSUMER_SECRET || '',
      tokenId: config?.tokenId || process.env.NS_TOKEN_ID || '',
      tokenSecret: config?.tokenSecret || process.env.NS_TOKEN_SECRET || '',
      baseUrl: config?.baseUrl || process.env.NS_BASE_URL || '',
    };

    if (!accountId || !this.config.consumerKey || !this.config.consumerSecret ||
        !this.config.tokenId || !this.config.tokenSecret) {
      throw new Error(
        'Missing NetSuite credentials. Please set NS_ACCOUNT_ID, NS_CONSUMER_KEY, ' +
        'NS_CONSUMER_SECRET, NS_TOKEN_ID, NS_TOKEN_SECRET environment variables.'
      );
    }

    this.baseUrl = this.config.baseUrl || `https://${accountId}.suitetalk.api.netsuite.com`;
  }

  /** Public accessor for the base URL (used by tool handlers to build record URLs) */
  getBaseUrl(): string {
    return this.baseUrl;
  }

  private percentEncode(str: string): string {
    return encodeURIComponent(str)
      .replace(/!/g, '%21')
      .replace(/\*/g, '%2A')
      .replace(/\(/g, '%28')
      .replace(/\)/g, '%29')
      .replace(/'/g, '%27');
  }

  private generateNonce(): string {
    return crypto.randomBytes(16).toString('hex');
  }

  private buildOAuthHeader(
    method: string,
    url: string,
    queryParams: Record<string, string> = {}
  ): string {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const nonce = this.generateNonce();

    const oauthParams: Record<string, string> = {
      oauth_consumer_key: this.config.consumerKey,
      oauth_token: this.config.tokenId,
      oauth_signature_method: 'HMAC-SHA256',
      oauth_timestamp: timestamp,
      oauth_nonce: nonce,
      oauth_version: '1.0',
    };

    const allParams: Record<string, string> = { ...oauthParams, ...queryParams };

    const sortedParamStr = Object.keys(allParams)
      .sort()
      .map((key) => `${this.percentEncode(key)}=${this.percentEncode(allParams[key])}`)
      .join('&');

    const baseUrl = url.split('?')[0];
    const signatureBase = `${method.toUpperCase()}&${this.percentEncode(baseUrl)}&${this.percentEncode(sortedParamStr)}`;

    const signingKey = `${this.percentEncode(this.config.consumerSecret)}&${this.percentEncode(this.config.tokenSecret)}`;
    const signature = crypto
      .createHmac('sha256', signingKey)
      .update(signatureBase)
      .digest('base64');

    const headerParts = [
      `realm="${this.config.accountId}"`,
      ...Object.entries(oauthParams).map(([k, v]) => `${k}="${this.percentEncode(v)}"`),
      `oauth_signature="${this.percentEncode(signature)}"`,
    ];

    return `OAuth ${headerParts.join(',')}`;
  }

  private async request<T = any>(
    method: string,
    path: string,
    body?: any,
    queryParams?: Record<string, string>
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const authHeader = this.buildOAuthHeader(method, url, queryParams);

    const fullUrl = queryParams && Object.keys(queryParams).length > 0
      ? `${url}?${Object.entries(queryParams).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`
      : url;

    const headers: Record<string, string> = {
      Authorization: authHeader,
      'Content-Type': 'application/json',
      Prefer: 'transient',
    };

    const options: RequestInit = {
      method,
      headers,
    };

    if (body !== undefined) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(fullUrl, options);

    if (!response.ok) {
      const errorText = await response.text();
      let errorMessage = `NetSuite API error ${response.status}`;
      try {
        const errorJson = JSON.parse(errorText);
        if (errorJson['o:errorDetail']) {
          errorMessage += `: ${errorJson['o:errorDetail']}`;
        } else if (errorJson.detail) {
          errorMessage += `: ${errorJson.detail}`;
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
