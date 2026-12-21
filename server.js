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
app.set("trust proxy", 1);
const port = Number(process.env.PORT || 3000);

const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY;

const groq = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1"
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "20kb" }));

app.use("/api/", rateLimit({
  windowMs: 60000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false
}));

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

async function supabaseRequest(endpoint, token, options = {}) {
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

  const text = await response.text();

  if (!response.ok) {
    console.error("Supabase error:", response.status, text);
    throw new Error("Supabase bilan ishlashda xatolik.");
  }

  return text ? JSON.parse(text) : null;
}

async function verifyUser(token) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`
    }
  });

  if (!response.ok) return null;

  return response.json();
}

// Server holatini tekshirish
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.GROQ_API_KEY),
    supabaseConfigured: Boolean(SUPABASE_URL && SUPABASE_KEY),
    provider: "Groq"
  });
});

// Bulutdagi chatlarni yuklash
app.get("/api/chats", async (req, res) => {
  try {
    if (!SUPABASE_URL || !SUPABASE_KEY) {
      return res.status(503).json({
        error: "Supabase sozlamalari topilmadi."
      });
    }

    const token = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : "";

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
      `chats?user_id=eq.${user.id}&select=character,messages,memory,updated_at`,
      token
    );

    res.json({ chats: rows || [] });

  } catch (error) {
    console.error("load_chats_error:", error.message);

    res.status(500).json({
      error: "Chatlarni yuklashda xatolik."
    });
  }
});

// AI bilan suhbat
app.post("/api/chat", async (req, res) => {
  try {
    if (
      !SUPABASE_URL ||
      !SUPABASE_KEY ||
      !process.env.GROQ_API_KEY
    ) {
      return res.status(503).json({
        error: "Server sozlamalari to'liq emas."
      });
    }

    const token = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : "";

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
    } = req.body ?? {};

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

    if (
      !Array.isArray(messages) ||
      messages.length < 1 ||
      messages.length > 12
    ) {
      return res.status(400).json({
        error: "Xabarlar soni noto'g'ri."
      });
    }

    const cleanMessages = [];

    for (const m of messages) {
      if (
        !m ||
        !["user", "assistant"].includes(m.role) ||
        typeof m.content !== "string"
      ) {
        return res.status(400).json({
          error: "Xabar formati noto'g'ri."
        });
      }

      const content = m.content.trim().slice(0, 2000);

      if (!content) {
        return res.status(400).json({
          error: "Bo'sh xabar."
        });
      }

      cleanMessages.push({
        role: m.role,
        content
      });
    }

    // Oldingi xotirani olish
    const filter =
      `user_id=eq.${user.id}&character=eq.${character}&select=memory`;

    const rows = await supabaseRequest(
      `chats?${filter}`,
      token
    );

    const oldMemory = rows?.[0]?.memory || {};

    const memoryText =
      typeof oldMemory.summary === "string"
        ? oldMemory.summary
        : "";

    const c = characters[character];

    // Groq AI javobi
    const response = await groq.chat.completions.create({
      model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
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
            "Use the following saved memory only when relevant:",
            memoryText || "No previous long-term memory."
          ].join("\n")
        },
        ...cleanMessages
      ],
      max_completion_tokens: 350
    });

    const reply =
      response.choices?.[0]?.message?.content?.trim();

    if (!reply) {
      return res.status(502).json({
        error: "AI javobi bo'sh qaytdi."
      });
    }

    const updatedMessages = [
      ...cleanMessages,
      { role: "assistant", content: reply }
    ].slice(-30);

    // Har 6 ta foydalanuvchi xabarida xotirani yangilash
    let newMemory = oldMemory;

    const userMessageCount = updatedMessages.filter(
      m => m.role === "user"
    ).length;

    if (userMessageCount > 0 && userMessageCount % 6 === 0) {
      try {
        const memoryResponse = await groq.chat.completions.create({
          model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
          messages: [
            {
              role: "system",
              content:
                "Create a short factual memory for future conversations. " +
                "Remember only useful, non-sensitive preferences and facts " +
                "explicitly shared by the user. Do not invent facts. " +
                "Return only the memory text, maximum 120 words. " +
                "If there is nothing useful, return the previous memory."
            },
            {
              role: "user",
              content: JSON.stringify({
                previousMemory: memoryText,
                conversation: updatedMessages
              })
            }
          ],
          max_completion_tokens: 180
        });

        const summary =
          memoryResponse.choices?.[0]?.message?.content?.trim();

        if (summary) {
          newMemory = {
            summary: summary.slice(0, 1500)
          };
        }
      } catch (memoryError) {
        console.error("memory_error:", memoryError.message);
      }
    }

    // Chatni Supabase ga saqlash
    const payload = {
      user_id: user.id,
      character,
      messages: updatedMessages,
      memory: newMemory,
      updated_at: new Date().toISOString()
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

    res.json({
      reply,
      saved: true
    });

  } catch (error) {
    console.error("chat_error:", error?.message || error);

    res.status(502).json({
      error: "AI yoki xotira xizmatida xatolik. Qayta urinib ko'ring."
    });
  }
});

// Sayt fayllari
app.use(express.static(path.join(__dirname, "public")));

// Bosh sahifa
app.get(/.*/, (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(port, () => {
  console.log("AI Girlfriend server running on port " + port);
});
