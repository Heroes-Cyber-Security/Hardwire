package hardwire

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/Heroes-Cyber-Security/Hardwire/backend/internal/synelia"
	"gopkg.in/yaml.v3"
)

const (
	probeTop   = "solve_tb"
	judgeTop   = "module_tb"
	passMarker = "HARDWIRE_PASS"
)

var (
	identifier = regexp.MustCompile("^[A-Za-z_][A-Za-z0-9_]*$")
	lifetimeRE = regexp.MustCompile("^[0-9]+[smh]$")
)

type Metadata struct {
	ID             string         `json:"id" yaml:"id"`
	Title          string         `json:"title,omitempty" yaml:"title"`
	Description    string         `json:"description,omitempty" yaml:"description"`
	Top            string         `json:"top" yaml:"top"`
	Package        string         `json:"package" yaml:"package"`
	SessionSeconds int            `json:"sessionSeconds" yaml:"-"`
	Drawing        PackageDrawing `json:"drawing" yaml:"-"`
}

type Challenge struct {
	Metadata  Metadata
	Footprint Footprint
	design    []synelia.Source
	bench     synelia.Source
	flag      string
	lifetime  string
}

func LoadChallenge(dir, flagOverride string) (*Challenge, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()

	config, err := root.Open("challenge.yml")
	if err != nil {
		return nil, err
	}
	defer config.Close()
	var cfg struct {
		Metadata `yaml:",inline"`
		Flag     string `yaml:"flag"`
		Lifetime string `yaml:"synelia_lifetime"`
	}
	decoder := yaml.NewDecoder(config)
	decoder.KnownFields(true)
	if err := decoder.Decode(&cfg); err != nil {
		return nil, fmt.Errorf("challenge.yml: %w", err)
	}
	if flagOverride != "" {
		cfg.Flag = flagOverride
	}
	if strings.TrimSpace(cfg.ID) == "" || strings.TrimSpace(cfg.Flag) == "" {
		return nil, errors.New("challenge.yml needs id and flag")
	}
	if !identifier.MatchString(cfg.Top) || cfg.Top == probeTop || cfg.Top == judgeTop {
		return nil, errors.New("challenge.yml top must name the chip module")
	}
	cfg.Package = strings.ToUpper(strings.TrimSpace(cfg.Package))
	pkg, ok := packages[cfg.Package]
	if !ok {
		return nil, fmt.Errorf("unsupported package %q", cfg.Package)
	}
	cfg.Drawing = pkg.drawing()
	if cfg.Lifetime == "" {
		cfg.Lifetime = "30m"
	}
	duration, err := time.ParseDuration(cfg.Lifetime)
	if !lifetimeRE.MatchString(cfg.Lifetime) || err != nil || duration < time.Second || duration > 2*time.Hour {
		return nil, errors.New("synelia_lifetime must be a whole number of seconds, minutes or hours up to 2h")
	}
	cfg.SessionSeconds = int(duration.Seconds())

	challenge := &Challenge{Metadata: cfg.Metadata, flag: cfg.Flag, lifetime: cfg.Lifetime}
	hasMain := false
	err = fs.WalkDir(root.FS(), ".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || entry.Type()&fs.ModeSymlink != 0 {
			return err
		}
		switch filepath.Ext(path) {
		case ".v", ".sv", ".vh", ".svh":
		default:
			return nil
		}
		switch path {
		case "solve_tb.v", "reversed.v":
			return fmt.Errorf("%s is reserved for player submissions", path)
		}
		content, err := fs.ReadFile(root.FS(), path)
		if err != nil {
			return err
		}
		source := synelia.Source{Path: path, Content: string(content)}
		switch path {
		case "module_tb.v":
			challenge.bench = source
		case "module.v":
			hasMain = true
			fallthrough
		default:
			challenge.design = append(challenge.design, source)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if !hasMain || strings.TrimSpace(challenge.bench.Content) == "" {
		return nil, errors.New("challenge directory needs module.v and module_tb.v")
	}
	if len(challenge.design) > 64 {
		return nil, errors.New("Synelia supports up to 64 design files per upload")
	}
	return challenge, nil
}

func (c *Challenge) Compile(ctx context.Context, client *synelia.Client) error {
	account, err := client.Temporary(ctx, "5m")
	if err != nil {
		return err
	}
	slug, err := account.Project(ctx, "Hardwire Build", c.Metadata.Top)
	if err != nil {
		return err
	}
	defer deleteProject(account, slug)
	if err := account.Write(ctx, slug, c.design); err != nil {
		return err
	}
	ports, err := account.Synthesize(ctx, slug, c.Metadata.Top)
	if err != nil {
		return err
	}
	c.Footprint, err = drawFootprint(c.Metadata.Package, ports)
	if err != nil {
		return err
	}

	// Verify the reference passes the same grading contract before accepting players.
	if err := account.Write(ctx, slug, []synelia.Source{c.bench}); err != nil {
		return err
	}
	sim, err := account.Simulate(ctx, slug, judgeTop, false)
	if err != nil {
		return err
	}
	if !accepted(sim) {
		return errors.New("module_tb.v did not award HARDWIRE_PASS to the reference design")
	}
	return nil
}

func accepted(sim *synelia.Simulation) bool {
	for line := range strings.SplitSeq(sim.RunLog, "\n") {
		if strings.TrimSpace(line) == passMarker {
			return sim.OK
		}
	}
	return false
}

func deleteProject(account *synelia.Account, slug string) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = account.Delete(ctx, slug)
}
