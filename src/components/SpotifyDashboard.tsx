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
  uri: string;
  id: string;
  artists: { name: string }[];
  album: { images?: { url: string }[] };
  duration_ms?: number;
}
interface SpotifyPlaylist {
  id: string;
  name: string;
  uri: string;
  images?: { url: string }[];
  tracks?: { total: number };
  owner?: { display_name?: string };
}
interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  is_active: boolean;
  is_restricted: boolean;
  volume_percent?: number | null;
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
  seek(position: number): Promise<void>;
  setVolume(volume: number): Promise<void>;
  setShuffle(state: boolean): Promise<void>;
  setRepeatMode(mode: 'off' | 'track' | 'context'): Promise<void>;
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

async function spotifyRequest<T>(path: string, init?: RequestInit): Promise<T> {
  var token = await getSpotifyAccessToken();
  var response = await fetch('https://api.spotify.com/v1' + path, {
    ...init,
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      ...(init && init.headers ? init.headers : {}),
    },
  });
  if (!response.ok) {
    var message = 'Spotify request failed (' + response.status + ').';
    try {
      var body = await response.json();
      if (body.error && body.error.message) message = body.error.message;
    } catch (_err) {}
    throw new Error(message);
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

function imageFor(item: { images?: { url: string }[]; album?: { images?: { url: string }[] } }): string {
  var images = item.images || (item.album && item.album.images) || [];
  return images.length ? images[0].url : '';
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
  var [volume, setVolume] = useState<number>(70);
  var [shuffle, setShuffle] = useState<boolean>(false);
  var [repeat, setRepeat] = useState<'off' | 'track' | 'context'>('off');
  var [devices, setDevices] = useState<SpotifyDevice[]>([]);
  var [devicesLoading, setDevicesLoading] = useState<boolean>(false);
  var [transferringDevice, setTransferringDevice] = useState<string>('');
  var [tab, setTab] = useState<'playing' | 'search' | 'library'>('playing');
  var [query, setQuery] = useState<string>('');
  var [searching, setSearching] = useState<boolean>(false);
  var [searchResults, setSearchResults] = useState<SpotifyTrack[]>([]);
  var [playlistSearchResults, setPlaylistSearchResults] = useState<SpotifyPlaylist[]>([]);
  var [searchType, setSearchType] = useState<'track' | 'playlist'>('track');
  var [playlists, setPlaylists] = useState<SpotifyPlaylist[]>([]);
  var [loadingPlaylists, setLoadingPlaylists] = useState<boolean>(false);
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
    return function () { cancelled = true; };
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
          volume: volume / 100,
          getOAuthToken: function (callback) {
            getSpotifyAccessToken().then(callback).catch(function (err) {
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
          if (!cancelled) { setReady(false); setError('The iPad player went offline. Keep this tab open and reconnect.'); }
        });
        player.addListener('initialization_error', function (data: { message: string }) {
          if (!cancelled) { setConnecting(false); setError('This browser cannot initialize Spotify playback: ' + data.message); }
        });
        player.addListener('authentication_error', function (data: { message: string }) {
          if (!cancelled) { setConnecting(false); setError('Spotify authentication error: ' + data.message); }
        });
        player.addListener('account_error', function () {
          if (!cancelled) { setConnecting(false); setError('Spotify Premium is required for playback on this device.'); }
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
          if (!ok && !cancelled) { setConnecting(false); setError('Spotify could not connect this iPad as a playback device.'); }
        });
      })
      .catch(function (err) {
        if (!cancelled) { setConnecting(false); setError(err instanceof Error ? err.message : 'Unable to start Spotify.'); }
      });
    return function () {
      cancelled = true;
      if (playerRef.current) { playerRef.current.disconnect(); playerRef.current = null; }
    };
  }, [connected]);

  useEffect(function () {
    if (!connected) return;
    var cancelled = false;
    setLoadingPlaylists(true);
    spotifyRequest<{ items: SpotifyPlaylist[] }>('/me/playlists?limit=50')
      .then(function (data) { if (!cancelled) setPlaylists(data.items || []); })
      .catch(function (err) { if (!cancelled) setError('Could not load playlists: ' + (err instanceof Error ? err.message : 'Spotify error')); })
      .then(function () { if (!cancelled) setLoadingPlaylists(false); });
    return function () { cancelled = true; };
  }, [connected]);

  useEffect(function () {
    if (!props.isActive && playerRef.current) playerRef.current.pause().catch(function () {});
  }, [props.isActive]);

  function loadDevices() {
    if (!connected) return;
    setDevicesLoading(true);
    spotifyRequest<{ devices: SpotifyDevice[] }>('/me/player/devices')
      .then(function (data) {
        setDevices(data.devices || []);
      })
      .catch(function (err) {
        setError('Could not load Spotify devices: ' + (err instanceof Error ? err.message : 'Spotify error'));
      })
      .then(function () { setDevicesLoading(false); });
  }

  function transferToDevice(device: SpotifyDevice) {
    if (!device.id || device.is_restricted) return;
    setTransferringDevice(device.id);
    spotifyRequest<void>('/me/player', {
      method: 'PUT',
      body: JSON.stringify({ device_ids: [device.id], play: true }),
    }).then(function () {
      setDevices(function (current) {
        return current.map(function (item) {
          return { ...item, is_active: item.id === device.id };
        });
      });
      setError('');
    }).catch(function (err) {
      setError('Could not connect to ' + device.name + ': ' + (err instanceof Error ? err.message : 'Spotify error'));
    }).then(function () { setTransferringDevice(''); });
  }

  useEffect(function () {
    if (connected && tab === 'playing') loadDevices();
  }, [connected, tab]);

  function disconnectSpotify() {
    if (playerRef.current) playerRef.current.disconnect();
    playerRef.current = null;
    deviceIdRef.current = '';
    clearSpotifyTokens();
    setConnected(false); setReady(false); setTrack(null); setPlaylists([]); setDevices([]);
    setError('Spotify disconnected.');
  }

  function activateAndToggle() {
    const player = playerRef.current;
    if (!player) return;
    player.activateElement().then(function () { return player.togglePlay(); })
      .catch(function (err) { setError(err instanceof Error ? err.message : 'Could not change playback.'); });
  }

  function runPlayerAction(action: () => Promise<void>) {
    action().catch(function (err) { setError(err instanceof Error ? err.message : 'Spotify could not complete that action.'); });
  }

  function seekTo(value: number) {
    setPosition(value);
    if (playerRef.current) runPlayerAction(function () { return playerRef.current!.seek(value); });
  }

  function updateVolume(value: number) {
    setVolume(value);
    if (playerRef.current) runPlayerAction(function () { return playerRef.current!.setVolume(value / 100); });
  }

  function searchSpotify(event: Event) {
    event.preventDefault();
    if (!query.trim()) return;
    setSearching(true); setError('');
    var endpoint = '/search?type=' + searchType + '&limit=10&q=' + encodeURIComponent(query.trim());
    spotifyRequest<{ tracks?: { items: SpotifyTrack[] }; playlists?: { items: SpotifyPlaylist[] } }>(endpoint)
      .then(function (data) {
        if (searchType === 'track') {
          setSearchResults(data.tracks ? data.tracks.items : []);
          setPlaylistSearchResults([]);
        } else {
          setPlaylistSearchResults(data.playlists ? data.playlists.items.filter(function (item) { return Boolean(item && item.id && item.uri); }) : []);
          setSearchResults([]);
        }
      })
      .catch(function (err) { setError('Search failed: ' + (err instanceof Error ? err.message : 'Spotify error')); })
      .then(function () { setSearching(false); });
  }

  function playTrack(uri: string) {
    if (!deviceIdRef.current) { setError('Wait for Glance on iPad to become ready before playing a selection.'); return; }
    spotifyRequest<void>('/me/player/play?device_id=' + encodeURIComponent(deviceIdRef.current), {
      method: 'PUT', body: JSON.stringify({ uris: [uri] }),
    }).then(function () { setTab('playing'); setError(''); })
      .catch(function (err) { setError('Could not start that track: ' + (err instanceof Error ? err.message : 'Spotify error')); });
  }

  function playPlaylist(playlist: SpotifyPlaylist) {
    if (!deviceIdRef.current) { setError('Wait for Glance on iPad to become ready before playing a playlist.'); return; }
    spotifyRequest<void>('/me/player/play?device_id=' + encodeURIComponent(deviceIdRef.current), {
      method: 'PUT', body: JSON.stringify({ context_uri: playlist.uri }),
    }).then(function () { setTab('playing'); setError(''); })
      .catch(function (err) { setError('Could not play this playlist: ' + (err instanceof Error ? err.message : 'Spotify error')); });
  }

  function formatTime(ms: number): string {
    var total = Math.floor(ms / 1000);
    return String(Math.floor(total / 60)) + ':' + ('0' + String(total % 60)).slice(-2);
  }

  var cover = track ? imageFor(track) : '';

  return (
    <section class="carousel-slide spotify-slide" aria-label="Spotify player">
      <div class="spotify-panel">
        <div class="spotify-heading">
          <div><div class="spotify-kicker">GLANCE AUDIO</div><h1>Spotify</h1></div>
          {connected ? <button type="button" class="spotify-text-button" onClick={disconnectSpotify}>Disconnect</button> : null}
        </div>
        {!connected ? (
          <div class="spotify-connect-card">
            <p>Connect Spotify Premium to use this iPad as a Spotify Connect speaker.</p>
            <button type="button" class="spotify-primary" onClick={function () {
              setError('');
              beginSpotifyAuthorization().catch(function (err) { setError(err instanceof Error ? err.message : 'Could not start Spotify sign-in.'); });
            }}>Connect Spotify</button>
          </div>
        ) : (
          <div class="spotify-app">
            <nav class="spotify-tabs" aria-label="Spotify sections">
              <button class={tab === 'playing' ? 'active' : ''} onClick={function () { setTab('playing'); }}>Now Playing</button>
              <button class={tab === 'search' ? 'active' : ''} onClick={function () { setTab('search'); }}>Search</button>
              <button class={tab === 'library' ? 'active' : ''} onClick={function () { setTab('library'); }}>Your Library</button>
            </nav>
            {tab === 'playing' ? (
              <div class="spotify-player-card">
                <div class="spotify-artwork">{cover ? <img src={cover} alt="Album artwork" /> : <div class="spotify-art-placeholder">♫</div>}</div>
                <div class="spotify-track-meta">
                  <div class="spotify-track-name">{track ? track.name : 'Nothing playing yet'}</div>
                  <div class="spotify-artist-name">{track ? track.artists.map(function (artist) { return artist.name; }).join(', ') : 'Choose Glance on iPad in Spotify Connect'}</div>
                </div>
                <div class="spotify-progress">
                  <span>{formatTime(position)}</span>
                  <input aria-label="Song position" type="range" min="0" max={Math.max(duration, 1)} value={Math.min(position, duration || position)} onInput={function (event) { setPosition(Number((event.currentTarget as HTMLInputElement).value)); }} onChange={function (event) { seekTo(Number((event.currentTarget as HTMLInputElement).value)); }} disabled={!ready || !duration} />
                  <span>{formatTime(duration)}</span>
                </div>
                <div class="spotify-controls">
                  <button type="button" aria-label="Shuffle" class={shuffle ? 'selected' : ''} disabled={!ready} onClick={function () { var next = !shuffle; setShuffle(next); if (playerRef.current) runPlayerAction(function () { return playerRef.current!.setShuffle(next); }); }}>⤨</button>
                  <button type="button" aria-label="Previous track" disabled={!ready} onClick={function () { if (playerRef.current) runPlayerAction(function () { return playerRef.current!.previousTrack(); }); }}>|◀</button>
                  <button type="button" class="spotify-play" aria-label={paused ? 'Play' : 'Pause'} disabled={!ready} onClick={activateAndToggle}>{paused ? '▶' : 'Ⅱ'}</button>
                  <button type="button" aria-label="Next track" disabled={!ready} onClick={function () { if (playerRef.current) runPlayerAction(function () { return playerRef.current!.nextTrack(); }); }}>▶|</button>
                  <button type="button" aria-label="Repeat" class={repeat !== 'off' ? 'selected' : ''} disabled={!ready} onClick={function () {
                    var next: 'off' | 'track' | 'context' = repeat === 'off' ? 'context' : repeat === 'context' ? 'track' : 'off';
                    setRepeat(next); if (playerRef.current) runPlayerAction(function () { return playerRef.current!.setRepeatMode(next); });
                  }}>{repeat === 'track' ? '🔂' : '↻'}</button>
                </div>
                <div class="spotify-volume"><span>Volume</span><input aria-label="Volume" type="range" min="0" max="100" value={volume} onInput={function (event) { updateVolume(Number((event.currentTarget as HTMLInputElement).value)); }} /></div>
                <div class="spotify-device-status">{connecting ? 'Connecting to Spotify…' : ready ? 'Glance on iPad is available as a device' : 'Waiting for the Spotify player…'}</div>
                <div class="spotify-device-picker">
                  <div class="spotify-device-heading">
                    <div><strong>Connect to a device</strong><small>Choose where Spotify should play</small></div>
                    <button type="button" onClick={loadDevices} disabled={devicesLoading}>{devicesLoading ? 'Refreshing…' : 'Refresh'}</button>
                  </div>
                  {devices.length ? devices.map(function (device) {
                    return <button type="button" class={'spotify-device-option' + (device.is_active ? ' active' : '')} key={device.id} disabled={device.is_restricted || transferringDevice !== ''} onClick={function () { transferToDevice(device); }}>
                      <span class="spotify-device-icon">{device.type.toLowerCase().indexOf('speaker') >= 0 ? '🔊' : device.type.toLowerCase().indexOf('computer') >= 0 ? '💻' : device.type.toLowerCase().indexOf('phone') >= 0 ? '📱' : '♫'}</span>
                      <span class="spotify-device-label"><strong>{device.name}</strong><small>{device.is_active ? 'Currently playing here' : device.type}{device.is_restricted ? ' · Unavailable' : ''}</small></span>
                      <span class="spotify-device-action">{transferringDevice === device.id ? 'Connecting…' : device.is_active ? 'Playing' : 'Connect'}</span>
                    </button>;
                  }) : <p class="spotify-empty">{devicesLoading ? 'Finding available Spotify devices…' : 'No Spotify devices found. Open Spotify on another speaker, phone, computer, or TV, then refresh.'}</p>}
                </div>
              </div>
            ) : null}
            {tab === 'search' ? (
              <div class="spotify-library-panel">
                <div class="spotify-search-types" role="group" aria-label="Search type">
                  <button type="button" class={searchType === 'track' ? 'active' : ''} onClick={function () { setSearchType('track'); setSearchResults([]); setPlaylistSearchResults([]); }}>Songs</button>
                  <button type="button" class={searchType === 'playlist' ? 'active' : ''} onClick={function () { setSearchType('playlist'); setSearchResults([]); setPlaylistSearchResults([]); }}>Playlists</button>
                </div>
                <form class="spotify-search-form" onSubmit={searchSpotify}>
                  <input type="search" value={query} onInput={function (event) { setQuery((event.currentTarget as HTMLInputElement).value); }} placeholder={searchType === "track" ? "Songs, artists, albums…" : "Search playlists…"} aria-label="Search Spotify" />
                  <button class="spotify-primary" type="submit" disabled={searching || !query.trim()}>{searching ? 'Searching…' : 'Search'}</button>
                </form>
                <div class="spotify-results">
                  {searchResults.map(function (item) {
                    return <button type="button" class="spotify-result" key={item.id} onClick={function () { playTrack(item.uri); }}>
                      {imageFor(item) ? <img src={imageFor(item)} alt="" /> : <span class="spotify-small-art">♫</span>}
                      <span><strong>{item.name}</strong><small>{item.artists.map(function (artist) { return artist.name; }).join(', ')}</small></span>
                      <span class="spotify-result-play">▶</span>
                    </button>;
                  })}
                  {!searching && query && searchResults.length === 0 ? <p class="spotify-empty">Search for a song or artist to get started.</p> : null}
                  {playlistSearchResults.map(function (playlist) {
                    return <button type="button" class="spotify-playlist" key={playlist.id} onClick={function () { playPlaylist(playlist); }}>
                      {imageFor(playlist) ? <img src={imageFor(playlist)} alt="" /> : <span class="spotify-small-art">♫</span>}
                      <span><strong>{playlist.name}</strong><small>{playlist.tracks ? playlist.tracks.total + ' songs' : 'Playlist'}{playlist.owner && playlist.owner.display_name ? ' · ' + playlist.owner.display_name : ''}</small></span>
                      <span class="spotify-result-play">▶</span>
                    </button>;
                  })}
                  {!searching && query && searchType === 'playlist' && playlistSearchResults.length === 0 ? <p class="spotify-empty">No playlists found. Try another search.</p> : null}
                </div>
              </div>
            ) : null}
            {tab === 'library' ? (
              <div class="spotify-library-panel">
                <h2>Your playlists</h2>
                {loadingPlaylists ? <p class="spotify-empty">Loading your playlists…</p> : null}
                <div class="spotify-playlists">
                  {playlists.map(function (playlist) {
                    return <button type="button" class="spotify-playlist" key={playlist.id} onClick={function () { playPlaylist(playlist); }}>
                      {imageFor(playlist) ? <img src={imageFor(playlist)} alt="" /> : <span class="spotify-small-art">♫</span>}
                      <span><strong>{playlist.name}</strong><small>{playlist.tracks ? playlist.tracks.total + ' songs' : 'Playlist'}{playlist.owner && playlist.owner.display_name ? ' · ' + playlist.owner.display_name : ''}</small></span>
                      <span class="spotify-result-play">▶</span>
                    </button>;
                  })}
                  {!loadingPlaylists && playlists.length === 0 ? <p class="spotify-empty">No playlists were returned by Spotify.</p> : null}
                </div>
              </div>
            ) : null}
          </div>
        )}
        {error ? <p class="spotify-message" role="status">{error}</p> : null}
        <p class="spotify-footnote">Keep this dashboard open while playing. On iPad, tap Play if Safari blocks playback after a device transfer.</p>
      </div>
    </section>
  );
}
