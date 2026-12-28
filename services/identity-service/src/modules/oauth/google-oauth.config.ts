export const OAUTH_PROVIDER = {
  GOOGLE: "GOOGLE",
} as const;

export interface GoogleOauthConfig {
  readonly provider: typeof OAUTH_PROVIDER.GOOGLE;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly authorizationEndpoint: string;
  readonly scope: string[];
}
