# BSC Mint / MintFree Screener (BEP20 + AgentID Registry Gated)

An automated, read-only screener that monitors **BNB Smart Chain (BSC, `chainId: 56`)** in real time to detect **BEP20** token contracts with a public **mint / mintFree** entrypoint gated by the **SPACE ID `.ai` Agent ID Registry**:

```text
0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F
```

---

## Key Features

- **On-Chain First Pipeline (G0–G6):** Filters out EOAs, unrelated contracts, and non-gated tokens via RPC before touching explorer APIs.
- **0 ms In-Memory Bytecode Pre-Filter:** Drops contracts whose runtime bytecode has no target registry address, registry getter selector, or EIP-1967 proxy slot before making any Multicall3 or BscScan requests.
- **Multicall3 Batching:** Bundles `symbol()`, `decimals()`, `name()`, `totalSupply()`, and `balanceOf()` into a single RPC roundtrip.
- **Dual Verification Source:** Uses BscScan / Etherscan V2 API with an automatic **Sourcify** open-verification fallback (works even without an explorer API key).
- **AST + Runtime Simulation:** Parses Solidity AST with `@solidity-parser/parser` to filter out `onlyOwner` / `onlyRole` mints and simulates `eth_call` using registered vs. unregistered control wallets.
- **Risk Scoring (0–100):** Flags uncapped owner mints, pause/blacklist functions, adjustable taxes, unrenounced ownership, upgradeable proxies, dangerous opcodes (`selfdestruct` / `delegatecall`), and missing PancakeSwap V2 WBNB LP.
- **Notifications & Storage:** Persists candidates, gate results, and recheck queues in built-in SQLite (`node:sqlite`, Node 22+) and sends alerts to **Telegram**, **Discord**, and the console.

---

## Architecture & Gate Pipeline (G0–G6)

```text
 [BSC Block Scan / Registry Logs / Transfer(0x0) Events]
                     │
                     ▼
        [G0: Bytecode Check (eth_getCode)] ──[Fail]──► Drop EOA
                     │
                     ▼
     [Bytecode Pre-Filter (In-Memory, 0 ms)] ──[Fail]──► Drop (No 0x60B9..., getter, or proxy)
                     │
                     ▼
    [G1: BEP20 On-Chain (Multicall3 Batch)] ──[Fail]──► Drop Non-BEP20
                     │
                     ▼
    [G2: AgentIdRegistry On-Chain Check] ─────[Fail]──► Drop (Unconfirmed registry ref)
                     │
                     ▼
   [G3: Explorer Verification & AST Check] ───[Fail]──► Enqueue Recheck (1m, 5m, 15m, 60m)
        (BscScan V2 / Sourcify fallback)
                     │
                     ▼
    [G4: Public Mint / MintFree Parsing] ─────[Fail]──► Drop Owner-Only / Restricted
                     │
                     ▼
        [G5: eth_call Mint Simulation] ───────[Fail]──► Mark INACTIVE
      (Registered vs. Unregistered Wallet)
                     │
                     ▼
          [G6: Risk Assessment (0–100)]
                     │
                     ▼
       [SQLite DB + Telegram / Discord / CLI]
```

### Gate Summary

| Gate | Check | Source | Behavior on Fail |
|------|-------|--------|------------------|
| **G0** | Contract bytecode exists | `eth_getCode` | Drop immediately (EOA) |
| **Pre-Filter** | Registry bytes, getter selector, or EIP-1967 slot | In-memory bytecode scan | Drop in 0 ms before Multicall3 / BscScan |
| **G1** | BEP20 compliance | Multicall3 (`symbol`, `decimals`, `name`, `totalSupply`, `balanceOf`) | Drop non-BEP20 |
| **G2** | AgentIdRegistry reference | Bytecode `PUSH20`, public getters, EIP-1967 impl | Drop if no match |
| **G3** | Verified source & AST | BscScan V2 API / Sourcify | Drop & schedule recheck (`1, 5, 15, 60` min) |
| **G4** | Public mint / mintFree | ABI + AST modifier check (`onlyOwner`, `onlyRole`, etc.) | Drop restricted-only mints |
| **G5** | Mint simulation | `eth_call` + `estimateGas` (registered vs. control wallet) | Mark `INACTIVE` if reverted |
| **G6** | Risk scoring | Source code, ABI, `owner()`, PancakeSwap V2 factory | Score `0–100` (non-blocking) |

---

## Requirements

- **Node.js 22+** (uses built-in `node:sqlite`, no C++ build tools required)
- **npm**

---

## Quick Start

### 1. Clone & Install

```bash
git clone https://github.com/gjs222/bep20-mint-free-scanner.git
cd bep20-mint-free-scanner
npm install
npm run build
```

### 2. Configure Environment (`.env`)

Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

```env
# BscScan / Etherscan v2 API Key (optional: Sourcify fallback is used if omitted)
BSCSCAN_API_KEY=

# Telegram Notifier
TG_TOKEN=
TG_CHAT=

# Discord Webhook (optional)
DISCORD_WEBHOOK_URL=

# Custom BSC RPC endpoint (e.g. Ankr / QuickNode / NodeReal)
BSC_RPC_URL=https://bsc-rpc.publicnode.com
```

> **Note:** Never commit `.env` or private keys. `.env`, `data/`, `dist/`, and `node_modules/` are excluded in `.gitignore`.

### 3. Review `config.yaml`

Adjust screening thresholds, RPC fallbacks, discovery toggles, and recheck schedule in `config.yaml`:

```yaml
chain_id: 56
registry_address: "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F"
min_confidence: "MEDIUM" # LOW, MEDIUM, or HIGH
recheck_schedule_minutes: [1, 5, 15, 60]
rpc_urls:
  - "https://bsc-rpc.publicnode.com"
  - "https://binance.llamarpc.com"
```

---

## CLI Commands

```bash
# Screen a single contract address through gates G0–G6
npm run screen 0x55d398326f99059fF775485246999027B3197955

# Start live BSC scanner (block creations, registry logs, Transfer(0x0) events)
npm run scan

# Process scheduled rechecks for unverified contracts
npm run recheck

# Print ranked table of qualified candidates from SQLite
npm run report

# Run unit tests (Vitest)
npm test
```

---

## Project Structure

```text
├── config.yaml              # Pipeline thresholds, discovery, RPC & DB settings
├── .env.example             # Environment variable template
├── fixtures/                # Solidity test fixtures (positive, wrong-registry, owner-only)
├── test/                    # Vitest unit tests for gates & SQLite storage
└── src/
    ├── index.ts             # CLI entry point (screen, scan, recheck, report)
    ├── config/              # YAML + .env loader with Zod validation
    ├── types/               # TypeScript interfaces for config, gates & candidates
    ├── rpc/                 # Viem Multicall3 RPC manager & BscScan/Sourcify client
    ├── gates/               # Sequential gates G0–G6 & pipeline orchestrator
    ├── discovery/           # Block scanner, registry watcher, mint watcher & queue
    ├── storage/             # SQLite persistence (node:sqlite)
    └── notifier/            # Console, Telegram, and Discord notifiers
```

---

## Operational Security

- **Read-Only by Design:** Executes only `eth_getCode`, `eth_getStorageAt`, `eth_call`, `eth_estimateGas`, and explorer read APIs.
- **No Private Keys:** Does not require or store any signing keys.
