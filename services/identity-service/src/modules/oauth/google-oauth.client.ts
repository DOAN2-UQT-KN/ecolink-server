import { OAuth2Client, TokenPayload } from "google-auth-library";
import { GoogleOauthConfig } from "./google-oauth.config";

/**
 * Google returns a signed ID token straight to the browser. It is checked with Google's
 * public keys, so no client secret is needed.
 */
export class GoogleOauthClient {
  private readonly verifier = new OAuth2Client();

  constructor(private readonly config: GoogleOauthConfig) {}

  getAuthorizationUrl(state: string): string {
    const url = new URL(this.config.authorizationEndpoint);
    url.searchParams.set("client_id", this.config.clientId);
    url.searchParams.set("redirect_uri", this.config.redirectUri);
    url.searchParams.set("response_type", "id_token");
    url.searchParams.set("scope", this.config.scope.join(" "));
    url.searchParams.set("prompt", "select_account");
    url.searchParams.set("state", state);
    url.searchParams.set("nonce", state);
    return url.toString();
  }

  async verifyIdToken(idToken: string, nonce: string): Promise<TokenPayload> {
    // Without an audience the library would accept tokens issued to any other app.
    if (!this.config.clientId) {
      throw new Error("GOOGLE_OAUTH_CLIENT_ID is not set");
    }
    const ticket = await this.verifier.verifyIdToken({
      idToken,
      audience: this.config.clientId,
    });
    const payload = ticket.getPayload();
    if (!payload || payload.nonce !== nonce) {
      throw new Error("Google ID token does not belong to this sign-in");
    }
    return payload;
  }
}
