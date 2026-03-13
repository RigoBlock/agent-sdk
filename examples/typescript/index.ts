/**
 * Rigoblock Agent SDK — TypeScript Example
 *
 * Demonstrates calling the Rigoblock Agent Trader API with x402 payments.
 * Requires a wallet with USDC on Base for payment (~$0.01 per request).
 *
 * Setup:
 *   npm install
 *   export PRIVATE_KEY=0x...  # wallet with USDC on Base
 *
 * Usage:
 *   npm run quote              # get a price quote
 *   npm run chat               # get swap calldata for a vault
 */

import { createWalletClient, http } from "viem";
import { base } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { publicActions } from "viem";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import { ExactEvmScheme, toClientEvmSigner } from "@x402/evm";

const BASE_URL = "https://trader.rigoblock.com";

// ── x402 client setup ──────────────────────────────────────────────

function createX402Client(privateKey: `0x${string}`) {
  const account = privateKeyToAccount(privateKey);
  const walletClient = createWalletClient({
    account,
    chain: base,
    transport: http(),
  }).extend(publicActions);

  // IMPORTANT: pass account as first arg (has .address), walletClient as second
  const signer = toClientEvmSigner(account, walletClient);

  const client = new x402Client();
  client.register("eip155:8453", new ExactEvmScheme(signer));
  return new x402HTTPClient(client);
}

// ── x402 payment flow ──────────────────────────────────────────────

async function paidFetch(
  httpClient: x402HTTPClient,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  // First request → 402 Payment Required
  const res = await fetch(url, init);

  if (res.status !== 402) {
    return res;
  }

  // Handle x402 payment
  const body = await res.json();
  const paymentRequired = httpClient.getPaymentRequiredResponse(
    (name: string) => res.headers.get(name),
    body,
  );
  const paymentPayload = await httpClient.createPaymentPayload(paymentRequired);
  const paymentHeaders = httpClient.encodePaymentSignatureHeader(paymentPayload);

  // Retry with payment header
  return fetch(url, {
    ...init,
    headers: { ...Object.fromEntries(new Headers(init?.headers).entries()), ...paymentHeaders },
  });
}

// ── Example: Price Quote ───────────────────────────────────────────

async function getQuote(httpClient: x402HTTPClient) {
  const url = `${BASE_URL}/api/quote?sell=ETH&buy=USDC&amount=1&chain=base`;

  console.log("Fetching quote: 1 ETH → USDC on Base...\n");
  const res = await paidFetch(httpClient, url);
  const data = await res.json();

  console.log("Quote response:");
  console.log(JSON.stringify(data, null, 2));
  return data;
}

// ── Example: Chat (swap calldata) ──────────────────────────────────

async function getSwapCalldata(
  httpClient: x402HTTPClient,
  vaultAddress: string,
  message: string,
) {
  const url = `${BASE_URL}/api/chat`;
  const body = JSON.stringify({
    messages: [{ role: "user", content: message }],
    vaultAddress,
    chainId: 8453,
  });

  console.log(`Chat request: "${message}"\n`);
  const res = await paidFetch(httpClient, url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  const data = await res.json();

  console.log("Chat response:");
  console.log(JSON.stringify(data, null, 2));
  return data;
}

// ── Main ───────────────────────────────────────────────────────────

async function main() {
  const privateKey = process.env.PRIVATE_KEY as `0x${string}`;
  if (!privateKey) {
    console.error("Set PRIVATE_KEY env var (wallet with USDC on Base)");
    process.exit(1);
  }

  const httpClient = createX402Client(privateKey);
  const command = process.argv[2] || "quote";

  if (command === "quote") {
    await getQuote(httpClient);
  } else if (command === "chat") {
    const vault = process.argv[3] || "0xYourVaultAddress";
    const message = process.argv[4] || "swap 0.01 ETH for USDC on Base";
    await getSwapCalldata(httpClient, vault, message);
  } else {
    console.log("Usage: npx tsx index.ts [quote|chat] [vaultAddress] [message]");
  }
}

main().catch(console.error);
