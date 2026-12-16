# Authoring a Hardwire challenge

Copy the `example/` directory and select the new directory with `HARDWIRE_CHALLENGE_DIR`.
Synelia runs Verilog and SystemVerilog, so `module.v` and `module_tb.v` use Verilog syntax.

- `challenge.yml` holds the public ID, top module, and chip package, plus the private
  flag and Synelia session lifetime. An optional title and description appear in the
  Brief tab. Supported packages are DIP-8, DIP-14, DIP-16, SOIC-8, SOIC-14, and SOIC-16.
  GND and VCC each reserve one pad. `HARDWIRE_FLAG` can override the flag for a
  deployment. The lifetime uses Synelia's whole-number `s`, `m`, or `h` format and
  can be up to two hours.
- `module.v` defines the public chip interface. Add supporting `.v` and `.sv` files
  beside it or in subdirectories. The example instantiates `state_mix` from one of
  these files.
- `module_tb.v` declares the trusted `module_tb` testbench and instantiates the same
  top module as the original design. Use four-state comparisons and call `$fatal(1, ...)`
  on any failed check. After every check passes, print a line containing exactly
  `HARDWIRE_PASS` and finish. Hardwire requires both that line and a successful run.

Only the public description and synthesized interface appear in the player workspace.
Keep the deployed challenge directory on the backend. The bundled flag is for the
example and should be replaced for a live event.
