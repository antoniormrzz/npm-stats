---
title: "9 Best JS/TS Libraries for Custom AI Harnesses in December 2026"
description: "Compare 9 JavaScript and TypeScript AI harness libraries across local/BYOK frameworks and lab SDKs, with pricing, tradeoffs, and 1-year npm growth."
pubDate: 2026-12-17
heroImage: "/blog-assets/js-ts-ai-harness-libraries-december-2026/hero.351630c8cc.webp"
heroAlt: "Logos of Vercel AI SDK, LangGraph, Ollama, OpenAI, and Claude on a dark slate circuit background"
ogImage: "/blog-assets/js-ts-ai-harness-libraries-december-2026/og.b18104d59a.jpg"
packages:
  - "ai"
  - "@langchain/langgraph"
  - "ollama"
  - "llamaindex"
  - "@mastra/core"
  - "@voltagent/core"
  - "@openai/agents"
  - "@anthropic-ai/claude-agent-sdk"
  - "@google/adk"
comparisonPackages:
  - "ai"
  - "@langchain/langgraph"
  - "ollama"
  - "@openai/agents"
  - "@anthropic-ai/claude-agent-sdk"
tags:
  - "ai"
  - "agents"
  - "typescript"
  - "llm"
---

Calling an LLM endpoint once is easy. Turning that model into a reliable worker that reads files, runs tools, recovers from broken JSON, and stops before burning $40 in runaway tokens is the job of an AI harness. By December 2026, the TypeScript ecosystem around custom agent loops has split cleanly into two camps: vendor-neutral libraries you wire to local weights or your own API keys, and official lab SDKs built tightly around a single company's models.

We ordered the nine libraries below in two parts, starting with six local and bring-your-own-key (BYOK) frameworks ranked by popularity, followed by three official model-company SDKs. Read the full engineering breakdown below, or [jump to the growth comparison](#growth-comparison) at the end.

## What is an AI harness, and why build your own?

A model by itself only predicts the next chunk of text or tool-call JSON. An AI harness is the surrounding TypeScript execution loop that actually drives work to completion. In practice, that runtime owns six jobs: assembling prompts and active context, validating tool arguments against schemas, executing side effects (shell commands, SQL queries, HTTP calls, or browser clicks), gating dangerous actions behind permissions, compacting or checkpointing conversation state when context fills up, and enforcing hard stop conditions.

Teams write custom harnesses when off-the-shelf coding CLIs or SaaS chatbots do not fit their domain boundaries. Common production workloads include automated pull-request reviewers wired into private monorepo rules, incident triage bots querying logs and feature flags, support or finance workflows that pause for human approval before issuing refunds, air-gapped local document processors, and visual desktop or browser operators that click through legacy internal web apps without APIs.

| Library | Category | License & Cost Model | Free Tier? | Best For |
| :--- | :--- | :--- | :--- | :--- |
| `ai` | Local / BYOK | Apache-2.0, 100% free OSS | Yes ($0 with local models) | Streaming Next.js/Node tool loops across any provider |
| `@langchain/langgraph` | Local / BYOK | MIT, free OSS + optional cloud | Yes (OSS free; LangSmith free dev tier) | Stateful cyclic graphs, DB checkpoints, human approvals |
| `ollama` | Local / BYOK | MIT, 100% free OSS | Yes ($0 local offline execution) | Zero-cost local tool loops on open-weight models |
| `llamaindex` | Local / BYOK | MIT, free OSS + optional SaaS | Yes (OSS free; LlamaCloud free credits) | Document-heavy RAG pipelines and typed event workflows |
| `@mastra/core` | Local / BYOK | Apache-2.0 core (open-core EE) | Yes (core free; Mastra Cloud free tier) | Full-stack TS apps wanting memory, MCP, and local Studio UI |
| `@voltagent/core` | Local / BYOK | MIT, free OSS + optional cloud | Yes (OSS free; VoltOps free dev tier) | Built-in step tracing and multi-agent debugging |
| `@openai/agents` | Company SDK | MIT SDK, paid OpenAI API tokens | No permanent API free tier | Multi-agent handoffs, guardrails, and Realtime voice on OpenAI |
| `@anthropic-ai/claude-agent-sdk` | Company SDK | MIT client (Anthropic Terms) | No API free tier (prepaid credits) | Embedding Claude Code's bash, file, and MCP loop in Node |
| `@google/adk` | Company SDK | Apache-2.0 SDK, Gemini/Vertex API | Yes (Google AI Studio free Flash tier) | Code-first Gemini agent trees with a free prototyping tier |

## Part 1: Local and Bring-Your-Own-Key Harnesses

Libraries in this first group keep your execution loop portable. You can point them at OpenAI or Anthropic with an API key today, swap to DeepSeek or Qwen through OpenRouter tomorrow, or run completely offline against Ollama on a MacBook without rewriting your tool definitions.

## 1. Vercel AI SDK (`ai`)

`ToolLoopAgent` turned Vercel's streaming toolkit into the default lightweight harness for TypeScript backends and full-stack web apps. Instead of forcing you into a graph DSL, you pass Zod-validated tools and a `stopWhen` rule like `stepCountIs(8)`, and the SDK runs the model-to-tool loop while streaming typed UI updates or returning structured steps.

Pricing is refreshingly clean. The `ai` package and its provider adapters ship under Apache-2.0 at zero cost, with no hosted tax or telemetry lock-in. You pay whatever model API key you plug in, or $0 if you connect a local Ollama or LM Studio server.

State persistence is the main gap. If a Node worker crashes on step four of a twenty-step research task, `ai` has no built-in Postgres checkpointer or queue runner to resume mid-flight. Skip it for multi-hour background jobs unless you pair it with your own database or durable workflow engine.

```ts
import { ToolLoopAgent, stepCountIs, tool } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";

const auditAgent = new ToolLoopAgent({
  model: openai("gpt-4o"),
  instructions: "Check package health before recommending upgrades.",
  tools: {
    readManifest: tool({
      description: "Read dependencies from package.json",
      inputSchema: z.object({ path: z.string() }),
      execute: async ({ path }) => ({ path, deps: ["zod", "ai"] }),
    }),
  },
  stopWhen: stepCountIs(5),
});

const result = await auditAgent.generate({ prompt: "Audit ./package.json" });
console.log(result.text);
```

Official docs: [ai-sdk.dev](https://ai-sdk.dev) · Package stats: [ai on npmstats](/package/ai)

## 2. LangGraph.js (`@langchain/langgraph`)

Long-running agents eventually need pause buttons, rollback points, and deterministic branching. LangGraph.js models your harness as an explicit state machine (`StateGraph`) where every node transition can be saved to SQLite, Postgres, or memory, letting a workflow pause for human Slack approval and resume hours later from the exact thread checkpoint.

The core `@langchain/langgraph` package is MIT-licensed and free to self-host with local Ollama models or any commercial API key. LangChain monetizes through LangSmith tracing and hosted LangGraph Platform deployments, both of which include a free developer tier before paid team seats kick in.

Expect real ceremony in return. Defining custom state reducers and nested TypeScript generics takes far more boilerplate than spinning up a simple tool loop. For a three-tool chatbot that finishes in four seconds, LangGraph is overkill.

```ts
import {
  StateGraph,
  MessagesAnnotation,
  MemorySaver,
  START,
  END,
} from "@langchain/langgraph";
import { ChatOpenAI } from "@langchain/openai";

const model = new ChatOpenAI({ model: "gpt-4o-mini", temperature: 0 });

const graph = new StateGraph(MessagesAnnotation)
  .addNode("agent", async (state) => ({
    messages: [await model.invoke(state.messages)],
  }))
  .addEdge(START, "agent")
  .addEdge("agent", END)
  .compile({ checkpointer: new MemorySaver() });

const out = await graph.invoke(
  { messages: [{ role: "user", content: "Check ticket ENG-42" }] },
  { configurable: { thread_id: "triage-42" } },
);
```

Official docs: [LangGraph.js docs](https://langchain-ai.github.io/langgraphjs/) · Package stats: [@langchain/langgraph on npmstats](/package/@langchain/langgraph)

## 3. Ollama JS (`ollama`)

Running open-weight models locally eliminates per-token anxiety when testing aggressive multi-step loops. The official `ollama` client connects directly to a local Ollama daemon over HTTP, supporting native `tools` schemas and streaming responses with models like Qwen, DeepSeek, Llama, and Gemma.

Everything here is MIT-licensed and 100% free when executed on your own hardware. No account, no credit card, and no data leaves your machine. Ollama offers an optional paid cloud tier for remote GPU offloading, though local inference remains unrestricted.

You are buying a raw socket to the model, not an orchestration framework. Retries, malformed JSON recovery, max-iteration guards, and context truncation are completely up to your own `while` loop. Smaller 7B and 8B local models also stumble on deeply nested tool schemas that frontier cloud APIs handle easily.

```ts
import ollama from "ollama";

const tools = [
  {
    type: "function" as const,
    function: {
      name: "diskFreeGb",
      description: "Return free disk space in gigabytes for a mount path",
      parameters: {
        type: "object",
        required: ["mount"],
        properties: { mount: { type: "string" } },
      },
    },
  },
];

const messages: Array<{ role: string; content: string }> = [
  { role: "user", content: "How much space is left on /?" },
];
const res = await ollama.chat({ model: "llama3.1", messages, tools });
if (res.message.tool_calls?.length) {
  messages.push({ role: "tool", content: "148" });
}
```

Official repo: [github.com/ollama/ollama-js](https://github.com/ollama/ollama-js) · Package stats: [ollama on npmstats](/package/ollama)

## 4. LlamaIndex.TS (`llamaindex`)

Most harnesses treat document retrieval as an afterthought bolted onto a generic search tool. LlamaIndex.TS flips that priority, pairing `@llamaindex/workflow`'s event-driven `agent()` runtime with chunkers, vector store connectors, rerankers, and Zod `responseFormat` enforcement built for messy enterprise PDFs and knowledge bases.

Core TypeScript packages (`llamaindex` and `@llamaindex/workflow`) are MIT-licensed and free to run with local Ollama embeddings or BYOK cloud keys. Their optional LlamaCloud and LlamaParse document-parsing service runs on a freemium credit model with a free starter allowance and paid production plans.

Install weight is the obvious downside. Pulling LlamaIndex into a repo that only needs shell tools and GitHub API calls adds unnecessary baggage, and TypeScript docs occasionally lag behind new features landing in the flagship Python library first.

```ts
import { tool } from "llamaindex";
import { agent } from "@llamaindex/workflow";
import { openai } from "@llamaindex/openai";
import { z } from "zod";

const runbookTool = tool(
  ({ service }: { service: string }) => `Restart ${service} via systemd.`,
  {
    name: "lookupRunbook",
    description: "Read the recovery step for an internal service",
    parameters: z.object({ service: z.string() }),
  },
);

const opsAgent = agent({
  tools: [runbookTool],
  llm: openai({ model: "gpt-4o-mini" }),
});

const reply = await opsAgent.run("How do we recover billing-worker?");
```

Official docs: [ts.llamaindex.ai](https://ts.llamaindex.ai) · Package stats: [llamaindex on npmstats](/package/llamaindex)

## 5. Mastra (`@mastra/core`)

Mastra targets TypeScript teams tired of duct-taping five separate packages together for tool loops, LibSQL or Postgres conversation memory, deterministic workflows, MCP servers, and local trace inspection. Spinning up Mastra Studio locally gives you an interactive browser playground to watch every tool call and prompt mutation live during development.

Licensing follows an open-core split. `@mastra/core` is free under Apache-2.0 and works with your own API keys or local endpoints, while enterprise governance modules use a commercial Mastra Enterprise license. Optional Mastra Cloud hosting includes a free tier alongside usage-based paid plans.

Opinionated project structure is where friction shows up. Mastra wants to sit at the center of your architecture via a `new Mastra(...)` registry and multiple `@mastra/*` sibling packages, and fast major-version iteration has broken upgrading teams more than once. Avoid it if you just want one small helper function inside an existing Express route.

```ts
import { Agent } from "@mastra/core/agent";

export const reviewer = new Agent({
  id: "pr-reviewer",
  name: "PR Reviewer",
  instructions: "Flag breaking SQL migrations and missing rollback steps.",
  model: "openai/gpt-4o",
});

const report = await reviewer.generate("Review migration 0042_drop_legacy_idx.sql");
console.log(report.text);
```

Official site: [mastra.ai](https://mastra.ai) · Package stats: [@mastra/core on npmstats](/package/@mastra/core)

## 6. VoltAgent (`@voltagent/core`)

Debugging why a multi-agent supervisor delegated a task twice usually means grepping raw JSON logs. VoltAgent builds step-level execution telemetry and supervisor-subagent routing straight into `@voltagent/core`, letting you inspect state transitions, memory reads, and tool latencies from day one.

The framework itself is MIT-licensed and free to run against any BYOK model provider or local server. Its companion VoltOps observability console is optional and freemium, offering a free developer tier with paid seats for larger teams.

Ecosystem depth still trails older rivals. You get fewer community storage adapters and battle-scarred edge-case answers on GitHub than you do with Vercel AI SDK or LangGraph, and the nicest visual debugging workflows naturally nudge you toward signing up for VoltOps.

```ts
import { Agent } from "@voltagent/core";

const triager = new Agent({
  name: "AlertTriager",
  instructions: "Summarize PagerDuty alerts into root-cause hypotheses.",
  model: "openai/gpt-4o-mini",
});

const summary = await triager.generateText("High 5xx rate on checkout-api");
console.log(summary.text);
```

Official site: [voltagent.dev](https://voltagent.dev) · Package stats: [@voltagent/core on npmstats](/package/@voltagent/core)

## Part 2: Official Model-Company Harnesses

Sometimes portability matters less than squeezing every capability out of one frontier lab's runtime. The three official SDKs below come directly from model builders, trading cross-vendor neutrality for first-party features like built-in bash sandboxes, native voice loops, or multi-agent orchestration trees.

## 7. OpenAI Agents SDK (`@openai/agents`)

Evolving out of OpenAI's earlier Swarm experiments, `@openai/agents` keeps multi-agent orchestration surprisingly small: `Agent` definitions, Zod `tool()` wrappers, `handoffs` between specialists, input/output guardrails, MCP integration, and built-in Realtime voice agent primitives.

The npm package is free under the MIT license, though OpenAI's API has **no permanent free tier**. Every test run bills pay-as-you-go tokens (and container fees if you invoke hosted Code Interpreter sandboxes), unless you offset usage with recurring API credits bundled into eligible ChatGPT Pro or Business plans.

Vendor coupling is the price of admission. While custom model adapters exist on paper, the cleanest tracing, structured outputs, and Responses API state features assume you are paying OpenAI end to end.

```ts
import { Agent, run, tool } from "@openai/agents";
import { z } from "zod";

const checkQuota = tool({
  name: "check_quota",
  description: "Read remaining tenant quota",
  parameters: z.object({ tenantId: z.string() }),
  execute: async ({ tenantId }) => JSON.stringify({ tenantId, remaining: 420 }),
});

const billingAgent = new Agent({
  name: "BillingHelper",
  model: "gpt-4o",
  instructions: "Verify tenant quota before suggesting plan changes.",
  tools: [checkQuota],
});

const res = await run(billingAgent, "Check quota for tenant acme-prod");
```

Official docs: [openai.github.io/openai-agents-js](https://openai.github.io/openai-agents-js/) · Package stats: [@openai/agents on npmstats](/package/@openai/agents)

## 8. Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`)

Rather than asking every developer to reinvent file-editing tools, glob search, bash execution, permission hooks, and context compaction from scratch, Anthropic packaged the exact engine powering Claude Code into `@anthropic-ai/claude-agent-sdk` (renamed from `@anthropic-ai/claude-code` in late 2025). Calling `query()` gives your Node app an autonomous coding and operations harness out of the box.

The TypeScript client publishes under MIT alongside Anthropic's Commercial Terms of Service, and there is **no free API tier**. You must prepay Anthropic API credits for token usage; teams opting into Anthropic's hosted Claude Managed Agents cloud runtime also pay an active session-hour fee (~$0.08/hour) on top of tokens.

Forget about swapping models here. It runs Claude exclusively, and spawning a full filesystem-capable agent session carries heavier runtime overhead than firing a stateless HTTP chat completion. Do not pick it for lightweight browser edge functions.

```ts
import { query } from "@anthropic-ai/claude-agent-sdk";

for await (const message of query({
  prompt: "Scan src/ for unused exports and summarize safe deletions.",
})) {
  if (message.type === "result") {
    console.log(message.result);
  }
}
```

Official repo: [github.com/anthropics/claude-agent-sdk-typescript](https://github.com/anthropics/claude-agent-sdk-typescript) · Package stats: [@anthropic-ai/claude-agent-sdk on npmstats](/package/@anthropic-ai/claude-agent-sdk)

## 9. Google Agent Development Kit (`@google/adk`)

Google's Agent Development Kit brings structured composition primitives (`LlmAgent`, `SequentialAgent`, `ParallelAgent`, `LoopAgent`, plus `@google/adk-devtools`) to TypeScript without hiding control flow inside magic prompts. If your architecture splits work across deterministic parallel workers and a Gemini coordinator, ADK maps cleanly to code.

The SDK is free under Apache-2.0, and unlike OpenAI or Anthropic, Google offers a **real free API tier** through Google AI Studio on Gemini Flash and Flash-Lite models with no credit card required. One catch deserves attention: prompts sent on the unpaid AI Studio tier can be used by Google to improve its products, so production customer data belongs on a paid billing account or Vertex AI.

TypeScript remains the younger sibling in Google's docs. Python ADK tutorials and third-party blog posts still outnumber TypeScript examples three to one, so expect occasional source-reading in `node_modules` when customizing advanced runner hooks.

```ts
import { FunctionTool, LlmAgent } from "@google/adk";
import { z } from "zod";

const serverClock = new FunctionTool({
  name: "serverClock",
  description: "Return UTC timestamp for audit logs",
  parameters: z.object({ region: z.string() }),
  execute: async ({ region }) => ({ region, utc: new Date().toISOString() }),
});

export const auditor = new LlmAgent({
  name: "audit_helper",
  model: "gemini-2.5-flash",
  instruction: "Stamp regional checks using serverClock.",
  tools: [serverClock],
});
```

Official docs: [google.github.io/adk-docs](https://google.github.io/adk-docs/) · Package stats: [@google/adk on npmstats](/package/@google/adk)

## Growth comparison

![1-year npm download growth comparing ai, @langchain/langgraph, ollama, @openai/agents, and @anthropic-ai/claude-agent-sdk across complete calendar months in 2026](/blog-assets/js-ts-ai-harness-libraries-december-2026/growth.9794be4a8e.webp)

Because `/compare` plots up to five packages at once, this chart tracks the three highest-volume local/BYOK packages (`ai`, `@langchain/langgraph`, and `ollama`) alongside the two fastest-moving official lab harnesses (`@openai/agents` and `@anthropic-ai/claude-agent-sdk`) across complete calendar months from `2026-01-01` through `2026-11-01`.

- **Lab-native agent harnesses exploded in 2026:** `@anthropic-ai/claude-agent-sdk` posted the steepest climb on the board at **1,317.1%**, driven by teams embedding Claude Code's ready-made file, bash, and MCP loop straight into CI pipelines and internal developer tooling rather than maintaining custom shell tools by hand.
- **OpenAI and Vercel grew nearly neck-and-neck:** `@openai/agents` finished up **683.9%**, narrowly ahead of `ai` at **641.8%**. Seeing `ai` expand over sixfold from an already massive install base shows how many TypeScript teams still default to a vendor-neutral `ToolLoopAgent` layer for user-facing apps.
- **Stateful graphs and local tool loops kept compounding:** `@langchain/langgraph` grew **355.1%** and `ollama` rose **198.3%** over the same eleven-month window, confirming steady demand for checkpointed state machines and zero-bill local inference even as frontier lab SDKs surged.

Want to test other combinations, switch to raw download totals, or plug `@mastra/core` or `@google/adk` into the chart? [Open this comparison on npmstats](/compare?a=ai&b=%40langchain%2Flanggraph&c=ollama&d=%40openai%2Fagents&e=%40anthropic-ai%2Fclaude-agent-sdk&period=last-year&mode=growth).
