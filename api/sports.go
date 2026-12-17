
package handler

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	"glance/auth"
)

const (
	sportsHTTPTimeout = 8 * time.Second
	maxSportsBody     = 4 * 1024 * 1024
	sportsTimezone    = "America/Denver"
)

type sportsLeagueConfig struct {
	ID       string
	Name     string
	Sport    string
	League   string
}

var sportsLeagues = []sportsLeagueConfig{
	{ID: "nfl", Name: "NFL", Sport: "football", League: "nfl"},
	{ID: "ncaa-football", Name: "NCAA Football", Sport: "football", League: "college-football"},
	{ID: "nba", Name: "NBA", Sport: "basketball", League: "nba"},
	{ID: "wnba", Name: "WNBA", Sport: "basketball", League: "wnba"},
	{ID: "ncaa-basketball", Name: "NCAA Basketball", Sport: "basketball", League: "mens-college-basketball"},
	{ID: "mlb", Name: "MLB", Sport: "baseball", League: "mlb"},
	{ID: "bundesliga", Name: "Bundesliga", Sport: "soccer", League: "ger.1"},
	{ID: "premier-league", Name: "Premier League", Sport: "soccer", League: "eng.1"},
	{ID: "la-liga", Name: "La Liga", Sport: "soccer", League: "esp.1"},
	{ID: "champions-league", Name: "Champions League", Sport: "soccer", League: "uefa.champions"},
	{ID: "world-cup", Name: "World Cup", Sport: "soccer", League: "fifa.world"},
	{ID: "formula-1", Name: "Formula 1", Sport: "racing", League: "f1"},
	{ID: "nascar", Name: "NASCAR", Sport: "racing", League: "nascar-premier"},
	{ID: "pga", Name: "PGA Tour", Sport: "golf", League: "pga"},
	{ID: "lpga", Name: "LPGA", Sport: "golf", League: "lpga"},
	{ID: "ufc", Name: "UFC", Sport: "mma", League: "ufc"},
	{ID: "tennis", Name: "ATP Tennis", Sport: "tennis", League: "atp"},
	{ID: "wta", Name: "WTA Tennis", Sport: "tennis", League: "wta"},
	{ID: "boxing", Name: "Boxing", Sport: "boxing", League: "boxing"},
}

type sportsTeam struct {
	Name         string `json:"name"`
	Abbreviation string `json:"abbreviation,omitempty"`
	Logo         string `json:"logo,omitempty"`
	Score        string `json:"score,omitempty"`
}

type sportsEvent struct {
	ID           string     `json:"id"`
	Name         string     `json:"name"`
	ShortName    string     `json:"shortName,omitempty"`
	StartTime    string     `json:"startTime"`
	Status       string     `json:"status"`
	StatusDetail string     `json:"statusDetail,omitempty"`
	Home         sportsTeam `json:"home"`
	Away         sportsTeam `json:"away"`
}

type sportsLeagueResult struct {
	ID          string        `json:"id"`
	Name        string        `json:"name"`
	Events      []sportsEvent `json:"events"`
	IsFallback  bool          `json:"isFallback,omitempty"`
	DisplayDate string        `json:"displayDate,omitempty"`
}

type sportsResponse struct {
	Date      string               `json:"date"`
	FetchedAt string               `json:"fetchedAt"`
	Leagues   []sportsLeagueResult `json:"leagues"`
}

type espnScoreboard struct {
	Events []struct {
		ID        string `json:"id"`
		Name      string `json:"name"`
		ShortName string `json:"shortName"`
		Date      string `json:"date"`
		Status    struct {
			Type struct {
				State      string `json:"state"`
				Detail     string `json:"detail"`
				ShortDetail string `json:"shortDetail"`
			} `json:"type"`
		} `json:"status"`
		Competitions []struct {
			Competitors []struct {
				HomeAway string `json:"homeAway"`
				Score    string `json:"score"`
				Team     struct {
					DisplayName      string `json:"displayName"`
					ShortDisplayName string `json:"shortDisplayName"`
					Abbreviation     string `json:"abbreviation"`
					Logo             string `json:"logo"`
				} `json:"team"`
			} `json:"competitors"`
		} `json:"competitions"`
	} `json:"events"`
}

var sportsHTTPClient = &http.Client{
	Timeout: sportsHTTPTimeout,
}

func fetchESPNScoreboard(
	sport string,
	league string,
	date string,
) ([]sportsEvent, error) {
	endpoint := fmt.Sprintf(
		"https://site.api.espn.com/apis/site/v2/sports/%s/%s/scoreboard",
		url.PathEscape(sport),
		url.PathEscape(league),
	)

	reqURL := endpoint + "?dates=" + url.QueryEscape(date) + "&limit=500"

	req, err := http.NewRequest(http.MethodGet, reqURL, nil)
	if err != nil {
		return nil, err
	}

	req.Header.Set("User-Agent", "Mozilla/5.0 Glance Sports Dashboard")
	req.Header.Set("Accept", "application/json")

	resp, err := sportsHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("ESPN returned HTTP %d", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxSportsBody))
	if err != nil {
		return nil, err
	}

	var scoreboard espnScoreboard
	if err := json.Unmarshal(body, &scoreboard); err != nil {
		return nil, err
	}

	events := make([]sportsEvent, 0, len(scoreboard.Events))

	for _, event := range scoreboard.Events {
		if len(event.Competitions) == 0 {
			continue
		}

		var home sportsTeam
		var away sportsTeam
		var foundHome bool
		var foundAway bool

		for _, competitor := range event.Competitions[0].Competitors {
			team := sportsTeam{
				Name:         competitor.Team.DisplayName,
				Abbreviation: competitor.Team.Abbreviation,
				Logo:         competitor.Team.Logo,
				Score:        competitor.Score,
			}

			if team.Name == "" {
				team.Name = competitor.Team.ShortDisplayName
			}

			if competitor.HomeAway == "home" {
				home = team
				foundHome = true
			} else if competitor.HomeAway == "away" {
				away = team
				foundAway = true
			}
		}

		if !foundHome || !foundAway || event.Date == "" {
			continue
		}

		status := strings.ToLower(event.Status.Type.State)
		if status == "" {
			status = "pre"
		}

		detail := event.Status.Type.ShortDetail
		if detail == "" {
			detail = event.Status.Type.Detail
		}

		events = append(events, sportsEvent{
			ID:           event.ID,
			Name:         event.Name,
			ShortName:    event.ShortName,
			StartTime:    event.Date,
			Status:       status,
			StatusDetail: detail,
			Home:         home,
			Away:         away,
		})
	}

	sort.Slice(events, func(i, j int) bool {
		return events[i].StartTime < events[j].StartTime
	})

	return events, nil
}

func fetchLeagueSports(
	league sportsLeagueConfig,
	now time.Time,
) (sportsLeagueResult, error) {
	result := sportsLeagueResult{
		ID:     league.ID,
		Name:   league.Name,
		Events: []sportsEvent{},
	}

	today := now.Format("20060102")

	events, err := fetchESPNScoreboard(
		league.Sport,
		league.League,
		today,
	)
	if err != nil {
		return result, fmt.Errorf("%s today: %w", league.Name, err)
	}

	if len(events) > 0 {
		result.Events = events
		result.DisplayDate = now.Format("2006-01-02")
		return result, nil
	}

	// No games today: look for the earliest upcoming games.
	// ESPN accepts YYYYMM for a month of scoreboard events.
	monthsChecked := make(map[string]bool)

	for monthOffset := 0; monthOffset < 2; monthOffset++ {
		monthDate := now.AddDate(0, monthOffset, 0)
		monthKey := monthDate.Format("200601")

		if monthsChecked[monthKey] {
			continue
		}
		monthsChecked[monthKey] = true

		monthEvents, fetchErr := fetchESPNScoreboard(
			league.Sport,
			league.League,
			monthKey,
		)
		if fetchErr != nil {
			return result, fmt.Errorf("%s fallback: %w", league.Name, fetchErr)
		}

		var upcoming []sportsEvent

		for _, event := range monthEvents {
			start, parseErr := time.Parse(time.RFC3339, event.StartTime)
			if parseErr != nil {
				continue
			}
			if start.After(now) {
				upcoming = append(upcoming, event)
			}
		}

		if len(upcoming) > 0 {
			sort.Slice(upcoming, func(i, j int) bool {
				return upcoming[i].StartTime < upcoming[j].StartTime
			})

			// Show games on the earliest upcoming game date.
			firstTime, parseErr := time.Parse(time.RFC3339, upcoming[0].StartTime)
			if parseErr != nil {
				continue
			}

			firstDate := firstTime.In(now.Location()).Format("2006-01-02")
			for _, event := range upcoming {
				start, parseErr := time.Parse(time.RFC3339, event.StartTime)
				if parseErr != nil {
					continue
				}
				if start.In(now.Location()).Format("2006-01-02") == firstDate {
					result.Events = append(result.Events, event)
				}
			}

			result.IsFallback = true
			result.DisplayDate = firstDate
			return result, nil
		}
	}

	return result, nil
}

// SportsHandler serves GET /api/sports.
func SportsHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		auth.WriteJSONError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}

	if !auth.RequireAuth(w, r) {
		return
	}

	location, err := time.LoadLocation(sportsTimezone)
	if err != nil {
		auth.WriteJSONError(w, http.StatusInternalServerError, "unable to load dashboard timezone")
		return
	}

	now := time.Now().In(location)

	results := make([]sportsLeagueResult, len(sportsLeagues))
	errors := make([]error, len(sportsLeagues))

	var wg sync.WaitGroup
	for i, league := range sportsLeagues {
		wg.Add(1)

		go func(index int, config sportsLeagueConfig) {
			defer wg.Done()
			results[index], errors[index] = fetchLeagueSports(config, now)
		}(i, league)
	}
	wg.Wait()

	// Keep working leagues visible even if an individual ESPN competition is unavailable.
	available := make([]sportsLeagueResult, 0, len(results))
	for i, fetchErr := range errors {
		if fetchErr == nil {
			available = append(available, results[i])
		}
	}
	if len(available) == 0 {
		auth.WriteJSONError(w, http.StatusBadGateway, "sports data is temporarily unavailable")
		return
	}

	response := sportsResponse{
		Date:      now.Format("2006-01-02"),
		FetchedAt: time.Now().UTC().Format(time.RFC3339),
		Leagues:   available,
	}

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")

	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}

	if err := json.NewEncoder(w).Encode(response); err != nil {
		// The response may already be partially written.
		return
	}
}
