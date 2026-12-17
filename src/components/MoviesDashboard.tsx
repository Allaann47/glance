import { useEffect, useMemo, useState } from 'preact/hooks';
import './movies.css';

type Movie = {
  id: number;
  title: string;
  overview: string;
  posterUrl: string;
  backdropUrl: string;
  releaseDate: string;
  voteAverage: number;
  voteCount: number;
  genres?: string[];
  runtime?: number;
  providers?: string[];
  trailerUrl?: string;
};
type MoviesResponse = {
  fetchedAt: string;
  configured: boolean;
  nowPlaying: Movie[];
  upcoming: Movie[];
  streaming: Movie[];
  trending: Movie[];
};
type Props = { isActive: boolean; preload?: boolean; onUnauthorized?: () => void };

var CACHE_KEY = 'glance:movies:v1';
var WATCHLIST_KEY = 'glance:movieWatchlist:v1';
var DAY = 24 * 60 * 60 * 1000;

function readCache(): MoviesResponse | null {
  try {
    var raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    var parsed = JSON.parse(raw) as { savedAt: number; data: MoviesResponse };
    return Date.now() - parsed.savedAt < DAY ? parsed.data : parsed.data;
  } catch (_err) { return null; }
}
function dateLabel(raw: string): string {
  if (!raw) return 'Release date TBA';
  var date = new Date(raw + 'T12:00:00');
  if (isNaN(date.getTime())) return 'Release date TBA';
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}
function yearLabel(raw: string): string { return raw && raw.length >= 4 ? raw.slice(0,4) : 'TBA'; }
function shortText(raw: string, max: number): string {
  if (!raw) return 'A new movie to discover.';
  return raw.length > max ? raw.slice(0,max).trim() + '…' : raw;
}

function PosterCard(props: { movie: Movie; saved: boolean; onToggle: (id: number) => void; compact?: boolean }) {
  var movie = props.movie;
  return <article class={props.compact ? 'movie-card movie-card-compact' : 'movie-card'}>
    <div class="movie-poster-wrap">
      {movie.posterUrl ? <img class="movie-poster" src={movie.posterUrl} alt={movie.title + ' poster'} loading="lazy" /> : <div class="movie-poster-placeholder">NO POSTER</div>}
      <button type="button" class={props.saved ? 'movie-save saved' : 'movie-save'} onClick={function(){props.onToggle(movie.id);}} aria-label={props.saved ? 'Remove from watchlist' : 'Add to watchlist'} title={props.saved ? 'Remove from watchlist' : 'Add to watchlist'}>{props.saved ? '★' : '☆'}</button>
      {movie.voteAverage > 0 ? <span class="movie-score">{movie.voteAverage.toFixed(1)} <small>TMDB</small></span> : null}
    </div>
    <div class="movie-card-copy">
      <strong>{movie.title}</strong>
      <span>{yearLabel(movie.releaseDate)}{movie.genres && movie.genres.length ? ' · ' + movie.genres.slice(0,2).join(' / ') : ''}</span>
      {!props.compact ? <p>{shortText(movie.overview,105)}</p> : null}
    </div>
  </article>;
}

export function MoviesDashboard(props: Props) {
  var [data,setData] = useState<MoviesResponse | null>(readCache);
  var [error,setError] = useState('');
  var [loading,setLoading] = useState(false);
  var [section,setSection] = useState('Coming Soon');
  var [watchlist,setWatchlist] = useState<number[]>(function(){
    try { return JSON.parse(localStorage.getItem(WATCHLIST_KEY) || '[]') as number[]; } catch(_err) { return []; }
  });
  var [showWatchlist,setShowWatchlist] = useState(false);

  function toggleWatchlist(id:number) {
    var next = watchlist.indexOf(id)>=0 ? watchlist.filter(function(x){return x!==id;}) : watchlist.concat([id]);
    setWatchlist(next);
    try { localStorage.setItem(WATCHLIST_KEY,JSON.stringify(next)); } catch(_err) {}
  }

  function load(force:boolean) {
    setLoading(true);
    fetch('/api/movies' + (force ? '?refresh=1' : ''), { cache:'no-store', credentials:'same-origin' })
      .then(function(resp){
        if(resp.status===401){ if(props.onUnauthorized) props.onUnauthorized(); throw new Error('Session expired'); }
        if(resp.status===503) throw new Error('Add TMDB_API_KEY to your Vercel environment variables to enable movie data.');
        if(!resp.ok) throw new Error('Movie data is temporarily unavailable.');
        return resp.json() as Promise<MoviesResponse>;
      })
      .then(function(json){ setData(json); setError(''); try{localStorage.setItem(CACHE_KEY,JSON.stringify({savedAt:Date.now(),data:json}));}catch(_err){} })
      .catch(function(err){setError(err && err.message ? String(err.message) : 'Unable to load movie data.');})
      .then(function(){setLoading(false);});
  }

  useEffect(function(){
    if(!props.isActive && !props.preload) return;
    if(data && Date.now() - new Date(data.fetchedAt).getTime() < DAY) return;
    load(false);
  },[props.isActive,props.preload]);

  var allMovies = useMemo(function(){
    if(!data) return [] as Movie[];
    var seen:{[id:number]:boolean}={};
    var all:Movie[]=[];
    [data.nowPlaying,data.upcoming,data.streaming,data.trending].forEach(function(list){
      list.forEach(function(movie){if(!seen[movie.id]){seen[movie.id]=true;all.push(movie);}});
    });
    return all;
  },[data]);
  var featured = (data && (data.trending[0] || data.upcoming[0] || data.nowPlaying[0])) || null;
  var sections = [
    {name:'Coming Soon',items:data ? data.upcoming : []},
    {name:'In Theaters',items:data ? data.nowPlaying : []},
    {name:'Streaming Radar',items:data ? data.streaming : []},
    {name:'Trending',items:data ? data.trending : []},
  ];
  var selected = sections.filter(function(s){return s.name===section;})[0] || sections[0];
  var visible = showWatchlist ? allMovies.filter(function(m){return watchlist.indexOf(m.id)>=0;}) : selected.items;

  return <section class="carousel-slide movies-slide" aria-label="Movie Lounge" aria-hidden={!props.isActive}>
    <div class="movies-shell">
      <header class="movies-header">
        <div><div class="movies-eyebrow">THE PRIVATE CINEMA · DAILY EDITION</div><h1>THE MOVIE LOUNGE</h1><p>Discover what’s worth watching.</p></div>
        <div class="movies-header-right"><span class="movies-live-dot"></span><span>DAILY REFRESH</span><button type="button" onClick={function(){load(true);}} disabled={loading} title="Refresh movie data">↻</button></div>
      </header>

      {featured ? <section class="movies-featured">
        {featured.backdropUrl ? <img class="movies-backdrop" src={featured.backdropUrl} alt="" /> : null}
        <div class="movies-featured-shade"></div>
        <div class="movies-featured-poster">{featured.posterUrl ? <img src={featured.posterUrl} alt={featured.title+' poster'} /> : null}</div>
        <div class="movies-featured-copy">
          <span class="movies-kicker">TONIGHT’S SPOTLIGHT</span>
          <h2>{featured.title}</h2>
          <div class="movies-featured-meta">{yearLabel(featured.releaseDate)}{featured.runtime ? ' · '+featured.runtime+' MIN' : ''}{featured.genres && featured.genres.length ? ' · '+featured.genres.slice(0,2).join(' / ').toUpperCase() : ''}</div>
          <p>{shortText(featured.overview,260)}</p>
          <div class="movies-featured-actions">
            <button type="button" class="movies-watch-button" onClick={function(){if(featured) toggleWatchlist(featured.id);}}>{watchlist.indexOf(featured.id)>=0 ? '★ IN WATCHLIST' : '☆ ADD TO WATCHLIST'}</button>
            {featured.trailerUrl ? <a href={featured.trailerUrl} target="_blank" rel="noreferrer">WATCH TRAILER ↗</a> : null}
          </div>
          <div class="movies-rating">★ {featured.voteAverage.toFixed(1)} <span>TMDB USER SCORE</span></div>
          {featured.providers && featured.providers.length ? <div class="movies-providers">STREAMING: {featured.providers.slice(0,4).join(' · ')}</div> : null}
        </div>
      </section> : null}

      <div class="movies-section-heading">
        <div><span class="movies-eyebrow">THE COLLECTION</span><h3>{showWatchlist ? 'YOUR WATCHLIST' : section}</h3></div>
        <div class="movies-section-controls">
          <button type="button" class={showWatchlist ? 'active' : ''} onClick={function(){setShowWatchlist(!showWatchlist);}}>★ WATCHLIST {watchlist.length ? '('+watchlist.length+')' : ''}</button>
        </div>
      </div>
      {!showWatchlist ? <nav class="movies-tabs">{sections.map(function(s){return <button type="button" class={section===s.name?'active':''} onClick={function(){setSection(s.name);}}>{s.name}</button>;})}</nav> : null}
      {visible.length ? <div class="movies-grid">{visible.slice(0,showWatchlist?12:8).map(function(movie){return <PosterCard key={movie.id} movie={movie} saved={watchlist.indexOf(movie.id)>=0} onToggle={toggleWatchlist} />;})}</div> :
        <div class="movies-empty">{showWatchlist ? 'Your watchlist is ready. Save movies with the star on any poster.' : loading ? 'Loading the latest movie lineup…' : 'No movies to show in this section right now.'}</div>}
      {error ? <div class="movies-error">{error}</div> : null}
      <footer class="movies-footer"><span>THE MOVIE LOUNGE · THIS PRODUCT USES TMDB AND THE TMDB APIS BUT IS NOT ENDORSED OR CERTIFIED BY TMDB.</span><span>{data && data.fetchedAt ? 'UPDATED '+new Date(data.fetchedAt).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : 'MOVIE DISCOVERY'}</span></footer>
    </div>
  </section>;
}
