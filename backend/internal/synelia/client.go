package synelia

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"
)

const maxResponse = 16 << 20

type Client struct {
	base *url.URL
	http *http.Client
}

type Account struct {
	client    *Client
	endpoint  *url.URL
	token     string
	ExpiresAt time.Time
}

type HTTPError struct{ Status int }

func (e *HTTPError) Error() string {
	return fmt.Sprintf("Synelia returned HTTP %d", e.Status)
}

func New(baseURL string) (*Client, error) {
	base, err := httpURL(baseURL)
	if err != nil {
		return nil, fmt.Errorf("SYNELIA_URL: %w", err)
	}
	return &Client{
		base: base,
		http: &http.Client{
			Timeout: 20 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}, nil
}

func httpURL(value string) (*url.URL, error) {
	u, err := url.Parse(value)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Fragment != "" ||
		(u.Scheme != "http" && u.Scheme != "https") {
		return nil, errors.New("expected an absolute HTTP(S) URL")
	}
	return u, nil
}

func (c *Client) Temporary(ctx context.Context, lifetime string) (*Account, error) {
	var response struct {
		Data struct {
			Lifetime struct {
				Seconds   int       `json:"seconds"`
				ExpiresAt time.Time `json:"expiresAt"`
			} `json:"lifetime"`
			MCP struct {
				Endpoint string `json:"endpoint"`
				Token    string `json:"token"`
			} `json:"mcp"`
		} `json:"data"`
	}
	endpoint := c.base.JoinPath("api/accounts/temporary")
	if err := c.post(ctx, endpoint, "", map[string]string{
		"lifetime": lifetime,
		"label":    "Hardwire",
	}, &response); err != nil {
		return nil, err
	}
	data := response.Data
	mcpEndpoint, err := httpURL(data.MCP.Endpoint)
	now := time.Now()
	if err != nil || (c.base.Scheme == "https" && mcpEndpoint.Scheme != "https") ||
		data.MCP.Token == "" || !data.Lifetime.ExpiresAt.After(now) ||
		data.Lifetime.Seconds < 1 || data.Lifetime.Seconds > 7200 {
		return nil, errors.New("Synelia returned an invalid temporary account")
	}
	expiry := data.Lifetime.ExpiresAt
	if localExpiry := now.Add(time.Duration(data.Lifetime.Seconds) * time.Second); expiry.After(localExpiry) {
		expiry = localExpiry
	}
	return &Account{client: c, endpoint: mcpEndpoint, token: data.MCP.Token, ExpiresAt: expiry}, nil
}

func (c *Client) post(ctx context.Context, endpoint *url.URL, token string, payload, result any) error {
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint.String(), bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Accept", "application/json, text/event-stream")
		req.Header.Set("MCP-Protocol-Version", "2025-06-18")
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return &HTTPError{resp.StatusCode}
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxResponse+1))
	if err != nil {
		return err
	}
	if len(raw) > maxResponse {
		return errors.New("Synelia response exceeds size limit")
	}
	if err := json.Unmarshal(raw, result); err != nil {
		return fmt.Errorf("decode Synelia response: %w", err)
	}
	return nil
}

func (a *Account) call(ctx context.Context, name string, args map[string]any, dest any) error {
	request := map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "tools/call",
		"params":  map[string]any{"name": name, "arguments": args},
	}
	var response struct {
		Error *struct {
			Message string `json:"message"`
		} `json:"error"`
		Result struct {
			Structured json.RawMessage `json:"structuredContent"`
			IsError    bool            `json:"isError"`
			Content    []struct {
				Text string `json:"text"`
			} `json:"content"`
		} `json:"result"`
	}
	if err := a.client.post(ctx, a.endpoint, a.token, request, &response); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	if response.Error != nil {
		return fmt.Errorf("%s: %.500s", name, response.Error.Message)
	}
	if response.Result.IsError || len(response.Result.Structured) == 0 {
		message := "missing tool result"
		if len(response.Result.Content) > 0 {
			message = response.Result.Content[0].Text
		}
		return fmt.Errorf("%s: %.500s", name, message)
	}
	if dest != nil {
		if err := json.Unmarshal(response.Result.Structured, dest); err != nil {
			return fmt.Errorf("decode %s result: %w", name, err)
		}
	}
	return nil
}
