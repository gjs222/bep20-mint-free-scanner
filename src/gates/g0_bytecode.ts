import { RpcManager } from '../rpc/client.js';
import { GateResult } from '../types/gates.js';

export async function checkBytecode(
  rpcManager: RpcManager,
  address: `0x${string}`
): Promise<GateResult> {
  const checkedAt = new Date().toISOString();

  try {
    const bytecode = await rpcManager.getBytecode(address);

    if (!bytecode || bytecode === '0x' || bytecode === '0x0') {
      return {
        gate: 'G0_BYTECODE',
        passed: false,
        message: 'No bytecode found (address is an EOA or contract is self-destructed/not deployed)',
        details: { bytecodeLength: 0 },
        checkedAt,
      };
    }

    const byteLength = (bytecode.length - 2) / 2;

    return {
      gate: 'G0_BYTECODE',
      passed: true,
      message: `Bytecode verified (${byteLength} bytes)`,
      details: {
        bytecodeLength: byteLength,
        bytecodePrefix: bytecode.slice(0, 32),
      },
      checkedAt,
    };
  } catch (err: any) {
    return {
      gate: 'G0_BYTECODE',
      passed: false,
      message: `RPC error checking bytecode: ${err.message}`,
      error: err.message,
      details: {},
      checkedAt,
    };
  }
}
