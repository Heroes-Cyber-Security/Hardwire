import type { Port } from './api'

export type LabFile = 'solve_tb.v' | 'reversed.v'

function range(port: Port) {
  return port.width > 1 || port.msb !== 0 ? `[${port.msb}:${port.lsb}] ` : ''
}

export function startingSource(file: LabFile, top: string, ports: Port[] = []) {
  if (file === 'reversed.v') {
    if (ports.length === 0) {
      return `// Recreate the chip using the public pinout.\n\nmodule ${top};\n\n  // Implement the behavior you observe in the waveform.\n\nendmodule\n`
    }
    const declarations = ports.map((port) => `    ${port.direction} wire ${range(port)}${port.name}`)
    return `module ${top} (\n${declarations.join(',\n')}\n);\n\n  // Implement the behavior you observe in the waveform.\n\nendmodule\n`
  }

  const start = "`timescale 1ns/1ps\n\nmodule solve_tb;\n"
  const recording = '  initial begin\n    $dumpfile("probe.vcd");\n    $dumpvars(1, solve_tb);\n'
  if (ports.length === 0) {
    return start + '\n  // Launch the workspace to load the chip pinout.\n\n'
      + recording + '\n    // Drive the inputs and record the output signals.\n    #50;\n    $finish;\n  end\nendmodule\n'
  }
  const signals = ports.map((port) => port.direction === 'input'
    ? `  reg  ${range(port)}${port.name} = 0;`
    : `  wire ${range(port)}${port.name};`)
  const connections = ports.map(({ name }) => `    .${name}(${name})`)
  const inputs = ports.filter((port) => port.direction === 'input')
  const clock = inputs.find((port) => port.width === 1 && /^(clk|clock)$/i.test(port.name))
  const drive = inputs.filter((port) => port !== clock).map(({ name }) => `    ${name} = 1;`)
  const toggle = inputs.filter((port) => port !== clock && !/(^rst|^reset)/i.test(port.name))
    .slice(0, 2).map(({ name }) => `    ${name} = 0;`)
  return start + signals.join('\n') + `\n\n  ${top} dut (\n${connections.join(',\n')}\n  );\n\n`
    + (clock ? `  always #5 ${clock.name} = ~${clock.name};\n\n` : '')
    + recording + '\n    // Apply a stimulus and record how the outputs change.\n    #12;\n'
    + drive.join('\n') + '\n    #20;\n' + toggle.join('\n')
    + '\n    #30;\n    $finish;\n  end\nendmodule\n'
}
