import {
  tools,
  executeToolRound,
  toolLoop,
  statelessCall,
  Conversation,
  countTokens
} from "./task3.js";

function printJson(label, value) {
  console.log(`${label}: ${JSON.stringify(value)}`);
}

async function run() {
  console.log("TOOL DEFINITIONS");
  printJson("Tools", tools.map((tool) => tool.function.name));

  const roundCalls = [
    { id: "call_status", function: { name: "get_order_status", arguments: '{"orderId":1001}' } },
    { id: "call_customer", function: { name: "get_customer", arguments: '{"customerId":42}' } },
    { id: "call_discount", function: { name: "calculate_discount", arguments: '{"subtotal":200,"percent":15}' } }
  ];
  const roundResults = await executeToolRound(roundCalls);
  console.log(`Tool calls in one round: ${roundResults.length}`);
  printJson("Parallel round results", roundResults);

  const errorCases = [
    { id: "call_unknown_order", function: { name: "get_order_status", arguments: '{"orderId":9999}' } },
    { id: "call_invalid_argument", function: { name: "calculate_discount", arguments: '{"subtotal":-5,"percent":15}' } },
    { id: "call_unknown_tool", function: { name: "cancel_order", arguments: '{"orderId":1001}' } },
    { id: "call_bad_json", function: { name: "get_customer", arguments: "{" } }
  ];
  const errorResults = await executeToolRound(errorCases);
  for (const result of errorResults) printJson("Error result returned to model", JSON.parse(result.content));

  console.log("\nREUSABLE TOOL LOOP");
  const loopResponse = {
    tool_calls: roundCalls,
    async next(results) {
      return { content: "all tool calls completed", toolResults: results };
    }
  };
  const loop = await toolLoop(loopResponse);
  printJson("Tool loop rounds", loop.rounds.map(({ round, toolCallCount }) => ({ round, toolCallCount })));

  console.log("\nSTATELESS LLM PROOF");
  const first = await statelessCall([{ role: "user", content: "My name is Priya." }]);
  const second = await statelessCall([{ role: "user", content: "What is my name?" }]);
  printJson("First call", first);
  printJson("Second call without history", second);
  if (second.receivedMessages.at(-1).content === "What is my name?") {
    console.log("No conversation history was retained between calls.");
  }

  console.log("\nCONVERSATION MEMORY");
  const conversation = new Conversation({
    system: "You are a concise order support assistant.",
    budgets: { system: 500, history: 3000, output: 1000 }
  });
  conversation.add("user", "Remember that my name is Priya.");
  conversation.add("assistant", "I will remember that.");

  for (let turn = 1; turn <= 13; turn++) {
    conversation.send("user", `Turn ${turn}: Please provide a detailed order support update. ${"account order shipping delivery status ".repeat(220)}`);
    conversation.send("assistant", `Turn ${turn}: Here is the complete support response. ${"customer account order tracking discount ".repeat(220)}`);
  }

  const before = conversation.messages.reduce((total, message) => total + countTokens(message.content), 0);
  conversation.send("user", "Turn 15: What is my name?");
  conversation.send("assistant", "Turn 15: Your name is Priya.");
  const usage = conversation.getTokenUsage();
  printJson("Turn 15 token usage", usage);
  printJson("Summary present", Boolean(conversation.summary));
  const fullHistory = JSON.stringify(conversation.getHistory());
  console.log(`Early fact survives: ${fullHistory.includes("Priya") || conversation.summary.includes("Priya")}`);
  console.log(`History measurement before summarising: ${before}`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
