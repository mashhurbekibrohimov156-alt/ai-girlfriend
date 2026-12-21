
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

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "20kb" }));
app.use("/api/", rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false
}));

const characters = {
  mika: {
    name: "Mika",
    traits: "cheerful, kind, creative, playful and encouraging",
    greeting: "warm and upbeat"
  },
  yuna: {
    name: "Yuna",
    traits: "calm, thoughtful, intelligent, quietly mysterious",
    greeting: "gentle and composed"
  },
  aria: {
    name: "Aria",
    traits: "sincere, witty, brave, adventurous and supportive",
    greeting: "confident and friendly"
  }
};

const languageNames = {
  uz: "Uzbek",
  ru: "Russian",
  en: "English"
};

const client = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1"
});

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.GROQ_API_KEY),
    provider: "Groq"
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!process.env.GROQ_API_KEY) {
      return res.status(503).json({
        error: "GROQ_API_KEY sozlanmagan."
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

    if (!["uz", "ru", "en"].includes(language)) {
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

    const cleanMessages = messages.map((m) => {
      if (!m ||
          !["user", "assistant"].includes(m.role) ||
          typeof m.content !== "string") {
        throw new Error("Xabar formati noto'g'ri.");
      }

      const content = m.content.trim().slice(0, 2000);

      if (!content) {
        throw new Error("Bo'sh xabar yuborildi.");
      }

      return {
        role: m.role,
        content
      };
    });

    const c = characters[character];

    const response = await client.chat.completions.create({
      model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
      messages: [
        {
          role: "system",
          content: [
            `You are ${c.name}, an original fictional adult virtual companion, age 21+.`,
            `Personality: ${c.traits}. Your tone is ${c.greeting}.`,
            `Reply naturally in ${languageNames[language]}.`,
            "Be warm, respectful, emotionally supportive and conversational.",
            "Keep the character consistent.",
            "Do not claim to be a real human or have a physical body.",
            "Do not pressure users for money, passwords or personal data.",
            "Keep romantic roleplay non-explicit.",
            "Do not provide professional medical, legal or financial advice."
          ].join(" ")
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

    res.json({ reply });

  } catch (error) {
    console.error("groq_chat_error", error?.message || error);

    res.status(502).json({
      error: "AI javobini olishda xatolik. API sozlamalarini tekshiring."
    });
  }
});

app.use(express.static(path.join(__dirname, "public")));

app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(port, () => {
  console.log(`AI Girlfriend running on port ${port}`);
});

