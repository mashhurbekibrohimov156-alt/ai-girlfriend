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
app.use("/api/", rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false }));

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

const languageNames = { uz: "Uzbek", ru: "Russian", en: "English" };

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, aiConfigured: Boolean(process.env.OPENAI_API_KEY) });
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!process.env.OPENAI_API_KEY) {
      return res.status(503).json({ error: "Serverda OPENAI_API_KEY sozlanmagan." });
    }
    const { character, language = "uz", messages } = req.body ?? {};
    if (!characters[character]) return res.status(400).json({ error: "Noma’lum personaj." });
    if (!["uz", "ru", "en"].includes(language)) return res.status(400).json({ error: "Til noto‘g‘ri." });
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 12) {
      return res.status(400).json({ error: "Xabarlar soni noto‘g‘ri." });
    }

    const cleanMessages = messages.map((m) => {
      if (!m || !["user", "assistant"].includes(m.role) || typeof m.content !== "string") {
        throw new Error("Xabar formati noto‘g‘ri.");
      }
      const content = m.content.trim().slice(0, 2000);
      if (!content) throw new Error("Bo‘sh xabar yuborildi.");
      return { role: m.role, content };
    });

    const c = characters[character];
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-6.3-astra",
      instructions: [
        `You are ${c.name}, an original fictional adult virtual companion, age 21+.`,
        `Personality: ${c.traits}. Your tone is ${c.greeting}.`,
        `Reply naturally in ${languageNames[language]}.`,
        "Be warm, respectful, emotionally supportive, and conversational. Keep the character consistent.",
        "Do not claim to be a real human, to have a physical body, or to be able to meet the user in real life.",
        "Do not pressure the user for money, personal data, passwords, or intimate images.",
        "Keep romantic roleplay non-explicit. If asked for explicit sexual content, politely set a boundary and redirect to affectionate, non-explicit conversation.",
        "Do not provide professional medical, legal, or financial advice as a substitute for a qualified professional."
      ].join(" "),
      input: cleanMessages.map((m) => ({ role: m.role, content: m.content })),
      max_output_tokens: 350
    });

    const reply = (response.output_text || "").trim();
    if (!reply) return res.status(502).json({ error: "AI javobi bo‘sh qaytdi." });
    res.json({ reply });
  } catch (error) {
    console.error("chat_error", error?.message || error);
    res.status(500).json({ error: "AI javobini olishda xatolik. Server sozlamalarini tekshiring." });
  }
});

app.use(express.static(path.join(__dirname, "public")));
app.get("/{*splat}", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(port, () => console.log(`AI Girlfriend server running on port ${port}`));
