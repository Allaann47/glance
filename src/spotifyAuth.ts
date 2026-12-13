var SPOTIFY_CLIENT_ID = '93787f07e9804d8ebac301b684c4f1ca';
var SPOTIFY_REDIRECT_URI = 'https://glance-two-liard.vercel.app/callback';
var SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
var SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
var SPOTIFY_TOKEN_KEY = 'glance:spotifyTokens:v1';
var SPOTIFY_VERIFIER_KEY = 'glance:spotifyVerifier:v1';
var SPOTIFY_STATE_KEY = 'glance:spotifyState:v1';
var SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
];

export interface SpotifyTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

interface SpotifyTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
}

function base64UrlEncode(bytes: Uint8Array): string {
  var binary = '';
  for (var i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(length: number): string {
  var values = new Uint8Array(length);
  window.crypto.getRandomValues(values);
  return base64UrlEncode(values);
}

async function createCodeChallenge(verifier: string): Promise<string> {
  var encoded = new TextEncoder().encode(verifier);
  var digest = await window.crypto.subtle.digest('SHA-256', encoded);
  return base64UrlEncode(new Uint8Array(digest));
}

function readTokens(): SpotifyTokens | null {
  try {
    var raw = window.localStorage.getItem(SPOTIFY_TOKEN_KEY);
    if (!raw) return null;
    var parsed = JSON.parse(raw) as SpotifyTokens;
    if (
      !parsed ||
      typeof parsed.accessToken !== 'string' ||
      typeof parsed.refreshToken !== 'string' ||
      typeof parsed.expiresAt !== 'number'
    ) {
      return null;
    }
    return parsed;
  } catch (_err) {
    return null;
  }
}

function saveTokens(tokens: SpotifyTokens): void {
  window.localStorage.setItem(SPOTIFY_TOKEN_KEY, JSON.stringify(tokens));
}

export function getStoredSpotifyTokens(): SpotifyTokens | null {
  return readTokens();
}

export function clearSpotifyTokens(): void {
  window.localStorage.removeItem(SPOTIFY_TOKEN_KEY);
}

export async function beginSpotifyAuthorization(): Promise<void> {
  var verifier = randomString(64);
  var state = randomString(24);
  var challenge = await createCodeChallenge(verifier);
  window.sessionStorage.setItem(SPOTIFY_VERIFIER_KEY, verifier);
  window.sessionStorage.setItem(SPOTIFY_STATE_KEY, state);

  var params = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID,
    response_type: 'code',
    redirect_uri: SPOTIFY_REDIRECT_URI,
    state: state,
    scope: SPOTIFY_SCOPES.join(' '),
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });
  window.location.assign(SPOTIFY_AUTHORIZE_URL + '?' + params.toString());
}

export async function finishSpotifyAuthorization(): Promise<boolean> {
  var url = new URL(window.location.href);
  var code = url.searchParams.get('code');
  var returnedState = url.searchParams.get('state');
  var error = url.searchParams.get('error');
  if (!code && !error) return false;

  var expectedState = window.sessionStorage.getItem(SPOTIFY_STATE_KEY);
  var verifier = window.sessionStorage.getItem(SPOTIFY_VERIFIER_KEY);
  window.sessionStorage.removeItem(SPOTIFY_STATE_KEY);
  window.sessionStorage.removeItem(SPOTIFY_VERIFIER_KEY);

  if (error) {
    throw new Error('Spotify authorization was not completed: ' + error);
  }
  if (!code || !returnedState || !expectedState || returnedState !== expectedState || !verifier) {
    throw new Error('Spotify sign-in could not be verified. Please try connecting again.');
  }

  var body = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID,
    grant_type: 'authorization_code',
    code: code,
    redirect_uri: SPOTIFY_REDIRECT_URI,
    code_verifier: verifier,
  });
  var response = await fetch(SPOTIFY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!response.ok) {
    throw new Error('Spotify token exchange failed (' + String(response.status) + ').');
  }
  var result = (await response.json()) as SpotifyTokenResponse;
  if (!result.access_token || !result.refresh_token || !result.expires_in) {
    throw new Error('Spotify returned an incomplete sign-in response.');
  }
  saveTokens({
    accessToken: result.access_token,
    refreshToken: result.refresh_token,
    expiresAt: Date.now() + result.expires_in * 1000,
  });
  window.history.replaceState({}, document.title, window.location.pathname);
  return true;
}

export async function getSpotifyAccessToken(): Promise<string> {
  var tokens = readTokens();
  if (!tokens) throw new Error('Connect your Spotify account to continue.');
  if (tokens.expiresAt > Date.now() + 60000) return tokens.accessToken;

  var body = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token: tokens.refreshToken,
  });
  var response = await fetch(SPOTIFY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!response.ok) {
    clearSpotifyTokens();
    throw new Error('Spotify session expired. Please connect your account again.');
  }
  var result = (await response.json()) as SpotifyTokenResponse;
  if (!result.access_token || !result.expires_in) {
    throw new Error('Spotify could not refresh your session.');
  }
  var refreshed: SpotifyTokens = {
    accessToken: result.access_token,
    refreshToken: result.refresh_token || tokens.refreshToken,
    expiresAt: Date.now() + result.expires_in * 1000,
  };
  saveTokens(refreshed);
  return refreshed.accessToken;
}
