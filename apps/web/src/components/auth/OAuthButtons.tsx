'use client';

import { GoogleSignInButton } from './GoogleSignInButton';

// Only Google has a real, verified sign-in flow (see google-oauth.service.ts
// on the backend). Microsoft / GitHub / Apple / LinkedIn used to go through a
// client-trusted mock — an auth-bypass hole, not a working feature — and were
// then shown as permanently disabled "Soon" buttons. They are no longer
// rendered at all; add a provider here only together with a real backend
// integration (OAUTH_PROVIDER_META in ./OAuthIcons still has their icons).
export function OAuthButtons({
  onGoogleCredential,
  disabled,
}: {
  onGoogleCredential: (idToken: string) => void;
  disabled?: boolean;
  /** Kept for call-site compatibility; the Google button supplies its own label. */
  label?: string;
}) {
  return (
    <div className="oauth-grid">
      <GoogleSignInButton onCredential={onGoogleCredential} disabled={disabled} />
    </div>
  );
}
