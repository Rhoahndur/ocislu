// Reserve the first 64 KiB for Clang's static data and another page for the
// downward-growing stack. The parser, output batch and input never overlap.
export const STRIDE = 56;
export const CHUNK = 256 * 1024;
export function createEngine(binary, dialect, width, onMoves, onIssue) {
  const memory = new WebAssembly.Memory({initial: 16, maximum: 16});
  const state = 2 * 65536;
  const output = state + 4096;
  const input = output + STRIDE * 8192;
  const module = new WebAssembly.Module(binary);
  const {exports} = new WebAssembly.Instance(module, {env: {
    __linear_memory: memory,
    __indirect_function_table: new WebAssembly.Table({initial: 0, element: 'anyfunc'}),
    __stack_pointer: new WebAssembly.Global({value: 'i32', mutable: true}, state),
    sin: Math.sin, cos: Math.cos, atan2: Math.atan2,
    record_issue: onIssue,
    flush_moves: count => onMoves(new Uint8Array(memory.buffer, output, count * STRIDE)),
  }});
  if (exports.init(state, output, Number(dialect === 'Klipper'), width) > output - state) {
    throw new Error('Incompatible parser size');
  }
  return bytes => {
    if (bytes.length > CHUNK) throw new Error('Oversized parser input');
    new Uint8Array(memory.buffer, input, bytes.length).set(bytes);
    return !exports.feed(state, input, bytes.length);
  };
}
