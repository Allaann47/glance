
import { useEffect, useRef, useState } from 'preact/hooks';
import { TopControls } from './TopControls';

interface SportsTeam {
  name: string;
  abbreviation?: string;
  logo?: string;
  score?: string;
}

interface SportsEvent {
  id: string;
  name: string;
  shortName?: string;
  startTime: string;
  status: string;
  statusDetail?: string;
  home: SportsTeam;
  away: SportsTeam;
}

interface SportsLeague {
  id: string;
  name: string;
  events: SportsEvent[];
  isFallback?: boolean;
  displayDate?: string;
}

interface SportsResponse {
  date: string;
  fetchedAt: string;
  leagues: SportsLeague[];
}

interface SportsDashboardProps {
  isActive: boolean;
  preload?: boolean;
  nowMs: number;
  isRefreshing: boolean;
  onRefresh: () => void;
  onUnauthorized?: () => void;
}

export var SPORTS_STORAGE_KEY = 'glance:lastSports:v1';
var SPORTS_POLL_MS = 60 * 1000;

function readCachedSports(): SportsResponse | null {
  try {
    var raw = localStorage.getItem(SPORTS_STORAGE_KEY);
    if (!raw) return null;
    var parsed = JSON.parse(raw) as SportsResponse;
    return parsed && Array.isArray(parsed.leagues) ? parsed : null;
  } catch (_err) {
    return null;
  }
}

function writeCachedSports(data: SportsResponse): void {
  try {
    localStorage.setItem(SPORTS_STORAGE_KEY, JSON.stringify(data));
  } catch (_err) {
    // Ignore storage errors.
  }
}

function formatGameTime(value: string): string {
  var date = new Date(value);
  if (isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDate(value: string): string {
  var date = new Date(value + 'T12:00:00');
  if (isNaN(date.getTime())) return value;
  return date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function isLive(status: string): boolean {
  var value = (status || '').toLowerCase();
  return value === 'in' || value === 'live' || value === 'in_progress';
}

function isFinal(status: string): boolean {
  var value = (status || '').toLowerCase();
  return value === 'post' || value === 'final' || value === 'completed';
}

function TeamRow(props: {
  team: SportsTeam;
  score?: string;
  winner?: boolean;
}) {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: '12px',
      minWidth: 0,
      flex: '1',
    }}>
      {props.team.logo ? (
        <img
          src={props.team.logo}
          alt=""
          style={{
            width: '30px',
            height: '30px',
            objectFit: 'contain',
            flexShrink: 0,
          }}
        />
      ) : (
        <div style={{
          width: '30px',
          height: '30px',
          borderRadius: '50%',
          background: 'rgba(255,255,255,.09)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '10px',
          fontWeight: 700,
          flexShrink: 0,
        }}>
          {(props.team.abbreviation || props.team.name || '?').slice(0, 3)}
        </div>
      )}
      <span style={{
        fontSize: 'clamp(13px, 1.5vw, 18px)',
        fontWeight: props.winner ? 800 : 600,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        opacity: props.winner === false ? 0.65 : 1,
      }}>
        {props.team.name}
      </span>
      <span style={{
        marginLeft: 'auto',
        fontSize: 'clamp(17px, 2vw, 24px)',
        fontWeight: 800,
        fontVariantNumeric: 'tabular-nums',
      }}>
        {props.score ?? ''}
      </span>
    </div>
  );
}

function GameCard(props: { game: SportsEvent }) {
  var game = props.game;
  var live = isLive(game.status);
  var final = isFinal(game.status);
  var homeScore = Number(game.home.score);
  var awayScore = Number(game.away.score);
  var hasScores =
    game.home.score !== undefined && game.away.score !== undefined;
  var homeWinner =
    final && hasScores ? homeScore > awayScore : undefined;
  var awayWinner =
    final && hasScores ? awayScore > homeScore : undefined;

  return (
    <article style={{
      background: 'rgba(255,255,255,.045)',
      border: '1px solid rgba(255,255,255,.09)',
      borderRadius: '12px',
      padding: '13px 16px',
      minWidth: 0,
    }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '10px',
        marginBottom: '10px',
      }}>
        <span style={{
          fontSize: '11px',
          letterSpacing: '.08em',
          textTransform: 'uppercase',
          color: 'rgba(231,220,199,.7)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}>
          {game.shortName || game.name}
        </span>
        <span style={{
          fontSize: '11px',
          fontWeight: 800,
          color: live ? '#f28b78' : final ? '#aaa39a' : '#d3b77d',
          whiteSpace: 'nowrap',
        }}>
          {live ? '● LIVE' : final ? 'FINAL' : formatGameTime(game.startTime)}
        </span>
      </div>

      <div style={{ display: 'grid', gap: '9px' }}>
        <TeamRow
          team={game.away}
          score={game.away.score}
          winner={awayWinner}
        />
        <TeamRow
          team={game.home}
          score={game.home.score}
          winner={homeWinner}
        />
      </div>

      {game.statusDetail ? (
        <div style={{
          marginTop: '9px',
          fontSize: '11px',
          color: 'rgba(220,230,245,.58)',
        }}>
          {game.statusDetail}
        </div>
      ) : null}
    </article>
  );
}

export function SportsDashboard(props: SportsDashboardProps) {
  var _data = useState<SportsResponse | null>(function () {
    return readCachedSports();
  });
  var data = _data[0];
  var setData = _data[1];

  var _error = useState<string | null>(null);
  var error = _error[0];
  var setError = _error[1];
  var _category = useState<string>('All');
  var selectedCategory = _category[0];
  var setSelectedCategory = _category[1];

  var lastFetchMsRef = useRef<number>(0);
  var preloadedRef = useRef<boolean>(false);

  function fetchSports() {
    return fetch('/api/sports', {
      cache: 'no-cache',
      credentials: 'same-origin',
    })
      .then(function (response) {
        if (response.status === 401) {
          if (props.onUnauthorized) props.onUnauthorized();
          return null;
        }
        if (!response.ok) {
          throw new Error('HTTP ' + String(response.status));
        }
        return response.json() as Promise<SportsResponse>;
      })
      .then(function (json) {
        if (!json) return null;
        setData(json);
        setError(null);
        lastFetchMsRef.current = Date.now();
        writeCachedSports(json);
        return json;
      })
      .catch(function (err) {
        setError(err && err.message ? String(err.message) : 'Network error');
        return null;
      });
  }

  useEffect(function () {
    if (!props.preload || props.isActive || preloadedRef.current) return;
    preloadedRef.current = true;
    fetchSports();
  }, [props.preload, props.isActive]);

  useEffect(function () {
    if (!props.isActive) return;

    var cancelled = false;
    var timer: number | null = null;

    function scheduleNext() {
      if (cancelled) return;
      timer = window.setTimeout(function () {
        fetchSports().then(scheduleNext);
      }, SPORTS_POLL_MS);
    }

    if (
      lastFetchMsRef.current > 0 &&
      Date.now() - lastFetchMsRef.current < SPORTS_POLL_MS
    ) {
      scheduleNext();
    } else {
      fetchSports().then(scheduleNext);
    }

    return function () {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [props.isActive]);

  var leagues = data ? data.leagues : [];
  function categoryForLeague(id: string): string {
    if (id === 'nfl' || id === 'ncaa-football') return 'Football';
    if (id === 'nba' || id === 'wnba' || id === 'ncaa-basketball') return 'Basketball';
    if (id === 'bundesliga' || id === 'premier-league' || id === 'la-liga' || id === 'champions-league' || id === 'world-cup') return 'Soccer';
    return 'Other';
  }
  var visibleLeagues = selectedCategory === 'All'
    ? leagues
    : leagues.filter(function (league) { return categoryForLeague(league.id) === selectedCategory; });

  return (
    <div style={{
      position: 'relative',
      width: '100%',
      height: '100%',
      overflow: 'hidden',
      color: '#f4f7fc',
      background: '#171717',
    }}>
      <div style={{
        position: 'absolute',
        inset: 0,
        background:
          'radial-gradient(ellipse at 50% 0%, rgba(201,173,120,.16), transparent 65%)',
        pointerEvents: 'none',
      }} />

      <main class="dashboard-content" style={{
        position: 'relative',
        zIndex: 1,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        padding: 'clamp(20px, 3vw, 42px)',
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}>
        <header style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          marginBottom: '22px',
        }}>
          <div>
            <h1 style={{
              fontSize: 'clamp(25px, 3vw, 38px)',
              fontWeight: 800,
              margin: 0,
            }}>
              Sports
            </h1>
            <div style={{
              color: 'rgba(220,230,245,.6)',
              fontSize: '12px',
              marginTop: '5px',
            }}>
              NFL · NBA · MLB · Bundesliga · La Liga + more
            </div>
          </div>
          <TopControls
            isRefreshing={props.isRefreshing}
            showAnim={false}
            showUnits={false}
            onRefresh={props.onRefresh}
          />
        </header>

        {leagues.length === 0 ? (
          <div style={{
            margin: 'auto',
            textAlign: 'center',
            color: 'rgba(220,230,245,.65)',
          }}>
            {error ? 'Sports data unavailable · ' + error : 'Loading scores…'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, gap: '14px' }}>
            <nav aria-label="Sports categories" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', flexShrink: 0 }}>
              {['All', 'Football', 'Basketball', 'Soccer', 'Other'].map(function (category) {
                return <button type="button" key={category} onClick={function () { setSelectedCategory(category); }} style={{
                  border: selectedCategory === category ? '1px solid #c9ad78' : '1px solid rgba(255,255,255,.13)',
                  background: selectedCategory === category ? 'rgba(201,173,120,.16)' : 'rgba(255,255,255,.04)',
                  color: selectedCategory === category ? '#e7d2a7' : 'rgba(238,234,225,.7)',
                  borderRadius: '999px', padding: '7px 14px', fontSize: '12px', fontWeight: 700,
                }}>{category}</button>;
              })}
            </nav>
            <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gridAutoRows: 'minmax(170px, auto)',
            gap: 'clamp(12px, 1.6vw, 22px)',
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            paddingRight: '4px',
          }}>
            {visibleLeagues.map(function (league) {
              return (
                <section
                  key={league.id}
                  style={{
                    minWidth: 0,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                    overflow: 'hidden',
                  }}
                >
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    borderBottom: '1px solid rgba(255,255,255,.15)',
                    paddingBottom: '10px',
                  }}>
                    <h2 style={{
                      fontSize: 'clamp(15px, 1.8vw, 22px)',
                      margin: 0,
                      fontWeight: 800,
                    }}>
                      {league.name}
                    </h2>
                    {league.isFallback ? (
                      <span style={{
                        fontSize: '10px',
                        color: '#d3b77d',
                        whiteSpace: 'nowrap',
                      }}>
                        NEXT GAMES
                      </span>
                    ) : null}
                  </div>

                  {league.displayDate ? (
                    <div style={{
                      fontSize: '11px',
                      color: 'rgba(220,230,245,.55)',
                    }}>
                      {formatDate(league.displayDate)}
                    </div>
                  ) : null}

                  <div style={{
                    display: 'grid',
                    gap: '10px',
                    overflowY: 'auto',
                    minHeight: 0,
                    paddingRight: '3px',
                  }}>
                    {league.events.length === 0 ? (
                      <div style={{
                        color: 'rgba(220,230,245,.55)',
                        fontSize: '13px',
                        padding: '12px 0',
                      }}>
                        No upcoming games found.
                      </div>
                    ) : (
                      league.events.map(function (game) {
                        return <GameCard key={game.id} game={game} />;
                      })
                    )}
                  </div>
                </section>
              );
            })}
            </div>
          </div>
        )}

        <footer style={{
          marginTop: '14px',
          fontSize: '10px',
          color: 'rgba(220,230,245,.4)',
          textAlign: 'right',
        }}>
          {data && data.fetchedAt
            ? 'Updated ' + new Date(data.fetchedAt).toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
              })
            : ''}
        </footer>
      </main>
    </div>
  );
}
