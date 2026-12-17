package handler

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"glance/auth"
)

const (
	movieAPIBase = "https://api.themoviedb.org/3"
	movieImageBase = "https://image.tmdb.org/t/p/"
	movieCacheTTL = 24 * time.Hour
)

type movieItem struct {
	ID int `json:"id"`
	Title string `json:"title"`
	Overview string `json:"overview"`
	PosterURL string `json:"posterUrl"`
	BackdropURL string `json:"backdropUrl"`
	ReleaseDate string `json:"releaseDate"`
	VoteAverage float64 `json:"voteAverage"`
	VoteCount int `json:"voteCount"`
	Genres []string `json:"genres,omitempty"`
	Runtime int `json:"runtime,omitempty"`
	Providers []string `json:"providers,omitempty"`
	TrailerURL string `json:"trailerUrl,omitempty"`
}

type moviesResponse struct {
	FetchedAt string `json:"fetchedAt"`
	Configured bool `json:"configured"`
	NowPlaying []movieItem `json:"nowPlaying"`
	Upcoming []movieItem `json:"upcoming"`
	Streaming []movieItem `json:"streaming"`
	Trending []movieItem `json:"trending"`
}

type tmdbListResponse struct {
	Results []struct {
		ID int `json:"id"`
		Title string `json:"title"`
		Overview string `json:"overview"`
		PosterPath string `json:"poster_path"`
		BackdropPath string `json:"backdrop_path"`
		ReleaseDate string `json:"release_date"`
		VoteAverage float64 `json:"vote_average"`
		VoteCount int `json:"vote_count"`
		GenreIDs []int `json:"genre_ids"`
	} `json:"results"`
}

type tmdbMovieDetails struct {
	Runtime int `json:"runtime"`
	Genres []struct { Name string `json:"name"` } `json:"genres"`
	Videos struct { Results []struct {
		Key string `json:"key"`
		Site string `json:"site"`
		Type string `json:"type"`
		Official bool `json:"official"`
	} `json:"results"` } `json:"videos"`
}

type tmdbProviders struct {
	Results map[string]struct {
		Flatrate []struct { ProviderName string `json:"provider_name"` } `json:"flatrate"`
	} `json:"results"`
}

var movieHTTPClient = &http.Client{Timeout: 9 * time.Second}
var movieCacheMu sync.Mutex
var movieCacheValue moviesResponse
var movieCacheAt time.Time

var movieGenreNames = map[int]string{
	28:"Action",12:"Adventure",16:"Animation",35:"Comedy",80:"Crime",99:"Documentary",
	18:"Drama",10751:"Family",14:"Fantasy",36:"History",27:"Horror",10402:"Music",
	9648:"Mystery",10749:"Romance",878:"Sci-Fi",10770:"TV Movie",53:"Thriller",10752:"War",37:"Western",
}

func movieTMDBGet(path string, query url.Values, target interface{}) error {
	key := strings.TrimSpace(os.Getenv("TMDB_API_KEY"))
	if key == "" { return fmt.Errorf("TMDB_API_KEY is not configured") }
	if query == nil { query = url.Values{} }
	query.Set("api_key", key)
	query.Set("language", "en-US")
	req, err := http.NewRequest(http.MethodGet, movieAPIBase+path+"?"+query.Encode(), nil)
	if err != nil { return err }
	req.Header.Set("Accept", "application/json")
	resp, err := movieHTTPClient.Do(req)
	if err != nil { return err }
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK { return fmt.Errorf("TMDB returned HTTP %d", resp.StatusCode) }
	body, err := io.ReadAll(io.LimitReader(resp.Body, 5<<20))
	if err != nil { return err }
	return json.Unmarshal(body, target)
}

func movieList(path string, query url.Values) ([]movieItem, error) {
	var raw tmdbListResponse
	if err := movieTMDBGet(path, query, &raw); err != nil { return nil, err }
	out := make([]movieItem, 0, len(raw.Results))
	for _, m := range raw.Results {
		item := movieItem{ID:m.ID, Title:m.Title, Overview:m.Overview, ReleaseDate:m.ReleaseDate,
			VoteAverage:m.VoteAverage, VoteCount:m.VoteCount}
		if m.PosterPath != "" { item.PosterURL = movieImageBase+"w500"+m.PosterPath }
		if m.BackdropPath != "" { item.BackdropURL = movieImageBase+"w1280"+m.BackdropPath }
		for _, id := range m.GenreIDs { if name := movieGenreNames[id]; name != "" { item.Genres = append(item.Genres, name) } }
		out = append(out, item)
	}
	return out, nil
}

func enrichMovie(item movieItem) movieItem {
	var details tmdbMovieDetails
	if movieTMDBGet(fmt.Sprintf("/movie/%d", item.ID), url.Values{"append_to_response":[]string{"videos"}}, &details) == nil {
		item.Runtime = details.Runtime
		if len(details.Genres)>0 { item.Genres=nil; for _, g := range details.Genres { item.Genres=append(item.Genres,g.Name) } }
		for _, v := range details.Videos.Results {
			if v.Site=="YouTube" && (v.Type=="Trailer" || v.Type=="Teaser") {
				item.TrailerURL="https://www.youtube.com/watch?v="+v.Key
				if v.Type=="Trailer" { break }
			}
		}
	}
	var providers tmdbProviders
	if movieTMDBGet(fmt.Sprintf("/movie/%d/watch/providers", item.ID), nil, &providers) == nil {
		if us, ok := providers.Results["US"]; ok {
			for _, p := range us.Flatrate { item.Providers=append(item.Providers,p.ProviderName) }
		}
	}
	return item
}

func enrichMovies(items []movieItem, limit int) {
	if limit > len(items) { limit = len(items) }
	var wg sync.WaitGroup
	for i := 0; i < limit; i++ {
		wg.Add(1)
		go func(index int) {
			defer wg.Done()
			items[index] = enrichMovie(items[index])
		}(i)
	}
	wg.Wait()
}

func MoviesHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		auth.WriteJSONError(w,http.StatusMethodNotAllowed,"method not allowed"); return
	}
	if !auth.RequireAuth(w,r) { return }
	if strings.TrimSpace(os.Getenv("TMDB_API_KEY")) == "" {
		auth.WriteJSONError(w,http.StatusServiceUnavailable,"TMDB_API_KEY is not configured"); return
	}
	force := r.URL.Query().Get("refresh")=="1"
	movieCacheMu.Lock()
	cached, cachedAt := movieCacheValue, movieCacheAt
	movieCacheMu.Unlock()
	if !force && !cachedAt.IsZero() && time.Since(cachedAt)<movieCacheTTL {
		writeMoviesResponse(w,r,cached); return
	}

	var nowPlaying, upcoming, trending, streaming []movieItem
	var errNow, errUpcoming, errTrending, errStreaming error
	var lists sync.WaitGroup
	lists.Add(4)
	go func(){ defer lists.Done(); nowPlaying,errNow=movieList("/movie/now_playing",url.Values{"region":[]string{"US"},"page":[]string{"1"}}) }()
	go func(){ defer lists.Done(); upcoming,errUpcoming=movieList("/movie/upcoming",url.Values{"region":[]string{"US"},"page":[]string{"1"}}) }()
	go func(){ defer lists.Done(); trending,errTrending=movieList("/trending/movie/week",url.Values{"page":[]string{"1"}}) }()
	go func(){ defer lists.Done(); streaming,errStreaming=movieList("/discover/movie",url.Values{
		"watch_region":[]string{"US"},"with_watch_monetization_types":[]string{"flatrate"},
		"sort_by":[]string{"popularity.desc"},"page":[]string{"1"},
		"primary_release_date.gte":[]string{time.Now().AddDate(0,-4,0).Format("2006-01-02")},
		"primary_release_date.lte":[]string{time.Now().Format("2006-01-02")},
	}) }()
	lists.Wait()
	if errNow!=nil && errUpcoming!=nil && errTrending!=nil && errStreaming!=nil {
		if !cachedAt.IsZero() { writeMoviesResponse(w,r,cached); return }
		auth.WriteJSONError(w,http.StatusBadGateway,"movie data is temporarily unavailable"); return
	}
	if errNow!=nil { nowPlaying=[]movieItem{} }
	if errUpcoming!=nil { upcoming=[]movieItem{} }
	if errTrending!=nil { trending=[]movieItem{} }
	if errStreaming!=nil { streaming=[]movieItem{} }

	// Enrich only a few cards per section, concurrently, to keep serverless execution short.
	var enrich sync.WaitGroup
	for _, group := range []struct{ items []movieItem; limit int }{
		{nowPlaying,2},{upcoming,3},{streaming,3},{trending,2},
	} {
		enrich.Add(1)
		go func(items []movieItem, limit int){ defer enrich.Done(); enrichMovies(items,limit) }(group.items,group.limit)
	}
	enrich.Wait()

	result:=moviesResponse{FetchedAt:time.Now().UTC().Format(time.RFC3339),Configured:true,
		NowPlaying:nowPlaying,Upcoming:upcoming,Streaming:streaming,Trending:trending}
	movieCacheMu.Lock(); movieCacheValue=result; movieCacheAt=time.Now(); movieCacheMu.Unlock()
	writeMoviesResponse(w,r,result)
}

func writeMoviesResponse(w http.ResponseWriter,r *http.Request,result moviesResponse) {
	w.Header().Set("Content-Type","application/json; charset=utf-8")
	w.Header().Set("Cache-Control","private, max-age=3600")
	if r.Method==http.MethodHead { w.WriteHeader(http.StatusOK); return }
	_ = json.NewEncoder(w).Encode(result)
}
