import { GoogleOauthConfig, OAUTH_PROVIDER } from "./google-oauth.config";

export class GoogleOauthFactory {
  static createConfig(): GoogleOauthConfig {
    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID || "";
    const redirectUri =
      process.env.GOOGLE_OAUTH_REDIRECT_URI ||
      "http://localhost:4000/auth/oauth/google/callback";

    return {
      provider: OAUTH_PROVIDER.GOOGLE,
      clientId,
      redirectUri,
      authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
      scope: ["openid", "email", "profile"],
    };
  }
}
