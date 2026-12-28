# Bitpont Route Benchmark

[Review SOL to USDC on Bitpont.com](https://www.bitpont.com/swap/sol/usdc/) · [Check a receipt](https://www.bitpont.com/portfolio/activity/#portfolioSwapReceipt) · [Review route fees](https://www.bitpont.com/fees/)

A better estimate can still deliver less. On Bitpont.com, compare the same exact input on the same network with the same token contracts. Record the quote time, minimum output and fee asset. Treat a stale quote or a missing minimum as a reason to stop.

## Check route coverage

[Inspect the public Base observations](https://www.bitpont.com/api/v1/agent/discovery/swap-observations?network=base) for the observation window, quote attempts and coverage flags. This read sends only the network name. A sample with zero attempts cannot establish a success rate. If `coverage.settlement` is false, the service has no settlement coverage for that sample. Null counts are unknown.

To make this check through [hosted MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/), use Streamable HTTP at `https://www.bitpont.com/api/v1/mcp?catalog=compact`. Clients supporting `mcpServers` can merge the [Bitpont entry](examples/client.json). Keep credentials out of configuration files.

Keep `?catalog=compact` for this example. It exposes three helpers, including a dispatcher. Require approval for each `bitpont_callTool` request. If your client cannot show the target and arguments before approval, use the public observations link above instead.

1. Inspect `bitpont_swapRouteObservations` with `bitpont_getTool`. Confirm a public, read-only lookup with scope `discovery:read` and required field `network`.
2. Review the following arguments for `bitpont_callTool`. Approve only that lookup. Stop if the contract differs or the service is unavailable.

```json
{
  "name": "bitpont_swapRouteObservations",
  "arguments": {
    "network": "base"
  }
}
```

These aggregates cover a server observation window. They cannot establish which route delivered more on a particular trade.

## Check what settled

For a supported Bitpont swap, open **Trade receipt** in Portfolio Activity in the original workspace. Enter the execution ID and choose **Check receipt**. Inspect `bitpont_swapReceipt` through discovery before using a trusted client. Do not send receipts, wallet details or workspace secrets to a public issue or chat.

- Match the transaction, network and token to the reviewed swap. Check finality and compare attributable `actualOutput` with `minimumOutput` in the same token’s base units.
- Check costs paid separately. Avoid subtracting fees already reflected in output a second time.
- Check the recipient and fee asset. Require `fee.state` of `verified` and a present `fee.receivedAmount` before recording collection. Leave missing evidence unknown.

[Receipt verification](https://www.bitpont.com/help/ai-agents/verified-swap-receipts/) · [Recover a lost response](https://www.bitpont.com/developers/agent-recovery/)

## Moving from version 0.2.0

This branch replaces the offline scorer, CLI and simulation with hosted navigation and MCP settings. The HTML file opens links only when selected. The hosted checks do not import historical rounds or reproduce the local simulation. The earlier release and [MIT license](LICENSE) remain unchanged.
