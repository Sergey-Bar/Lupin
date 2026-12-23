// Package lupin is a typed Go client for the Lupin API.
package lupin

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

type Client struct {
	BaseURL string
	Token   string
	HTTP    *http.Client
}

type Run struct {
	ID     string `json:"id"`
	Status string `json:"status"`
}

type RunList struct {
	Runs       []Run   `json:"runs"`
	NextCursor *string `json:"nextCursor,omitempty"`
}

type Citation struct {
	Kind  string `json:"kind"`
	ID    string `json:"id"`
	RunID string `json:"runId,omitempty"`
}

type QuestionAnswer struct {
	Source    string     `json:"source"`
	Answer    string     `json:"answer"`
	Citations []Citation `json:"citations"`
	Links     []struct {
		Label string `json:"label"`
		To    string `json:"to"`
	} `json:"links"`
}

type APIError struct {
	Status  int
	Code    string
	Message string
}

func (e *APIError) Error() string {
	return fmt.Sprintf("lupin %d %s: %s", e.Status, e.Code, e.Message)
}

func (c *Client) NewRequest(method, path string, body any) (*http.Request, error) {
	var reader io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		reader = bytes.NewReader(encoded)
	}
	request, err := http.NewRequest(method, strings.TrimRight(c.BaseURL, "/")+path, reader)
	if err != nil {
		return nil, err
	}
	request.Header.Set("accept", "application/json")
	if c.Token != "" {
		request.Header.Set("authorization", "Bearer "+c.Token)
	}
	if body != nil {
		request.Header.Set("content-type", "application/json")
	}
	return request, nil
}

func (c *Client) Do(method, path string, body any, target any) error {
	request, err := c.NewRequest(method, path, body)
	if err != nil {
		return err
	}
	httpClient := c.HTTP
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	response, err := httpClient.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	payload, err := io.ReadAll(response.Body)
	if err != nil {
		return err
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		var envelope struct {
			Error struct {
				Code    string `json:"code"`
				Message string `json:"message"`
			} `json:"error"`
		}
		_ = json.Unmarshal(payload, &envelope)
		if envelope.Error.Code == "" {
			envelope.Error.Code = "UNKNOWN"
		}
		if envelope.Error.Message == "" {
			envelope.Error.Message = fmt.Sprintf("Lupin returned %d", response.StatusCode)
		}
		return &APIError{Status: response.StatusCode, Code: envelope.Error.Code, Message: envelope.Error.Message}
	}
	if target == nil {
		return nil
	}
	return json.Unmarshal(payload, target)
}

func (c *Client) ListRuns(limit int) (RunList, error) {
	var result RunList
	query := url.Values{"limit": {fmt.Sprintf("%d", limit)}}.Encode()
	err := c.Do(http.MethodGet, "/api/v1/runs?"+query, nil, &result)
	return result, err
}

func (c *Client) GetRun(id string) (Run, error) {
	var result Run
	err := c.Do(http.MethodGet, "/api/v1/runs/"+url.PathEscape(id), nil, &result)
	return result, err
}

func (c *Client) Ask(question string) (QuestionAnswer, error) {
	var result QuestionAnswer
	err := c.Do(http.MethodPost, "/api/v1/copilot/ask", map[string]string{"question": question}, &result)
	return result, err
}
