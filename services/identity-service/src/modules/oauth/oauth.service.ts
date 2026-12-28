export interface OAuthService<TCallbackResult> {
  getAuthorizationUrl(state: string): string;
  handleCallback(idToken: string, nonce: string): Promise<TCallbackResult>;
}
