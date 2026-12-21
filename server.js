
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import OpenAI from "openai";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT || 3000);

// Render proxy
app.set("trust proxy", 1);

// Environment
const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY;
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-20b";

// Groq AI
const groq = new OpenAI({
  apiKey: GROQ_API_KEY || "missing-api-key",
  baseURL: "https://api.groq.com/openai/v1"
});

// Middleware
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "20kb" }));

app.use("/api/", rateLimit({
  windowMs: 60000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false
}));

// Characters
const characters = {
  mika: {
    name: "Mika",
    traits: "cheerful, kind, creative, playful and encouraging"
  },
  yuna: {
    name: "Yuna",
    traits: "calm, thoughtful, intelligent and mysterious"
  },
  aria: {
    name: "Aria",
    traits: "sincere, witty, brave, adventurous and supportive"
  }
};

const languages = {
  uz: "Uzbek",
  ru: "Russian",
  en: "English"
};

// Supabase request
async function supabaseRequest(endpoint, token, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error("Supabase sozlamalari topilmadi.");
  }

  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/${endpoint}`,
    {
      ...options,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...options.headers
      }
    }
  );

  const body = await response.text();

  if (!response.ok) {
    console.error("Supabase error:", response.status, body);
    throw new Error(`Supabase error ${response.status}`);
  }

  return body ? JSON.parse(body) : null;
}

// Verify user
async function verifyUser(token) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;

  const response = await fetch(
    `${SUPABASE_URL}/auth/v1/user`,
    {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token}`
      }
    }
  );

  if (!response.ok) return null;

  return response.json();
}

// Token
function getToken(req) {
  const header = req.headers.authorization || "";

  return header.startsWith("Bearer ")
    ? header.slice(7)
    : "";
}

// Clean messages
function cleanMessages(messages) {
  if (!Array.isArray(messages)) return [];

  return messages
    .filter(m =>
      m &&
      ["user", "assistant"].includes(m.role) &&
      typeof m.content === "string"
    )
    .map(m => ({
      role: m.role,
      content: m.content.trim().slice(0, 2000)
    }))
    .filter(m => m.content)
    .slice(-30);
}

// Memory
function memoryTextOf(memory) {
  if (typeof memory === "string") return memory;
  if (typeof memory?.summary === "string") return memory.summary;
  return "";
}

// Relationship system
function getRelationship(points) {
  if (points >= 75) return 3;
  if (points >= 45) return 2;
  if (points >= 15) return 1;
  return 0;
}

function relationshipName(level) {
  return [
    "Oddiy tanishuv",
    "Do'stlik",
    "Yaqin do'stlik",
    "Romantik munosabat"
  ][level] || "Oddiy tanishuv";
}

// Mood system
function getMood(text) {
  const t = text.toLowerCase();

  if (/xafa|yomon|yig'la|груст|плохо|sad|angry|upset/.test(t))
    return "sad";

  if (/xursand|quvon|zo'r|счаст|рад|happy|great|love/.test(t))
    return "happy";

  if (/hayron|voy|rostmi|удив|wow|really/.test(t))
    return "surprised";

  return "calm";
}

// Generate long-term memory
async function generateMemory(previousMemory, messages) {
  const result = await groq.chat.completions.create({
    model: GROQ_MODEL,
    messages: [
      {
        role: "system",
        content: [
          "You maintain long-term memory for a fictional AI companion.",
          "Extract useful facts explicitly shared by the user.",
          "Remember preferred name, broad city location, preferences and projects.",
          "Do not invent facts or treat assistant claims as user facts.",
          "Do not save passwords, API keys, financial account details,",
          "precise home addresses or sensitive personal information.",
          "Preserve useful previous memories unless corrected by the user.",
          "Return ONLY concise updated memory text, maximum 150 words.",
          "If nothing useful is new, retain previous memory."
        ].join(" ")
      },
      {
        role: "user",
        content: JSON.stringify({
          previousMemory,
          recentConversation: messages
        })
      }
    ],
    max_completion_tokens: 220
  });

  return result.choices?.[0]?.message?.content?.trim()
    || previousMemory;
}

// Health check
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(GROQ_API_KEY),
    supabaseConfigured: Boolean(SUPABASE_URL && SUPABASE_KEY),
    provider: "Groq"
  });
});

// Load chats
app.get("/api/chats", async (req, res) => {
  try {
    if (!SUPABASE_URL || !SUPABASE_KEY) {
      return res.status(503).json({
        error: "Supabase sozlanmagan."
      });
    }

    const token = getToken(req);

    if (!token) {
      return res.status(401).json({
        error: "Login talab qilinadi."
      });
    }

    const user = await verifyUser(token);

    if (!user?.id) {
      return res.status(401).json({
        error: "Sessiya yaroqsiz."
      });
    }

    const rows = await supabaseRequest(
      `chats?user_id=eq.${user.id}&select=character,messages,memory,updated_at,relationship_level,relationship_points,mood,last_interaction`,
      token
    );

    return res.json({
      chats: rows || []
    });

  } catch (error) {
    console.error("load_chats_error:", error);

    return res.status(500).json({
      error: "Chatlarni yuklashda xatolik."
    });
  }
});

// AI chat
app.post("/api/chat", async (req, res) => {
  try {
    if (!SUPABASE_URL || !SUPABASE_KEY || !GROQ_API_KEY) {
      return res.status(503).json({
        error: "Server sozlamalari to'liq emas."
      });
    }

    const token = getToken(req);

    if (!token) {
      return res.status(401).json({
        error: "Avval hisobingizga kiring."
      });
    }

    const user = await verifyUser(token);

    if (!user?.id) {
      return res.status(401).json({
        error: "Sessiya yaroqsiz. Qayta kiring."
      });
    }

    const {
      character,
      language = "uz",
      messages
    } = req.body || {};

    if (!characters[character]) {
      return res.status(400).json({
        error: "Noma'lum personaj."
      });
    }

    if (!languages[language]) {
      return res.status(400).json({
        error: "Til noto'g'ri."
      });
    }

    if (!Array.isArray(messages) ||
        messages.length < 1 ||
        messages.length > 12) {
      return res.status(400).json({
        error: "Xabarlar soni noto'g'ri."
      });
    }

    const clean = cleanMessages(messages);

    if (!clean.length) {
      return res.status(400).json({
        error: "Xabarlar bo'sh."
      });
    }

    if (clean[clean.length - 1].role !== "user") {
      return res.status(400).json({
        error: "Oxirgi xabar foydalanuvchidan bo'lishi kerak."
      });
    }

    const c = characters[character];

    // Load previous data
    const rows = await supabaseRequest(
      `chats?user_id=eq.${user.id}&character=eq.${character}&select=memory,messages,relationship_level,relationship_points,mood`,
      token
    );

    const oldRow = rows?.[0] || {};
    const oldMemory = oldRow.memory || {};
    const previousMemory = memoryTextOf(oldMemory);

    let relationshipPoints = Number(oldRow.relationship_points) || 0;
    let relationshipLevel = Number(oldRow.relationship_level) || 0;
    let mood = oldRow.mood || "happy";

    // Generate AI reply
    const response = await groq.chat.completions.create({
      model: GROQ_MODEL,
      messages: [
        {
          role: "system",
          content: [
            `You are ${c.name}, an original fictional adult virtual companion, age 21+.`,
            `Personality: ${c.traits}.`,
            `Reply naturally in ${languages[language]}.`,
            "Be warm, respectful and conversational.",
            "You are a virtual AI, never claim to be a real human.",
            "Keep romantic roleplay non-explicit.",
            "Never pressure users for money, passwords or intimate images.",
            "Do not give professional medical, legal or financial advice.",
            "Use saved memory when relevant.",
            "If asked who created you, use saved creator information if present.",
            "Never invent missing personal facts.",
            "Saved memory:",
            previousMemory || "No saved memory yet."
          ].join("\n")
        },
        ...clean.slice(-12)
      ],
      max_completion_tokens: 350
    });

    const reply = response.choices?.[0]?.message?.content?.trim();

    if (!reply) {
      return res.status(502).json({
        error: "AI javobi bo'sh qaytdi."
      });
    }

    // Update conversation
    const updatedMessages = [
      ...clean,
      {
        role: "assistant",
        content: reply
      }
    ].slice(-30);

    // Update relationship
    const latestUserMessage = clean
      .filter(m => m.role === "user")
      .at(-1);

    if (latestUserMessage) {
      relationshipPoints = Math.min(
        100,
        relationshipPoints + 1
      );

      relationshipLevel = getRelationship(relationshipPoints);
      mood = getMood(latestUserMessage.content);
    }

    // Update memory
    let newMemory = oldMemory;

    try {
      const summary = await generateMemory(
        previousMemory,
        updatedMessages.slice(-12)
      );

      if (summary) {
        newMemory = {
          summary: summary.slice(0, 1500),
          updated_at: new Date().toISOString()
        };
      }
    } catch (memoryError) {
      console.error(
        "memory_error:",
        memoryError?.message || memoryError
      );
    }

    // Save to Supabase
    const now = new Date().toISOString();

    const payload = {
      user_id: user.id,
      character,
      messages: updatedMessages,
      memory: newMemory,
      updated_at: now,
      relationship_level: relationshipLevel,
      relationship_points: relationshipPoints,
      mood,
      last_interaction: now
    };

    await supabaseRequest(
      "chats?on_conflict=user_id,character",
      token,
      {
        method: "POST",
        headers: {
          Prefer: "resolution=merge-duplicates,return=minimal"
        },
        body: JSON.stringify(payload)
      }
    );

    // Response
    return res.json({
      reply,
      saved: true,
      memorySaved: Boolean(memoryTextOf(newMemory)),
      relationship: {
        level: relationshipLevel,
        name: relationshipName(relationshipLevel),
        points: relationshipPoints,
        mood
      }
    });

  } catch (error) {
    console.error(
      "chat_error:",
      error?.message || error
    );

    return res.status(502).json({
      error: "AI yoki xotira xizmatida xatolik. Qayta urinib ko'ring."
    });
  }
});

// Static files
app.use(express.static(path.join(__dirname, "public")));

// Main page
app.get(/.*/, (_req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "index.html")
  );
});

// Start server
app.listen(port, () => {
  console.log(
    "AI Girlfriend server running on port " + port
  );
});
