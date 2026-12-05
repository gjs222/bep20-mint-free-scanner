# BSC Mint / MintFree Screener (BEP20 + AgentID Registry Gated)

An automated screener and pipeline that monitors **BNB Smart Chain (BSC, chainId 56)** in real time to detect new **BEP20** token contracts featuring a public **mint / mintFree** entrypoint gated by the official **SPACE ID `.ai` Agent ID Registry**:
```
0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F
```

---

## 🏗️ Architecture & Optimized Sequential Gates (G0 – G6)

Candidate contracts are filtered through an on-chain first pipeline. This preserves BscScan API rate limits by evaluating RPC state before calling explorer endpoints.

```
 [BSC Blocks / Registry Logs / Mint Transfers]
                     │
                     ▼
           [G0: Bytecode Check] (eth_getCode) ───[Fail]──► Drop EOA
                     │
                     ▼
        [G1: BEP20 On-Chain Compliance] ───[Fail]──► Drop Non-BEP20 (NFTs, Routers, Bots)
         (symbol, decimals, totalSupply via RPC)
                     │
                     ▼
       [G2: AgentIdRegistry On-Chain Check] ───[Fail]──► Drop (No 0x60B9... in bytecode/getters)
         (Scan bytecode PUSH20 & on-chain getters)
                     │
                     ▼
        [G3: Explorer Verification & AST] ───[Fail]──► Enqueue for Recheck (1m, 5m, 15m, 60m)
         (BscScan V2 / Sourcify Source Code & AST)
                     │
                     ▼
      [G4: Public Mint/MintFree Parsing] ───[Fail]──► Drop Owner-Only / Restricted
         (mint, mintFree, claim, freeMint)
                     │
                     ▼
         [G5: eth_call Simulation] ───[Fail]──► Mark Inactive (Revert / Cap Reached)
         (Registered Wallet vs Unregistered Control)
                     │
                     ▼
           [G6: Risk Assessment]
         (Score 0–100: Honeypot, unrenounced owner, uncapped mint, blacklist, fee)
                     │
                     ▼
          [Storage & Notifications]
         (SQLite DB, Telegram Bot, Discord Webhook, CLI Table)
```

### Gate Summary Table

| Gate | Check | Source | Why This Order Saves Resources |
|------|-------|--------|--------------------------------|
| **G0** | Bytecode exists | `eth_getCode` | Drops EOAs instantly. |
| **G1** | BEP20 on-chain | `symbol()`, `decimals()`, `totalSupply()` via RPC | Drops non-tokens (NFTs, DEX pools, MEV bots) **before** touching BscScan API. |
| **G2** | AgentIdRegistry on-chain | Bytecode address match (`PUSH20`) & getters | Drops 99.9% of ordinary BEP20 tokens with 0 explorer API calls used. |
| **G3** | Source verified & AST | BscScan / Etherscan V2 / Sourcify | Fetches source code **only** for confirmed BEP20s referencing Agent ID. |
| **G4** | Public mint / mintFree | ABI & AST parsing (filters `onlyOwner`, `onlyRole`) | Drops tokens with owner-only mint privileges. |
| **G5** | Mint simulation | `eth_call` (Registered vs Unregistered wallet) | Verifies runtime gating and marks active/inactive. |
| **G6** | Risk scoring | Source code + ABI + PancakeSwap LP | Scores contract risks (0–100). |

---

## 💻 CLI Commands

```bash
# 1. Screen an individual address on demand
npm run screen 0x55d398326f99059fF775485246999027B3197955

# 2. Start live scanner
npm run scan

# 3. Process unverified re-checks
npm run recheck

# 4. Show database candidate report table
npm run report

# 5. Run vitest test suite
npm run test
```
