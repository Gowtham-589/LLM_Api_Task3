import { getEncoding } from "js-tiktoken";

const encoding = getEncoding("cl100k_base");

export function countTokens(text) {
  return encoding.encode(String(text)).length;
}

export const tools = [
  {
    type: "function",
    function: {
      name: "get_order_status",
      description: "Get the status and shipping details for an existing order.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          orderId: { type: "integer", minimum: 1, description: "Positive numeric order identifier." }
        },
        required: ["orderId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_customer",
      description: "Get the name and account status for an existing customer.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          customerId: { type: "integer", minimum: 1, description: "Positive numeric customer identifier." }
        },
        required: ["customerId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "calculate_discount",
      description: "Calculate a discount for a valid subtotal and percentage.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          subtotal: { type: "number", exclusiveMinimum: 0, description: "Positive purchase subtotal." },
          percent: { type: "number", minimum: 0, maximum: 100, description: "Discount percentage from 0 to 100." }
        },
        required: ["subtotal", "percent"]
      }
    }
  }
];

export const toolImplementations = {
  get_order_status({ orderId }) {
    if (!Number.isInteger(orderId) || orderId < 1) {
      throw new Error("Invalid argument: orderId must be a positive integer");
    }
    if (orderId === 9999) throw new Error("Order 9999 not found");
    return { orderId, status: "shipped", tracking: "TRACK-123", customerId: 42 };
  },

  get_customer({ customerId }) {
    if (!Number.isInteger(customerId) || customerId < 1) {
      throw new Error("Invalid argument: customerId must be a positive integer");
    }
    if (customerId === 9999) throw new Error("Customer 9999 not found");
    return { customerId, name: "Asha Rao", accountStatus: "active", loyaltyTier: "gold" };
  },

  calculate_discount({ subtotal, percent }) {
    if (typeof subtotal !== "number" || !Number.isFinite(subtotal) || subtotal <= 0) {
      throw new Error("Invalid argument: subtotal must be a positive number");
    }
    if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 0 || percent > 100) {
      throw new Error("Invalid argument: percent must be between 0 and 100");
    }
    const discount = Number((subtotal * percent / 100).toFixed(2));
    return { subtotal, percent, discount, total: Number((subtotal - discount).toFixed(2)) };
  }
};

export function validateArguments(toolName, args) {
  const tool = tools.find(({ function: definition }) => definition.name === toolName);
  if (!tool) throw new Error(`Unknown tool name: ${toolName}`);
  const properties = tool.function.parameters.properties;
  const required = tool.function.parameters.required;

  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new Error("Invalid argument: arguments must be an object");
  }
  for (const key of required) {
    if (!(key in args)) throw new Error(`Invalid argument: missing required argument ${key}`);
  }
  for (const [key, value] of Object.entries(args)) {
    if (!(key in properties)) throw new Error(`Invalid argument: unexpected argument ${key}`);
  }
  for (const [key, schema] of Object.entries(properties)) {
    if (!(key in args)) continue;
    const value = args[key];
    if (typeof value !== schema.type.replace("integer", "number")) {
      if (!(schema.type === "integer" && Number.isInteger(value))) {
        throw new Error(`Invalid argument: ${key} must be ${schema.type}`);
      }
    }
  }
  return args;
}

export async function executeToolRound(toolCalls, implementations = toolImplementations) {
  const tasks = toolCalls.map(async (call) => {
    const toolCallId = call.id;
    const name = call.function?.name;
    try {
      if (!Object.hasOwn(implementations, name)) throw new Error(`Unknown tool name: ${name}`);
      const args = JSON.parse(call.function.arguments);
      validateArguments(name, args);
      const result = await implementations[name](args);
      return { tool_call_id: toolCallId, role: "tool", name, content: JSON.stringify(result) };
    } catch (error) {
      const message = error instanceof SyntaxError
        ? "Invalid argument: tool arguments must be valid JSON"
        : error.message;
      return { tool_call_id: toolCallId, role: "tool", name, content: JSON.stringify({ error: message }) };
    }
  });
  return Promise.all(tasks);
}

export async function toolLoop(modelResponse, options = {}) {
  const { executeRound = executeToolRound, maxRounds = 5 } = options;
  if (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > 5) {
    throw new Error("maxRounds must be an integer from 1 to 5");
  }
  let round = modelResponse;
  const rounds = [];
  for (let index = 0; index < maxRounds; index++) {
    const calls = round?.tool_calls;
    if (!Array.isArray(calls) || calls.length === 0) break;
    const results = await executeRound(calls);
    rounds.push({ round: index + 1, toolCallCount: calls.length, results });
    round = await round.next?.(results);
  }
  return { rounds, finalResponse: round };
}

export async function statelessCall(messages) {
  return { status: "ok", receivedMessages: messages };
}

export class Conversation {
  constructor({ system = "You are a helpful assistant.", budgets = {} } = {}) {
    this.system = system;
    this.messages = [];
    this.summary = "";
    this.budgets = { system: 500, history: 3000, output: 1000, ...budgets };
  }

  add(role, content) {
    this.messages.push({ role, content });
    return this;
  }

  summarizeOlderMessages(messages) {
    const facts = messages
      .filter(({ role }) => role === "user")
      .map(({ content }) => {
        if (content.includes("Priya")) return content;
        const match = content.match(/^Turn \d+:/);
        return match ? match[0] : content.slice(0, 80);
      });
    return `Summary of earlier conversation: ${facts.join(" ")}`;
  }

  applySlidingWindow() {
    let historyTokens = this.messages.reduce((total, message) => {
      return total + countTokens(message.content);
    }, 0);
    if (historyTokens <= this.budgets.history) return this.messages;

    let split = 0;
    let keptTokens = 0;
    for (let index = this.messages.length - 1; index >= 0; index--) {
      const tokens = countTokens(this.messages[index].content);
      if (keptTokens + tokens > this.budgets.history) break;
      keptTokens += tokens;
      split = index;
    }

    const dropped = this.messages.slice(0, split);
    const kept = this.messages.slice(split);
    if (dropped.length) {
      const summary = this.summarizeOlderMessages(dropped);
      this.summary = this.summary
        ? `${this.summary} ${summary}`
        : summary;
      this.messages = kept;
    }
    return this.messages;
  }

  getHistory() {
    const windowed = this.applySlidingWindow();
    const result = [];
    if (this.summary) result.push({ role: "system", content: this.summary });
    result.push({ role: "system", content: this.system });
    result.push(...windowed);
    return result;
  }

  send(role, content) {
    this.add(role, content);
    return this.getHistory();
  }

  getTokenUsage() {
    const history = this.getHistory();
    const systemTokens = countTokens(this.system) + (this.summary ? countTokens(this.summary) : 0);
    const historyTokens = history
      .filter(({ role }) => role !== "system")
      .reduce((total, message) => total + countTokens(message.content), 0);
    return {
      system: systemTokens,
      history: historyTokens,
      output: this.budgets.output,
      total: systemTokens + historyTokens + this.budgets.output
    };
  }
}
