package synelia

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
)

type Source struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

type Port struct {
	Name      string
	Direction string `json:"direction"`
	Bits      []json.RawMessage
	Offset    int
	Upto      int
}

// Ports preserves declaration order from the Yosys module.
type Ports []Port

func (p *Ports) UnmarshalJSON(raw []byte) error {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	if token, err := decoder.Token(); err != nil || token != json.Delim('{') {
		return errors.New("expected Yosys ports object")
	}
	for decoder.More() {
		token, err := decoder.Token()
		if err != nil {
			return err
		}
		var port Port
		if err := decoder.Decode(&port); err != nil {
			return err
		}
		port.Name, _ = token.(string)
		*p = append(*p, port)
	}
	_, err := decoder.Token()
	return err
}

type Change struct {
	Time  float64
	Value string
}

func (c *Change) UnmarshalJSON(raw []byte) error {
	arr := [2]any{&c.Time, &c.Value}
	return json.Unmarshal(raw, &arr)
}

func (c Change) MarshalJSON() ([]byte, error) {
	return json.Marshal([2]any{c.Time, c.Value})
}

type Waveform struct {
	Timescale *struct {
		Magnitude int    `json:"magnitude"`
		Unit      string `json:"unit"`
	} `json:"timescale"`
	EndTime   float64    `json:"endTime"`
	Truncated bool       `json:"truncated"`
	Signals   []Signal   `json:"signals"`
	Traces    [][]Change `json:"traces"`
}

type Signal struct {
	Name  string  `json:"name"`
	Scope string  `json:"scope"`
	Width int     `json:"width"`
	Kind  string  `json:"kind"`
	Range *string `json:"range"`
	Trace int     `json:"trace"`
}

type Simulation struct {
	OK       bool      `json:"ok"`
	RunLog   string    `json:"runLog"`
	Waveform *Waveform `json:"waveform"`
}

type taskResult struct {
	Build *struct {
		Status      string `json:"status"`
		Diagnostics []struct {
			Message string `json:"message"`
		} `json:"diagnostics"`
	} `json:"build"`
	Simulation *Simulation `json:"simulation"`
}

type taskEnvelope struct {
	Task struct {
		ID     string     `json:"id"`
		Status string     `json:"status"`
		Error  string     `json:"error"`
		Result taskResult `json:"result"`
	} `json:"task"`
}

func (a *Account) Project(ctx context.Context, name, top string) (string, error) {
	var result struct {
		Meta struct {
			Slug string `json:"slug"`
		} `json:"meta"`
	}
	err := a.call(ctx, "create_project", map[string]any{"name": name, "top": top, "seed": false}, &result)
	if err == nil && result.Meta.Slug == "" {
		err = errors.New("Synelia did not return the project slug")
	}
	return result.Meta.Slug, err
}

func (a *Account) Delete(ctx context.Context, slug string) error {
	return a.call(ctx, "delete_project", map[string]any{"slug": slug, "confirm": true}, nil)
}

func (a *Account) Write(ctx context.Context, slug string, files []Source) error {
	return a.call(ctx, "write_files", map[string]any{"slug": slug, "files": files}, nil)
}

func (a *Account) task(ctx context.Context, tool string, args map[string]any) (taskResult, error) {
	var started taskEnvelope
	if err := a.call(ctx, tool, args, &started); err != nil {
		return taskResult{}, err
	}
	if started.Task.ID == "" {
		return taskResult{}, errors.New("Synelia did not return a task ID")
	}
	for {
		var result taskEnvelope
		err := a.call(ctx, "get_artifact", map[string]any{
			"kind": "mcp_task", "taskId": started.Task.ID, "waitSeconds": 5,
		}, &result)
		if err != nil {
			return taskResult{}, err
		}
		switch result.Task.Status {
		case "done":
			return result.Task.Result, nil
		case "failed":
			return taskResult{}, fmt.Errorf("%s failed: %.500s", tool, result.Task.Error)
		case "queued", "running":
		default:
			return taskResult{}, fmt.Errorf("%s returned unknown task status %q", tool, result.Task.Status)
		}
	}
}

func (a *Account) Synthesize(ctx context.Context, slug, top string) (Ports, error) {
	result, err := a.task(ctx, "run_synthesis", map[string]any{"slug": slug, "top": top})
	if err != nil {
		return nil, err
	}
	if result.Build == nil || result.Build.Status != "ok" {
		if result.Build != nil && len(result.Build.Diagnostics) > 0 {
			return nil, fmt.Errorf("synthesis failed: %s", result.Build.Diagnostics[0].Message)
		}
		return nil, errors.New("synthesis failed")
	}
	var netlist struct {
		Module struct {
			Ports Ports `json:"ports"`
		} `json:"module"`
	}
	err = a.call(ctx, "get_netlist", map[string]any{"slug": slug, "view": "raw"}, &netlist)
	return netlist.Module.Ports, err
}

func (a *Account) Simulate(ctx context.Context, slug, top string, compileOnly bool) (*Simulation, error) {
	result, err := a.task(ctx, "run_simulation", map[string]any{
		"slug": slug, "top": top, "compileOnly": compileOnly, "timeoutSeconds": 8,
	})
	if err != nil {
		return nil, err
	}
	if result.Simulation == nil {
		return nil, errors.New("Synelia did not return a simulation result")
	}
	return result.Simulation, nil
}
