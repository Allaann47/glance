import './spotify.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  beginSpotifyAuthorization,
  clearSpotifyTokens,
  finishSpotifyAuthorization,
  getSpotifyAccessToken,
  getStoredSpotifyTokens,
} from '../spotifyAuth';

interface SpotifyTrack {
  name: string;
  artists: { name: string }[];
  album: { images?: { url: string }[] };
}

interface SpotifyPlaybackState {
  paused: boolean;
  position: number;
  duration: number;
  track_window: { current_track: SpotifyTrack };
}

interface SpotifySdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(event: string, callback: (data: any) => void): boolean;
  removeListener(event: string, callback?: (data: any) => void): boolean;
  activateElement(): Promise<void>;
  pause(): Promise<void>;
  togglePlay(): Promise<void>;
  previousTrack(): Promise<void>;
  nextTrack(): Promise<void>;
}

interface SpotifySdk {
  Player: new (options: {
    name: string;
    volume: number;
    getOAuthToken: (callback: (token: string) => void) => void;
  }) => SpotifySdkPlayer;
}

declare global {
  interface Window {
    Spotify?: SpotifySdk;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

function loadSpotifySdk(): Promise<void> {
  if (window.Spotify) return Promise.resolve();
  return new Promise(function (resolve, reject) {
    var settled = false;
    var timeout = window.setTimeout(function () {
      if (!settled) {
        settled = true;
        reject(new Error('Spotify player script did not load. Check your connection or content blockers.'));
      }
    }, 15000);
    window.onSpotifyWebPlaybackSDKReady = function () {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      resolve();
    };
    var existing = document.querySelector('script[data-spotify-sdk="true"]');
    if (!existing) {
      var script = document.createElement('script');
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.async = true;
      script.setAttribute('data-spotify-sdk', 'true');
      script.onerror = function () {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        reject(new Error('Unable to load the Spotify player.'));
      };
      document.body.appendChild(script);
    }
  });
}

export function SpotifyDashboard(props: { isActive: boolean }) {
  var [connected, setConnected] = useState<boolean>(Boolean(getStoredSpotifyTokens()));
  var [ready, setReady] = useState<boolean>(false);
  var [connecting, setConnecting] = useState<boolean>(false);
  var [error, setError] = useState<string>('');
  var [track, setTrack] = useState<SpotifyTrack | null>(null);
  var [paused, setPaused] = useState<boolean>(true);
  var [position, setPosition] = useState<number>(0);
  var [duration, setDuration] = useState<number>(0);
  var playerRef = useRef<SpotifySdkPlayer | null>(null);
  var deviceIdRef = useRef<string>('');

  useEffect(function () {
    var cancelled = false;
    finishSpotifyAuthorization()
      .then(function (didFinish) {
        if (!cancelled && didFinish) {
          setConnected(true);
          setError('Spotify connected. Preparing your iPad player…');
        }
      })
      .catch(function (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Spotify sign-in failed.');
      });
    return function () {
      cancelled = true;
    };
  }, []);

  useEffect(function () {
    if (!connected || playerRef.current) return;
    var cancelled = false;
    setConnecting(true);
    loadSpotifySdk()
      .then(function () {
        if (cancelled || !window.Spotify) return;
        var player = new window.Spotify.Player({
          name: 'Glance on iPad',
          volume: 0.7,
          getOAuthToken: function (callback) {
            getSpotifyAccessToken()
              .then(callback)
              .catch(function (err) {
                if (!cancelled) setError(err instanceof Error ? err.message : 'Spotify token error.');
              });
          },
        });
        playerRef.current = player;
        player.addListener('ready', function (data: { device_id: string }) {
          deviceIdRef.current = data.device_id;
          if (!cancelled) {
            setReady(true);
            setConnecting(false);
            setError('Ready. Choose “Glance on iPad” in Spotify Connect, or start playback here.');
          }
        });
        player.addListener('not_ready', function () {
          deviceIdRef.current = '';
          if (!cancelled) {
            setReady(false);
            setError('The iPad player went offline. Keep this tab open and reconnect.');
          }
        });
        player.addListener('initialization_error', function (data: { message: string }) {
          if (!cancelled) {
            setConnecting(false);
            setError('This browser cannot initialize Spotify playback: ' + data.message);
          }
        });
        player.addListener('authentication_error', function (data: { message: string }) {
          if (!cancelled) {
            setConnecting(false);
            setError('Spotify authentication error: ' + data.message);
          }
        });
        player.addListener('account_error', function () {
          if (!cancelled) {
            setConnecting(false);
            setError('Spotify Premium is required for playback on this device.');
          }
        });
        player.addListener('playback_error', function (data: { message: string }) {
          if (!cancelled) setError('Spotify playback error: ' + data.message);
        });
        player.addListener('autoplay_failed', function () {
          if (!cancelled) setError('Tap Play to allow audio in Safari on iPad.');
        });
        player.addListener('player_state_changed', function (state: SpotifyPlaybackState | null) {
          if (!state || cancelled) return;
          setTrack(state.track_window.current_track || null);
          setPaused(state.paused);
          setPosition(state.position);
          setDuration(state.duration);
        });
        return player.connect().then(function (ok) {
          if (!ok && !cancelled) {
            setConnecting(false);
            setError('Spotify could not connect this iPad as a playback device.');
          }
        });
      })
      .catch(function (err) {
        if (!cancelled) {
          setConnecting(false);
          setError(err instanceof Error ? err.message : 'Unable to start Spotify.');
        }
      });
    return function () {
      cancelled = true;
      if (playerRef.current) {
        playerRef.current.disconnect();
        playerRef.current = null;
      }
    };
  }, [connected]);

  useEffect(function () {
    if (!props.isActive && playerRef.current) {
      playerRef.current.pause().catch(function () {});
    }
  }, [props.isActive]);

  function disconnectSpotify() {
    if (playerRef.current) playerRef.current.disconnect();
    playerRef.current = null;
    deviceIdRef.current = '';
    clearSpotifyTokens();
    setConnected(false);
    setReady(false);
    setTrack(null);
    setError('Spotify disconnected.');
  }

  function activateAndToggle() {
    const player = playerRef.current;
    if (!player) return;
    player.activateElement()
      .then(function () { return player.togglePlay(); })
      .catch(function (err) { setError(err instanceof Error ? err.message : 'Could not change playback.'); });
  }

  function runPlayerAction(action: () => Promise<void>) {
    action().catch(function (err) {
      setError(err instanceof Error ? err.message : 'Spotify could not complete that action.');
    });
  }

  function formatTime(ms: number): string {
    var total = Math.floor(ms / 1000);
    return String(Math.floor(total / 60)) + ':' + ('0' + String(total % 60)).slice(-2);
  }

  var cover = track && track.album.images && track.album.images.length
    ? track.album.images[0].url
    : '';

  return (
    <section class="carousel-slide spotify-slide" aria-label="Spotify player">
      <div class="spotify-panel">
        <div class="spotify-kicker">GLANCE AUDIO</div>
        <h1>Spotify</h1>
        {!connected ? (
          <div class="spotify-connect-card">
            <p>Connect Spotify Premium to use this iPad as a Spotify Connect speaker.</p>
            <button type="button" class="spotify-primary" onClick={function () {
              setError('');
              beginSpotifyAuthorization().catch(function (err) {
                setError(err instanceof Error ? err.message : 'Could not start Spotify sign-in.');
              });
            }}>Connect Spotify</button>
          </div>
        ) : (
          <div class="spotify-player-card">
            <div class="spotify-artwork">
              {cover ? <img src={cover} alt="Album artwork" /> : <div class="spotify-art-placeholder">♫</div>}
            </div>
            <div class="spotify-track-meta">
              <div class="spotify-track-name">{track ? track.name : 'Nothing playing yet'}</div>
              <div class="spotify-artist-name">{track ? track.artists.map(function (artist) { return artist.name; }).join(', ') : 'Choose Glance on iPad in Spotify Connect'}</div>
            </div>
            <div class="spotify-progress">
              <span>{formatTime(position)}</span>
              <div class="spotify-progress-track"><div style={{ width: duration > 0 ? String(Math.min(100, position / duration * 100)) + '%' : '0%' }} /></div>
              <span>{formatTime(duration)}</span>
            </div>
            <div class="spotify-controls">
              <button type="button" aria-label="Previous track" disabled={!ready} onClick={function () { if (playerRef.current) runPlayerAction(function () { return playerRef.current!.previousTrack(); }); }}>|◀</button>
              <button type="button" class="spotify-play" aria-label={paused ? 'Play' : 'Pause'} disabled={!ready} onClick={activateAndToggle}>{paused ? '▶' : 'Ⅱ'}</button>
              <button type="button" aria-label="Next track" disabled={!ready} onClick={function () { if (playerRef.current) runPlayerAction(function () { return playerRef.current!.nextTrack(); }); }}>▶|</button>
            </div>
            <div class="spotify-device-status">{connecting ? 'Connecting to Spotify…' : ready ? 'Glance on iPad is available as a device' : 'Waiting for the Spotify player…'}</div>
            <button type="button" class="spotify-text-button" onClick={disconnectSpotify}>Disconnect Spotify</button>
          </div>
        )}
        {error ? <p class="spotify-message" role="status">{error}</p> : null}
        <p class="spotify-footnote">Keep this dashboard open while playing. On iPad, tap Play if Safari blocks playback after a device transfer.</p>
      </div>
    </section>
  );
}
