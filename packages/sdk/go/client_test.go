package lupin

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestListRunsBuildsQueryAndSendsToken(t *testing.T) {
	var seenPath, seenAuth string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenPath = r.URL.RequestURI()
		seenAuth = r.Header.Get("authorization")
		w.Header().Set("content-type", "application/json")
		_, _ = io.WriteString(w, `{"runs":[{"id":"r1","status":"passed"}]}`)
	}))
	defer server.Close()

	client := &Client{BaseURL: server.URL + "/", Token: "lupin_test", HTTP: server.Client()}
	runs, err := client.ListRuns(2)
	if err != nil {
		t.Fatal(err)
	}
	if len(runs.Runs) != 1 || runs.Runs[0].ID != "r1" {
		t.Fatalf("unexpected runs: %#v", runs.Runs)
	}
	if seenPath != "/api/v1/runs?limit=2" || seenAuth != "Bearer lupin_test" {
		t.Fatalf("unexpected request: %s %s", seenPath, seenAuth)
	}
}

func TestNotFoundMapsToTypedError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNotFound)
		_, _ = io.WriteString(w, `{"error":{"code":"NOT_FOUND","message":"No such run"}}`)
	}))
	defer server.Close()

	client := &Client{BaseURL: server.URL, HTTP: server.Client()}
	_, err := client.GetRun("missing")
	var apiError *APIError
	if !errors.As(err, &apiError) {
		t.Fatalf("expected APIError, got %v", err)
	}
	if apiError.Status != 404 || apiError.Code != "NOT_FOUND" {
		t.Fatalf("unexpected error: %#v", apiError)
	}
}

func TestAskPostsQuestion(t *testing.T) {
	var body map[string]string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&body)
		_, _ = io.WriteString(w, `{"source":"rules","answer":"1 failed","citations":[{"kind":"run","id":"r1"}],"links":[]}`)
	}))
	defer server.Close()

	client := &Client{BaseURL: server.URL, HTTP: server.Client()}
	answer, err := client.Ask("what failed?")
	if err != nil {
		t.Fatal(err)
	}
	if len(answer.Citations) != 1 || answer.Citations[0].ID != "r1" {
		t.Fatalf("unexpected citations: %#v", answer.Citations)
	}
	if body["question"] != "what failed?" {
		t.Fatalf("unexpected body: %#v", body)
	}
}
