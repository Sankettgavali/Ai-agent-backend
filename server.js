// server.js
import "dotenv/config";
import express from "express";
import bodyParser from "body-parser";
import { GoogleGenAI, Type } from "@google/genai";
import { getSession,createSession } from "./sessions.js";

import {
  ensureIntent,
  chooseWithUCB,
  updateReward,
  readAll,
} from "./mapping_rl.js";

import {
  getSum,
  getTime,
  getOrderStatus,
  getOrderLocation,
  createRefundTicket,
  contactSupport,
} from "./functions.js";

const app = express();
app.use(bodyParser.json());

// -----------------------------------------------------
// 1. Gemini Client (using @google/genai)
// -----------------------------------------------------
const ai = new GoogleGenAI({
  apiKey: 'AIzaSyAAmQLBIsudqgiEw6P2suZRxudhn-mseRo',
});

// -----------------------------------------------------
// 2. Register ALL your functions
// -----------------------------------------------------
const FUNCTIONS = {
  get_sum: getSum,
  get_time: getTime,
  get_order_status: getOrderStatus,
  get_order_location: getOrderLocation,
  create_refund_ticket: createRefundTicket,
  contact_support: contactSupport,
};

// Gemini function declarations using Type from @google/genai
const FN_DECLARATIONS = [
  {
    name: "get_sum",
    description: "Returns the sum of two numbers.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        a: { type: Type.NUMBER },
        b: { type: Type.NUMBER },
      },
      required: ["a", "b"],
    },
  },
  {
    name: "get_time",
    description: "Returns time for country.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        country: { type: Type.STRING },
      },
      required: ["country"],
    },
  },
  {
    name: "get_order_status",
    description: "Fetch order status.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING },
      },
      required: ["orderId"],
    },
  },
  {
    name: "get_order_location",
    description: "Fetch GPS location for order.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING },
      },
      required: ["orderId"],
    },
  },
  {
    name: "create_refund_ticket",
    description: "Create refund request.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING },
        reason: { type: Type.STRING },
      },
      required: ["orderId", "reason"],
    },
  },
  {
    name: "contact_support",
    description: "Connect user to support.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        userId: { type: Type.STRING },
        message: { type: Type.STRING },
      },
      required: ["userId", "message"],
    },
  },
];



function extractJSON(text) {
  try {
    // Attempt direct JSON parse
    return JSON.parse(text);
  } catch (err) {}

  // Remove code fences
  text = text.replace(/```json|```/gi, "").trim();

  // Find first JSON block using regex
  const match = text.match(/\{[\s\S]*\}$/);
  if (!match) return null;

  try {
    return JSON.parse(match[0]);
  } catch (err) {
    return null;
  }
}

// -----------------------------------------------------
// /chat endpoint
// -----------------------------------------------------
app.post("/chat", async (req, res) => {
  try {
      const { message, userId } = req.body;

      if (!userId) {
        return res.status(400).json({ error: "userId required" });
      }

      let session = getSession(userId);
      console.log("session:",session)
      if (!session) session = createSession(userId);

      console.log("history:",session.history)

      // Add user message to history
      session.history.push({ role: "user", message });

    // -----------------------------------------------------
    // STEP 1 — Ask Gemini for intent + candidate functions
    // -----------------------------------------------------
    const intentResponse = await ai.models.generateContent({
      model: "gemini-2.0-flash", // correct model for @google/genai
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `
User said: "${message}"

TASK:
1. Extract intent name
2. Select possible function names ONLY from this list:
   ${Object.keys(FUNCTIONS)}
3. Extract arguments for these functions

OUTPUT STRICT JSON:
{
  "intent": "...",
  "function_candidates": ["fn1","fn2"],
  "args": {...}
}
`,
            },
          ],
        },
      ],
      config: {
        tools: [{ functionDeclarations: FN_DECLARATIONS }],
      },
    });

    // const intentText = intentResponse; // @google/genai uses .text()
    const cleaned = intentResponse.candidates[0].content.parts[0].text;

    let parsed;
    try {
      parsed = extractJSON(cleaned);
    } catch (err) {
      return res.json({
        escalate: true,
        message: "Parsing failed. Escalating to human agent.",
      });
    }
  
    let { intent, function_candidates, args } = parsed;

    if (!function_candidates || function_candidates.length === 0) {
      return res.json({
        escalate: true,
        message: "No function match found. Escalating to human agent.",
      });
    }

    // -----------------------------------------------------
    // STEP 2 — RL-UCB selection
    // -----------------------------------------------------
    ensureIntent(intent, function_candidates);
    const bestFn = chooseWithUCB(intent, function_candidates);

    console.log("bestfn:",bestFn)

    const index = FN_DECLARATIONS.findIndex(obj => obj.name === bestFn);

    const props = FN_DECLARATIONS[index].parameters.required

    console.log("props:",props)

    const geminiInput = session.history.map(h => ({
      role: h.role,
      parts: [
        {
          text: typeof h.message === "string"
            ? h.message
            : JSON.stringify(h.message)
        }
      ]
    }));

    console.log("geminiInput",JSON.stringify(geminiInput, null, 2))

    const validationResponse = await ai.models.generateContent({
      model: "gemini-2.0-flash", // correct model for @google/genai
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `
           {${JSON.stringify(geminiInput, null, 2)}}

            TASK:
            1.from this conversation validate whether required args "${props}" are collected from user or not, to call recent ${bestFn}
            2.if not, ask for missing args to user.


            OUTPUT STRICT JSON:
            {
              "args_collected":true/false
              "args":{a:2,b:3}
              "reply":"..."
            }
`,
            },
          ],
        },
      ],
      config: {
        tools: [{ functionDeclarations: FN_DECLARATIONS }],
      },
    });

    console.log("text:",validationResponse.candidates[0].content.parts[0].text.replace(/```json|```/g, "").trim())

    const validate = extractJSON(validationResponse.candidates[0].content.parts[0].text);
    
    console.log("validate:",validate)
    if(!validate.args_collected){
        session.history.push({ role: "gemini", message:validate.reply });
         return res.json({
      reply: validate.reply
    });
    }
    else{
      args=validate.args
    }

    
    // -----------------------------------------------------
    // STEP 3 — Execute function
    // -----------------------------------------------------
    let result;
    if (FUNCTIONS[bestFn]) {
      result = await FUNCTIONS[bestFn](args);
    } else {
      return res.json({
        escalate: true,
        message: "Function not implemented. Escalating.",
      });
    }

    // -----------------------------------------------------
    // STEP 4 — Ask Gemini to make a good response
    // -----------------------------------------------------
    const finalLLM = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `
User query: "${message}"
System raw result: ${JSON.stringify(result)}

TASK:
Respond to the user with a friendly and clear message.
`,
            },
          ],
        },
      ],
    });

    console.log("finalLLM:",finalLLM.candidates[0].content.parts[0].text)

    session.history.push({ role: "gemini", message:finalLLM.candidates[0].content.parts[0].text });

    res.json({
      reply: finalLLM.candidates[0].content.parts[0].text,
      intent,
      selected_function: bestFn,
      function_output: result,
    });

    // feedback handled separately

  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// -----------------------------------------------------
// /feedback endpoint
// -----------------------------------------------------
app.post("/feedback", (req, res) => {
  const { intent, functionName, liked } = req.body;

  if (!intent || !functionName) {
    return res.status(400).json({ error: "intent & functionName required" });
  }

  updateReward(intent, functionName, liked ? +1 : -1);

  res.json({
    ok: true,
    updated: readAll(),
  });
});

// -----------------------------------------------------
app.listen(3000, () => {
  console.log("Server running http://localhost:3000");
});
